"""Embedding provider boundary and the identity of its vector space.

No database, router, parsing, or chunking dependencies belong here.
"""
from dataclasses import dataclass
from functools import lru_cache
import math
from numbers import Real
import os
import re
import struct
import threading

import httpx

EMBEDDING_DIMENSIONS = 1536
SUPPORTED_MODELS = {"text-embedding-3-small", "text-embedding-3-large"}
# Any OpenAI-compatible service whose model can return 1536 dimensions,
# e.g. Alibaba Model Studio text-embedding-v4.
COMPATIBLE_PROVIDER = "compatible"
LOCAL_PROVIDER = "local"
PROVIDERS = {"openai", COMPATIBLE_PROVIDER, LOCAL_PROVIDER}
DEFAULT_MODELS = {
    "openai": "text-embedding-3-small",
    COMPATIBLE_PROVIDER: "text-embedding-v4",
    LOCAL_PROVIDER: "sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2",
}


_local_lock = threading.Lock()


class EmbeddingError(RuntimeError):
    """Safe embedding error; provider payloads/secrets must not escape here."""


@dataclass(frozen=True)
class EmbeddingConfig:
    model: str = "text-embedding-3-small"
    revision: str = "v1"
    provider: str = "openai"

    def __post_init__(self) -> None:
        if self.provider not in PROVIDERS:
            raise EmbeddingError("Unsupported embedding provider")
        if self.provider == "openai" and self.model not in SUPPORTED_MODELS:
            raise EmbeddingError("Unsupported embedding model")
        if not re.fullmatch(r"[A-Za-z0-9_./-]{1,120}", self.model):
            raise EmbeddingError("Unsupported embedding model")
        if not re.fullmatch(r"[A-Za-z0-9_.-]{1,64}", self.revision):
            raise EmbeddingError("Invalid embedding revision")

    @property
    def identifier(self) -> str:
        return f"{self.provider}:{self.model}:{EMBEDDING_DIMENSIONS}:{self.revision}"


def get_embedding_config() -> EmbeddingConfig:
    provider = os.getenv("EMBEDDING_PROVIDER", "").strip() or "openai"
    default_model = DEFAULT_MODELS.get(provider, "")
    model = os.getenv("EMBEDDING_MODEL", default_model)
    if provider != "openai":  # The template's empty value means "use the default".
        model = model.strip() or default_model
    return EmbeddingConfig(
        model=model, revision=os.getenv("EMBEDDING_REVISION", "v1"), provider=provider,
    )


def is_configured() -> bool:
    """Whether text can be embedded, without calling the provider."""
    try:
        config = get_embedding_config()
    except EmbeddingError:
        return False
    return config.provider == LOCAL_PROVIDER or bool(_endpoint(config)[1])


def _endpoint(config: EmbeddingConfig) -> tuple[str, str]:
    if config.provider == "openai":
        return "https://api.openai.com/v1", os.getenv("OPENAI_API_KEY", "").strip()
    # One key usually serves chat and embeddings, so fall back to the LLM settings.
    base = os.getenv("EMBEDDING_BASE_URL", "").strip() or os.getenv("LLM_BASE_URL", "").strip()
    key = os.getenv("EMBEDDING_API_KEY", "").strip() or os.getenv("LLM_API_KEY", "").strip()
    return base.rstrip("/"), key if base else ""


@lru_cache(maxsize=1)
def _local_model(model: str, path: str | None):
    from fastembed import TextEmbedding
    return TextEmbedding(model, specific_model_path=path)


def _embed_locally(text: str, model: str) -> list[float]:
    try:
        with _local_lock:
            loaded = _local_model(model, os.getenv("LOCAL_EMBEDDING_PATH", "").strip() or None)
            vector = [float(value) for value in next(iter(loaded.embed([text])))]
    except Exception:
        raise EmbeddingError("Could not run the local embedding model") from None
    # Zero padding to the column's size leaves cosine similarity unchanged.
    return validate_embedding(vector + [0.0] * (EMBEDDING_DIMENSIONS - len(vector)))


def validate_embedding(vector: list[float]) -> list[float]:
    """Validate float32 storage values and normalize safely for cosine search."""
    try:
        if len(vector) != EMBEDDING_DIMENSIONS:
            raise ValueError
        stored = []
        for value in vector:
            if isinstance(value, bool) or not isinstance(value, Real):
                raise ValueError
            number = float(value)
            if not math.isfinite(number):
                raise ValueError
            rounded = struct.unpack("f", struct.pack("f", number))[0]
            if not math.isfinite(rounded):
                raise ValueError
            stored.append(rounded)
        norm = math.hypot(*stored)
        if not norm:
            raise ValueError
        return [struct.unpack("f", struct.pack("f", value / norm))[0] for value in stored]
    except (TypeError, ValueError, OverflowError, struct.error):
        raise EmbeddingError("Invalid embedding vector") from None


def embed_text(text: str, *, config: EmbeddingConfig | None = None) -> list[float]:
    """Embed one nonblank text in a captured, fixed-dimensional vector space."""
    if not isinstance(text, str) or not text.strip():
        raise EmbeddingError("Embedding input must not be blank")
    config = config or get_embedding_config()
    if config.provider == LOCAL_PROVIDER:
        return _embed_locally(text, config.model)
    base_url, api_key = _endpoint(config)
    if not api_key:
        raise EmbeddingError("Embedding provider is not configured")
    try:
        response = httpx.post(
            f"{base_url}/embeddings",
            headers={"Authorization": f"Bearer {api_key}"},
            json={"input": text, "model": config.model,
                  "dimensions": EMBEDDING_DIMENSIONS, "encoding_format": "float"},
            timeout=30.0,
        )
        response.raise_for_status()
        return validate_embedding(response.json()["data"][0]["embedding"])
    except (httpx.HTTPError, ValueError, KeyError, IndexError, TypeError, EmbeddingError):
        # Do not chain or log exceptions: HTTP errors can contain provider bodies.
        raise EmbeddingError("Could not generate embedding") from None
