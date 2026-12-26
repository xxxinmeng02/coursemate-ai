"""Product-owner console: usage, evaluation runs, bad cases and prompt versions."""
from contextvars import copy_context
from typing import Literal

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import case, func, select
from sqlalchemy.orm import Session, sessionmaker

from app import evaluation, llm, prompting
from app.database import get_db, get_session_factory
from app.demo import create_demo_course
from app.document_processing import processing_states
from app.i18n import t
from app.models.course import Course
from app.models.document import Document
from app.models.learning import (
    BadCase, Conversation, EvalResult, EvalRun, LLMCall, Message, QuizAttempt, QuizQuestion, StudySet, Task,
)

router = APIRouter(tags=["admin"])


@router.post("/demo-course", status_code=201)
def demo_course(
    background_tasks: BackgroundTasks, db: Session = Depends(get_db),
    session_factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict:
    """Load the bundled sample course, which is also what evaluations run on."""
    return {"id": create_demo_course(db, session_factory, background_tasks)}


@router.get("/admin/overview")
def overview(db: Session = Depends(get_db)) -> dict:
    def count(column, *where) -> int:
        return db.scalar(select(func.count(func.distinct(column))).where(*where)) or 0

    answers = (Message.role == "assistant",)
    statuses = dict(db.execute(select(Message.status, func.count()).where(*answers).group_by(Message.status)).all())
    latencies = sorted(db.scalars(select(Message.latency_ms).where(
        *answers, Message.status != "retrieval_only", Message.latency_ms.is_not(None))))
    calls = db.execute(
        select(LLMCall.feature, func.count(), func.sum(case((LLMCall.ok, 0), else_=1)),
               func.sum(LLMCall.input_tokens), func.sum(LLMCall.output_tokens),
               func.sum(LLMCall.cost), func.count(LLMCall.cost), func.avg(LLMCall.latency_ms))
        .group_by(LLMCall.feature).order_by(LLMCall.feature)).all()
    return {
        "answers": sum(statuses.values()), "answer_statuses": statuses,
        "helpful": count(Message.id, Message.feedback == 1),
        "unhelpful": count(Message.id, Message.feedback == -1),
        "latency_p50_ms": evaluation.percentile(latencies, 0.5),
        "latency_p95_ms": evaluation.percentile(latencies, 0.95),
        # How far courses get through the study loop.
        "funnel": [
            {"step": t("建立课程"), "courses": count(Course.id)},
            {"step": t("上传资料"), "courses": count(Document.course_id)},
            {"step": t("提过问题"), "courses": count(Conversation.course_id)},
            {"step": t("生成笔记"), "courses": count(StudySet.course_id)},
            {"step": t("做过练习"), "courses": db.scalar(
                select(func.count(func.distinct(QuizQuestion.course_id))).join(QuizAttempt)) or 0},
            {"step": t("确认计划"), "courses": count(Task.course_id, Task.scheduled_date.is_not(None))},
        ],
        "calls": [{"feature": f, "calls": n, "failed": int(bad or 0), "input_tokens": int(i or 0),
                   "output_tokens": int(o or 0), "cost": cost if priced == n else None,
                   "avg_latency_ms": round(latency or 0)}
                  for f, n, bad, i, o, cost, priced, latency in calls],
        "open_bad_cases": count(BadCase.id, BadCase.status == "open"),
    }


@router.get("/admin/prompts")
def prompts() -> list[dict]:
    return prompting.list_prompts()


# --- Evaluation -----------------------------------------------------------

class RunRequest(BaseModel):
    course_id: int
    label: str | None = Field(default=None, max_length=200)
    config: evaluation.EvalConfig = evaluation.EvalConfig()


def _run(run: EvalRun, done: int) -> dict:
    return {"id": run.id, "label": run.label, "dataset": run.dataset, "status": run.status,
            "config": run.config, "metrics": run.metrics, "error": run.error,
            "created_at": run.created_at, "done": done}


@router.get("/admin/dataset")
def dataset(db: Session = Depends(get_db)) -> dict:
    data = evaluation.load_dataset()
    courses = [{"id": c.id, "name": c.name} for c in db.scalars(select(Course).order_by(Course.id))
               if not evaluation.missing_documents(db, c.id, data)]
    return {"id": data["id"], "name": t(data["name"]), "note": t(data["note"]), "cases": len(data["cases"]),
            "answerable": sum(c["answerable"] for c in data["cases"]), "courses": courses}


@router.get("/admin/evals")
def list_runs(db: Session = Depends(get_db)) -> list[dict]:
    done = dict(db.execute(select(EvalResult.run_id, func.count()).group_by(EvalResult.run_id)).all())
    return [_run(run, done.get(run.id, 0))
            for run in db.scalars(select(EvalRun).order_by(EvalRun.id.desc()).limit(50))]


@router.post("/admin/evals", status_code=202)
def start_run(
    payload: RunRequest, background_tasks: BackgroundTasks, db: Session = Depends(get_db),
    session_factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict:
    data = evaluation.load_dataset()
    if db.get(Course, payload.course_id) is None:
        raise HTTPException(status_code=404, detail=t("课程不存在或已删除"))
    if missing := evaluation.missing_documents(db, payload.course_id, data):
        raise HTTPException(status_code=409, detail=t("这门课缺少评测资料：{names}", names=", ".join(missing)))
    contents = [d.content for d in db.scalars(select(Document).where(Document.course_id == payload.course_id))]
    states = set(processing_states(db, contents).values())
    if "processing" in states:
        raise HTTPException(status_code=409, detail=t("资料还在处理，请稍后再开始评测"))
    if states != {"indexed"} and payload.config.strategy != "keyword":
        raise HTTPException(status_code=409, detail=t("有资料还没有建立向量索引，请先配置向量模型并重试处理"))
    if payload.config.generate and llm.get_llm_config() is None:
        raise llm.LLMNotConfiguredError(t("还没有连接大模型，只能运行“仅检索”评测"))
    try:
        prompting.load("answer", payload.config.prompt_version)
    except LookupError:
        raise HTTPException(status_code=422, detail=t("没有这个 Prompt 版本")) from None
    config = payload.config
    label = payload.label or " · ".join(
        [config.strategy, f"top {config.top_k}"]
        + ([f"prompt {config.prompt_version}", t("改写" if config.rewrite else "不改写")] if config.generate
           else [t("仅检索"), *([t("人工译文")] if config.reference_query else [])]))
    run = EvalRun(course_id=payload.course_id, dataset=data["id"], label=label, status="running",
                  config=evaluation.describe_config(config))
    db.add(run)
    db.commit()
    # The copied context carries the caller's key, which is not saved with the run.
    background_tasks.add_task(copy_context().run, evaluation.execute_run, session_factory, run.id)
    return _run(run, 0)


@router.get("/admin/evals/{run_id}")
def get_run(run_id: int, db: Session = Depends(get_db)) -> dict:
    run = db.get(EvalRun, run_id)
    if run is None:
        raise HTTPException(status_code=404, detail=t("评测记录不存在"))
    return {**_run(run, len(run.results)), "results": [
        {"id": r.id, "case_id": r.case_id, "human_verdict": r.human_verdict, **r.data} for r in run.results]}


class Verdict(BaseModel):
    verdict: Literal["pass", "fail"] | None


@router.post("/admin/eval-results/{result_id}/verdict")
def set_verdict(result_id: int, payload: Verdict, db: Session = Depends(get_db)) -> dict:
    result = db.get(EvalResult, result_id)
    if result is None:
        raise HTTPException(status_code=404, detail=t("评测记录不存在"))
    result.human_verdict = payload.verdict
    db.commit()
    return {"id": result.id, "human_verdict": result.human_verdict}


@router.post("/admin/eval-results/{result_id}/bad-case", status_code=201)
def promote_result(result_id: int, db: Session = Depends(get_db)) -> dict:
    result = db.get(EvalResult, result_id)
    if result is None:
        raise HTTPException(status_code=404, detail=t("评测记录不存在"))
    return _bad_case(evaluation.add_to_bad_cases(db, result))


# --- Bad cases ------------------------------------------------------------

Category = Literal["unsorted", "retrieval", "citation", "unsupported", "incomplete", "over_refusal",
                   "should_refuse", "expression", "system", "feature_request"]


class BadCaseUpdate(BaseModel):
    category: Category | None = None
    status: Literal["open", "planned", "fixed", "wont_fix"] | None = None
    note: str | None = Field(default=None, max_length=4000)


def _bad_case(row: BadCase) -> dict:
    return {"id": row.id, "course_id": row.course_id, "source": row.source, "question": row.question,
            "detail": row.detail, "category": row.category, "status": row.status,
            "note": row.note, "created_at": row.created_at}


@router.get("/admin/bad-cases")
def list_bad_cases(db: Session = Depends(get_db)) -> list[dict]:
    return [_bad_case(row) for row in db.scalars(select(BadCase).order_by(BadCase.id.desc()).limit(200))]


@router.patch("/admin/bad-cases/{case_id}")
def update_bad_case(case_id: int, payload: BadCaseUpdate, db: Session = Depends(get_db)) -> dict:
    row = db.get(BadCase, case_id)
    if row is None:
        raise HTTPException(status_code=404, detail=t("记录不存在"))
    for field, value in payload.model_dump(exclude_none=True).items():
        setattr(row, field, value)
    db.commit()
    return _bad_case(row)
