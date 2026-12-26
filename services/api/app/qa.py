"""Course Q&A: rewrite, retrieve, answer from sources, then check every citation."""
from dataclasses import dataclass
import os
import re
import time
from typing import Literal

from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app import llm, prompting
from app.evidence import Source, render_sources, verify
from app.hybrid import Strategy, retrieve
from app.i18n import t

Language = Literal["zh", "en", "bilingual"]
Detail = Literal["brief", "standard", "deep"]
LANGUAGES = {
    "zh": "Simplified Chinese",
    "en": "English only, in plain words for a non-native reader, without Chinese translations of terms",
    "bilingual": "Simplified Chinese first, then the same answer in plain English",
}
DETAILS = {
    "brief": "1 to 3 sentences",
    "standard": "a short explanation of about 100 to 200 words",
    "deep": "a step-by-step explanation, with an example taken from the sources if there is one",
}
MARKER = re.compile(r"\[(\d+(?:\s*[,，、]\s*\d+)*)\]")


@dataclass(frozen=True)
class AnswerOptions:
    strategy: Strategy = "hybrid"
    top_k: int = 6
    rewrite: bool = True
    prompt_version: str | None = None


def default_options() -> AnswerOptions:
    strategy = os.getenv("RETRIEVAL_STRATEGY", "").strip() or "hybrid"
    return AnswerOptions(strategy=strategy if strategy in ("vector", "keyword") else "hybrid")


class Quote(BaseModel):
    source: int
    quote: str = ""


class AnswerOutput(BaseModel):
    status: Literal["answered", "insufficient"]
    answer: str = Field(min_length=1)
    quotes: list[Quote] = []
    follow_ups: list[str] = []


class RewriteOutput(BaseModel):
    query: str = Field(min_length=1, max_length=1000)


def _history(turns: list[tuple[str, str]]) -> str:
    return "\n".join(f"{role}: {text[:800]}" for role, text in turns[-6:])


def _needs_rewrite(question: str, turns: list[tuple[str, str]]) -> bool:
    return bool(turns) or any("\u4e00" <= c <= "\u9fff" for c in question)


def check_citations(output: AnswerOutput, sources: list[Source]) -> tuple[str, str, list[dict]]:
    """Return a status, the answer without invented markers, and its citations.

    ``unverified`` means the model claimed an answer but no quote was found in
    the cited source, so the interface must warn instead of looking trustworthy.
    """
    known = {source.id for source in sources}
    cited: list[int] = []

    def clean(match: re.Match) -> str:
        ids = [int(value) for value in re.split(r"\s*[,，、]\s*", match.group(1))]
        ids = [value for value in ids if value in known]
        cited.extend(ids)
        return "".join(f"[{value}]" for value in ids)

    answer = MARKER.sub(clean, output.answer).strip()
    citations = []
    for source_id in dict.fromkeys(cited):
        options = [verify(sources, source_id, item.quote) for item in output.quotes
                   if item.source == source_id] or [verify(sources, source_id, None)]
        citations.append(next((item for item in options if item["verified"]), options[0]))
    status = output.status
    if status == "answered" and not any(item["verified"] for item in citations):
        status = "unverified"
    return status, answer, citations


def answer_question(
    db: Session, course_id: int, question: str, *, turns: list[tuple[str, str]] = (),
    language: Language = "zh", detail: Detail = "standard",
    options: AnswerOptions | None = None, feature: str = "answer",
) -> dict:
    """Return the answer with everything needed to explain how it was produced."""
    options = options or default_options()
    turns = list(turns)
    started = time.perf_counter()
    configured = llm.get_llm_config() is not None
    query, calls = question, []

    if configured and options.rewrite and _needs_rewrite(question, turns):
        system, version = prompting.load("rewrite")
        try:
            result = llm.complete(
                db, feature="rewrite" if feature == "answer" else feature, prompt_version=version,
                system=system, course_id=course_id, schema=RewriteOutput,
                user=f"Conversation:\n{_history(turns) or '(none)'}\n\nQuestion:\n{question}")
            query = result.parsed.query
            calls.append(result.telemetry())
        except llm.LLMError:
            pass  # Searching with the original words is better than failing.

    results, used = retrieve(db, course_id, query, options.top_k, options.strategy)
    sources = [Source(i, r.document_id, r.document_name, r.page_number, r.text, r.chunk_id)
               for i, r in enumerate(results, start=1)]
    details = {"query": query, "strategy": used, "follow_ups": [], "calls": calls,
               "retrieved": [{"document_name": s.document_name, "page": s.page} for s in sources]}

    if not sources:
        status, answer, citations = "insufficient", t("课程资料里没有找到相关内容。可以换个问法，或者先上传包含这部分内容的资料。"), []
    elif not configured:
        status, citations = "retrieval_only", [source.as_citation() for source in sources[:3]]
        answer = t("还没有连接大模型，所以没有生成回答。下面是资料里最相关的段落。")
    else:
        system, version = prompting.load("answer", options.prompt_version)
        result = llm.complete(
            db, feature=feature, prompt_version=version, system=system, course_id=course_id,
            schema=AnswerOutput,
            user=(f"Sources:\n{render_sources(sources)}\n\n"
                  f"Earlier conversation (context only, not evidence):\n{_history(turns) or '(none)'}\n\n"
                  f"Answer language: {LANGUAGES[language]}\nLevel of detail: {DETAILS[detail]}\n\n"
                  f"Question:\n{question}"))
        calls.append(result.telemetry())
        status, answer, citations = check_citations(result.parsed, sources)
        details["follow_ups"] = result.parsed.follow_ups[:2]
    return {"status": status, "answer": answer, "citations": citations, "details": details,
            "sources": sources, "latency_ms": round((time.perf_counter() - started) * 1000)}
