"""End-to-end evaluation of the Q&A feature on a labelled dataset.

Automatic scores separate three failure points: retrieval did not find the page,
the answer ignored or exceeded its sources, or the system answered when it
should have declined. Claim and key-point scores come from a model acting as
judge, so a person can overrule each case.
"""
import json
import logging
from math import ceil
from pathlib import Path
from statistics import mean

from pydantic import BaseModel, Field
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, sessionmaker

from app import llm, prompting, qa
from app.embeddings import EmbeddingError, get_embedding_config
from app.evidence import render_sources
from app.i18n import every_language, t
from app.models.document import Document
from app.models.learning import BadCase, EvalResult, EvalRun

DEMO_DIR = Path(__file__).resolve().parents[1] / "demo"
logger = logging.getLogger(__name__)


class ClaimCheck(BaseModel):
    claim: str = ""
    supported: bool


class PointCheck(BaseModel):
    covered: bool


class JudgeOutput(BaseModel):
    claims: list[ClaimCheck] = []
    key_points: list[PointCheck] = []


class EvalConfig(BaseModel):
    strategy: qa.Strategy = "hybrid"
    top_k: int = Field(default=6, ge=1, le=20)
    rewrite: bool = True
    prompt_version: str = "v3"
    # Off measures retrieval alone and needs no chat model.
    generate: bool = True
    # Retrieval only: search with a hand-written English translation, which shows
    # how much question rewriting could gain at best.
    reference_query: bool = False


def load_dataset() -> dict:
    return json.loads((DEMO_DIR / "dataset.json").read_text(encoding="utf-8"))


def missing_documents(db: Session, course_id: int, dataset: dict) -> list[str]:
    names = set(db.scalars(select(Document.name).where(Document.course_id == course_id)))
    return sorted({e["document"] for case in dataset["cases"] for e in case["expected"]} - names)


def expected_rank(retrieved: list[dict], expected: list[dict]) -> int | None:
    pages = {(item["document"], item["page"]) for item in expected}
    return next((rank for rank, item in enumerate(retrieved, start=1)
                 if (item["document_name"], item["page"]) in pages), None)


def _judge(db: Session, course_id: int, case: dict, result: dict) -> tuple[JudgeOutput, dict]:
    system, version = prompting.load("judge")
    points = "\n".join(f"{i}. {point}" for i, point in enumerate(case["key_points"], start=1)) or "(none)"
    completion = llm.complete(
        db, feature="eval_judge", prompt_version=version, system=system, course_id=course_id,
        schema=JudgeOutput,
        user=(f"Sources:\n{render_sources(result['sources'])}\n\nQuestion:\n{case['question']}\n\n"
              f"<answer>\n{result['answer']}\n</answer>\n\nExpected key points:\n{points}"))
    return completion.parsed, completion.telemetry()


def run_case(db: Session, course_id: int, case: dict, config: EvalConfig) -> dict:
    options = qa.AnswerOptions(config.strategy, config.top_k, config.rewrite, config.prompt_version)
    base = {"question": case["question"], "type": case["type"], "language": case["language"],
            "answerable": case["answerable"], "expected": case["expected"]}
    if not config.generate:
        query = case.get("reference_query", case["question"]) if config.reference_query else case["question"]
        retrieved, used = qa.retrieve(db, course_id, query, config.top_k, config.strategy)
        pages = [{"document_name": r.document_name, "page": r.page_number} for r in retrieved]
        return {**base, "strategy": used, "query": query, "retrieved": pages,
                "rank": expected_rank(pages, case["expected"])}
    result = qa.answer_question(db, course_id, case["question"], options=options, feature="eval_answer",
                                language="zh" if case["language"] == "zh" else "en")
    details = result["details"]
    data = {**base, "strategy": details["strategy"], "query": details["query"],
            "retrieved": details["retrieved"], "rank": expected_rank(details["retrieved"], case["expected"]),
            "status": result["status"], "answer": result["answer"],
            "citations": [{key: c[key] for key in ("id", "document_name", "page", "quote", "verified")}
                          for c in result["citations"]],
            "latency_ms": result["latency_ms"],
            "cost": _total([call["cost"] for call in details["calls"]])}
    if case["answerable"] and result["status"] != "insufficient":
        verdict, judge_call = _judge(db, course_id, case, result)
        expected_pages = {(e["document"], e["page"]) for e in case["expected"]}
        covered = [point.covered for point in verdict.key_points][:len(case["key_points"])]
        data |= {
            "claims": [claim.model_dump() for claim in verdict.claims],
            # A judge that skips a point must not raise the score.
            "key_points": [{"point": point, "covered": covered[i] if i < len(covered) else False}
                           for i, point in enumerate(case["key_points"])],
            "cites_expected_page": any((c["document_name"], c["page"]) in expected_pages
                                       for c in result["citations"]),
            "judge_cost": judge_call["cost"]}
    data["failure"] = classify(data)
    return data


def classify(data: dict) -> str | None:
    """Name the first thing that went wrong, which says what to fix."""
    if data.get("error"):
        return "system"
    declined = data["status"] == "insufficient"
    if not data["answerable"]:
        return None if declined else "should_refuse"
    if data["rank"] is None:
        return "retrieval"
    if declined:
        return "over_refusal"
    if data["status"] == "unverified" or not data.get("cites_expected_page"):
        return "citation"
    if any(not claim["supported"] for claim in data.get("claims", [])):
        return "unsupported"
    if any(not point["covered"] for point in data.get("key_points", [])):
        return "incomplete"
    return None


def _total(values: list[float | None]) -> float | None:
    return None if any(value is None for value in values) else sum(values)


def _rate(values: list[bool]) -> float | None:
    return mean(map(float, values)) if values else None


def percentile(values: list[int], share: float) -> int | None:
    return sorted(values)[max(0, ceil(len(values) * share) - 1)] if values else None


def summarize(results: list[dict]) -> dict:
    """Aggregate metrics. A metric without any eligible case is null, not zero."""
    ok = [r for r in results if not r.get("error")]
    findable = [r for r in ok if r["answerable"]]
    ranks = [r["rank"] for r in findable]
    metrics = {
        "cases": len(results), "errors": len(results) - len(ok),
        **{f"hit_at_{k}": _rate([bool(rank and rank <= k) for rank in ranks]) for k in (1, 3, 5)},
        "mrr": mean([1 / rank if rank else 0.0 for rank in ranks]) if ranks else None,
        "hit_at_5_by_language": {
            language: _rate([bool(r["rank"] and r["rank"] <= 5) for r in findable if r["language"] == language])
            for language in sorted({r["language"] for r in findable})},
    }
    generated = [r for r in ok if "status" in r]
    if not generated:
        return metrics
    answered = [r for r in generated if r["answerable"] and r["status"] != "insufficient"]
    citations = [c for r in generated for c in r["citations"]]
    claims = [c for r in answered for c in r.get("claims", [])]
    points = [p for r in answered for p in r.get("key_points", [])]
    latencies = [r["latency_ms"] for r in generated]
    cost = _total([r["cost"] for r in generated])
    failures = [r["failure"] for r in results if r.get("failure")]
    return metrics | {
        "pass_rate": 1 - len(failures) / len(results),
        "refusal_accuracy": _rate([r["status"] == "insufficient" for r in generated if not r["answerable"]]),
        "over_refusal_rate": _rate([r["status"] == "insufficient" for r in generated if r["answerable"]]),
        "quote_verified_rate": _rate([c["verified"] for c in citations]),
        "cites_expected_page_rate": _rate([bool(r.get("cites_expected_page")) for r in answered]),
        "claim_support_rate": _rate([c["supported"] for c in claims]),
        "key_point_coverage": _rate([p["covered"] for p in points]),
        "latency_p50_ms": percentile(latencies, 0.5), "latency_p95_ms": percentile(latencies, 0.95),
        "cost_per_question": cost / len(generated) if cost is not None else None,
        "failures": {name: failures.count(name) for name in sorted(set(failures))},
    }


def execute_run(session_factory: sessionmaker[Session], run_id: int) -> None:
    """Run every case, saving each so progress is visible and partial work survives."""
    with session_factory() as db:
        run = db.get(EvalRun, run_id)
        if run is None:
            return
        course_id, config = run.course_id, EvalConfig(**run.config)
        results = []
        try:
            for case in load_dataset()["cases"]:
                try:
                    data = run_case(db, course_id, case, config)
                except (llm.LLMError, EmbeddingError) as exc:
                    db.rollback()
                    data = {"question": case["question"], "type": case["type"], "language": case["language"],
                            "answerable": case["answerable"], "expected": case["expected"],
                            "error": str(exc), "failure": "system"}
                results.append(data)
                db.add(EvalResult(run_id=run_id, case_id=case["id"], data=data))
                db.commit()
                if len(results) >= 3 and all(r.get("error") for r in results):
                    raise llm.LLMError(t("连续失败，已停止：{error}", error=results[-1]["error"]))
            run.metrics, run.status = summarize(results), "completed"
        except Exception as exc:
            logger.exception("Evaluation run %s failed", run_id)
            db.rollback()
            run.status = "failed"
            run.error = str(exc)[:300] if isinstance(exc, llm.LLMError) else t("评测运行出错，详情见后端日志")
            run.metrics = summarize(results) if results else None
        db.commit()


def describe_config(config: EvalConfig) -> dict:
    """Freeze everything that can change the result, for a fair comparison later."""
    model = llm.get_llm_config() if config.generate else None
    try:
        embedding = get_embedding_config().identifier if config.strategy != "keyword" else None
    except EmbeddingError:
        embedding = None
    return config.model_dump() | {"model": model.model if model else None, "embedding": embedding}


def add_to_bad_cases(db: Session, result: EvalResult) -> BadCase:
    name, values = "评测 #{run} · {case}", {"run": result.run_id, "case": result.case_id}
    existing = db.scalar(select(BadCase).where(BadCase.source == "eval", or_(*(
        func.substr(BadCase.detail, 1, len(marker) + 1) == marker + "\n"
        for marker in every_language(name, **values)))))
    if existing:
        return existing
    data = result.data
    case = BadCase(course_id=result.run.course_id, source="eval", question=data["question"],
                   detail=f"{t(name, **values)}\n{data.get('answer') or data.get('error') or t('仅检索，没有生成回答')}",
                   category=data.get("failure") or ("retrieval" if data.get("rank") is None else "unsorted"))
    db.add(case)
    db.commit()
    return case
