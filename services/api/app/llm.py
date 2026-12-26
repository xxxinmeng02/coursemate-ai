"""Chat model boundary: any OpenAI-compatible endpoint, JSON output, call telemetry."""
from dataclasses import dataclass
import json
import os
import re
import time
from typing import TypeVar

import httpx
from pydantic import BaseModel, ValidationError
from sqlalchemy.orm import Session

from app.models.learning import LLMCall

T = TypeVar("T", bound=BaseModel)
MAX_OUTPUT_TOKENS = 8000


class LLMError(RuntimeError):
    """Safe to show to the user; never carries provider payloads or keys."""


class LLMNotConfiguredError(LLMError):
    """No chat model has been set up."""


@dataclass(frozen=True)
class LLMConfig:
    base_url: str
    api_key: str
    model: str
    input_price: float | None = None  # per million tokens, in the user's currency
    output_price: float | None = None
    extra_body: dict | None = None

    def cost(self, input_tokens: int, output_tokens: int) -> float | None:
        if self.input_price is None or self.output_price is None:
            return None
        return (input_tokens * self.input_price + output_tokens * self.output_price) / 1_000_000


def get_llm_config() -> LLMConfig | None:
    base_url, api_key, model = (
        os.getenv(name, "").strip() for name in ("LLM_BASE_URL", "LLM_API_KEY", "LLM_MODEL"))
    if not (base_url and api_key and model):
        return None
    try:
        prices = [float(value) if value else None for value in (
            os.getenv("LLM_INPUT_PRICE", "").strip(), os.getenv("LLM_OUTPUT_PRICE", "").strip())]
        extra = json.loads(os.getenv("LLM_EXTRA_BODY", "").strip() or "{}")
        if not isinstance(extra, dict):
            raise ValueError
    except ValueError:
        raise LLMError("模型配置有误：请检查 LLM_INPUT_PRICE、LLM_OUTPUT_PRICE 和 LLM_EXTRA_BODY") from None
    return LLMConfig(base_url.rstrip("/"), api_key, model, *prices, extra)


@dataclass
class Completion:
    parsed: BaseModel
    model: str
    prompt_version: str
    input_tokens: int
    output_tokens: int
    latency_ms: int
    cost: float | None

    def telemetry(self) -> dict:
        return {"model": self.model, "prompt_version": self.prompt_version,
                "input_tokens": self.input_tokens, "output_tokens": self.output_tokens,
                "latency_ms": self.latency_ms, "cost": self.cost}


def _parse(text: str, schema: type[T]) -> T:
    text = re.sub(r"<think>.*?</think>", "", text, flags=re.S).strip()
    fenced = re.fullmatch(r"```(?:json)?\s*(.*?)\s*```", text, flags=re.S)
    return schema.model_validate_json(fenced.group(1) if fenced else text)


def _post(config: LLMConfig, messages: list[dict]) -> tuple[str, int, int]:
    try:
        response = httpx.post(
            f"{config.base_url}/chat/completions",
            headers={"Authorization": f"Bearer {config.api_key}"},
            json={"model": config.model, "messages": messages, "temperature": 0.2,
                  "max_tokens": MAX_OUTPUT_TOKENS, "response_format": {"type": "json_object"},
                  **(config.extra_body or {})},
            timeout=120.0,
        )
    except httpx.TimeoutException:
        raise LLMError("模型响应超时，请稍后重试") from None
    except (httpx.HTTPError, httpx.InvalidURL):
        raise LLMError("无法连接模型服务，请检查网络和 LLM_BASE_URL") from None
    if response.status_code in (401, 403):
        raise LLMError("模型服务拒绝了 API Key，请检查 LLM_API_KEY")
    if response.status_code == 429:
        raise LLMError("模型服务限流或余额不足，请稍后重试")
    if response.status_code >= 400:
        raise LLMError(f"模型服务返回错误（HTTP {response.status_code}），请检查 LLM_MODEL 和 LLM_EXTRA_BODY")
    try:
        body = response.json()
        text = body["choices"][0]["message"]["content"] or ""
        usage = body.get("usage") or {}
        return text, int(usage.get("prompt_tokens") or 0), int(usage.get("completion_tokens") or 0)
    except (ValueError, KeyError, IndexError, TypeError):
        raise LLMError("模型服务返回了无法识别的内容") from None


def complete(
    db: Session, *, feature: str, prompt_version: str, system: str, user: str,
    schema: type[T], course_id: int | None = None,
) -> Completion:
    """Ask for JSON matching ``schema``, repairing invalid output once.

    Every call commits one telemetry row, including failures, so callers must
    not hold unrelated uncommitted work in ``db``.
    """
    config = get_llm_config()
    if config is None:
        raise LLMNotConfiguredError("还没有配置大模型：请在 services/api/.env 填写 LLM_BASE_URL、LLM_API_KEY 和 LLM_MODEL")
    messages = [{"role": "system", "content": system}, {"role": "user", "content": user}]
    started = time.perf_counter()
    input_tokens = output_tokens = 0
    parsed, error = None, None
    try:
        for attempt in range(2):
            text, used_in, used_out = _post(config, messages)
            input_tokens += used_in
            output_tokens += used_out
            try:
                parsed = _parse(text, schema)
                break
            except ValidationError as exc:
                if attempt:
                    raise LLMError("模型输出的格式不正确，请重试") from None
                problems = "; ".join(
                    f"{'.'.join(map(str, item['loc']))}: {item['msg']}" for item in exc.errors()[:5])
                messages += [{"role": "assistant", "content": text[:20000]},
                             {"role": "user", "content": f"Your JSON was invalid ({problems}). "
                                                         "Return only the corrected JSON object."}]
    except LLMError as exc:
        error = str(exc)
        raise
    finally:
        latency_ms = round((time.perf_counter() - started) * 1000)
        cost = config.cost(input_tokens, output_tokens)
        db.add(LLMCall(
            course_id=course_id, feature=feature, prompt_version=prompt_version, model=config.model,
            input_tokens=input_tokens, output_tokens=output_tokens, cost=cost,
            latency_ms=latency_ms, ok=parsed is not None, error=error and error[:200]))
        db.commit()
    return Completion(parsed, config.model, prompt_version, input_tokens, output_tokens, latency_ms, cost)
