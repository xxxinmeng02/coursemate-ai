"""Prompts are versioned files, so an evaluation can name exactly what it tested."""
from functools import lru_cache
from pathlib import Path

PROMPT_DIR = Path(__file__).with_name("prompts")
# What the product uses now. Evaluations may choose any version on disk.
ACTIVE = {
    "answer": "v2", "rewrite": "v1", "assignment": "v2", "study": "v2",
    "quiz": "v2", "grade": "v2", "judge": "v1",
}


@lru_cache
def load(feature: str, version: str | None = None) -> tuple[str, str]:
    """Return the prompt text and its version label, e.g. ``answer_v2``."""
    label = f"{feature}_{version or ACTIVE[feature]}"
    if label not in {path.stem for path in PROMPT_DIR.glob(f"{feature}_v*.md")}:
        raise LookupError(f"Unknown prompt version: {label}")
    return (PROMPT_DIR / f"{label}.md").read_text(encoding="utf-8"), label


def list_prompts() -> list[dict]:
    return [
        {"feature": path.stem.rsplit("_", 1)[0], "version": path.stem.rsplit("_", 1)[1],
         "active": ACTIVE.get(path.stem.rsplit("_", 1)[0]) == path.stem.rsplit("_", 1)[1],
         "text": path.read_text(encoding="utf-8")}
        for path in sorted(PROMPT_DIR.glob("*_v*.md"))
    ]
