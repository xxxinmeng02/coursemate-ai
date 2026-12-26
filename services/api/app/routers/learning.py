"""Student-facing features: dashboard, Q&A, assignments, revision, quizzes, planning."""
from datetime import date, timedelta
import re
from typing import Literal
from urllib.parse import quote as url_quote

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Response
from pydantic import BaseModel, Field
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session, selectinload, sessionmaker

from app import embeddings, llm, planner, providers, qa, study
from app.accounts import current_user
from app.database import get_db, get_session_factory
from app.demo import create_demo_course
from app.embeddings import EmbeddingError
from app.i18n import Language, every_language, t, use_language
from app.models.course import Course
from app.models.document import Document
from app.models.learning import (
    Assignment, BadCase, Conversation, Message, QuizAttempt, QuizQuestion, StudySet, Task,
)
from app.models.user import User

router = APIRouter(tags=["learning"])


def _get(db: Session, model, row_id: int):
    row = db.get(model, row_id)
    if row is None:
        raise HTTPException(status_code=404, detail=t("内容不存在或已删除"))
    return row


def _document(db: Session, course_id: int, document_id: int) -> Document:
    document = db.get(Document, document_id)
    if document is None or document.course_id != course_id:
        raise HTTPException(status_code=404, detail=t("资料不存在或已删除"))
    return document


def _generate(build, *args, **kwargs):
    try:
        return build(*args, **kwargs)
    except study.NoTextError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from None


# --- Overview -------------------------------------------------------------

@router.get("/status")
def service_status() -> dict:
    config = llm.get_llm_config()
    return {"llm": config.model if config else None, "embeddings": embeddings.is_configured()}


@router.get("/llm/providers")
def llm_providers() -> dict:
    return providers.describe()


@router.post("/llm/test")
def llm_test(db: Session = Depends(get_db)) -> dict:
    """Try the key sent with this request. Costs the key's owner a few tokens."""
    result = llm.test_connection(db)
    return {"model": result.model, "latency_ms": result.latency_ms}


@router.post("/demo-course", status_code=201)
def demo_course(
    background_tasks: BackgroundTasks,
    user: User = Depends(current_user), db: Session = Depends(get_db),
    session_factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict:
    """Load the bundled sample course, which is also what evaluations run on."""
    return {"id": create_demo_course(db, user, session_factory, background_tasks)}


def _task(task: Task) -> dict:
    return {"id": task.id, "course_id": task.course_id, "assignment_id": task.assignment_id,
            "title": task.title, "kind": task.kind, "minutes": task.minutes,
            "due_date": task.due_date, "scheduled_date": task.scheduled_date,
            "reason": task.reason, "from_plan": task.from_plan, "done": task.done}


def _mastery(db: Session, course_id: int) -> list[planner.Mastery]:
    rows = db.execute(
        select(QuizQuestion.topic, QuizAttempt.score)
        .join(QuizAttempt, QuizAttempt.question_id == QuizQuestion.id)
        .where(QuizQuestion.course_id == course_id)).all()
    return planner.summarize_mastery([(topic, score) for topic, score in rows])


@router.get("/dashboard")
def dashboard(
    today: date | None = None, user: User = Depends(current_user), db: Session = Depends(get_db),
) -> dict:
    """What needs attention now, across the user's courses. ``today`` is the student's local date."""
    today = today or date.today()
    courses = db.scalars(select(Course).where(Course.user_id == user.id).order_by(Course.id)).all()
    own_courses = [course.id for course in courses]
    tasks = db.scalars(select(Task).where(Task.course_id.in_(own_courses)).order_by(Task.scheduled_date, Task.id)).all()
    documents = dict(db.execute(
        select(Document.course_id, func.count())
        .where(Document.course_id.in_(own_courses)).group_by(Document.course_id)).all())
    assignments = db.scalars(
        select(Assignment).where(Assignment.course_id.in_(own_courses), Assignment.due_date >= today)
        .order_by(Assignment.due_date).limit(5)).all()
    recent = db.scalars(select(Conversation).where(Conversation.course_id.in_(own_courses))
                        .order_by(Conversation.id.desc()).limit(4)).all()
    weak = []
    cards = []
    for course in courses:
        own = [task for task in tasks if task.course_id == course.id]
        topics = [m for m in _mastery(db, course.id) if m.level == "weak"]
        weak += [{"course_id": course.id, "topic": m.topic, "accuracy": m.accuracy,
                  "attempts": m.attempts} for m in topics]
        cards.append({"id": course.id, "name": course.name, "exam_date": course.exam_date,
                      "documents": documents.get(course.id, 0), "tasks": len(own),
                      "tasks_done": sum(task.done for task in own)})
    return {
        "courses": cards,
        "today": [_task(t) for t in tasks if t.scheduled_date == today],
        "overdue": [_task(t) for t in tasks if not t.done and (
            (t.scheduled_date and t.scheduled_date < today) or (t.due_date and t.due_date < today))],
        "deadlines": [{"id": a.id, "course_id": a.course_id, "title": a.title,
                       "due_date": a.due_date, "confirmed": a.confirmed} for a in assignments],
        "weak_topics": sorted(weak, key=lambda item: item["accuracy"])[:5],
        "recent": [{"id": c.id, "course_id": c.course_id, "title": c.title} for c in recent],
    }


# --- Q&A ------------------------------------------------------------------

class AskRequest(BaseModel):
    question: str = Field(min_length=1, max_length=2000)
    conversation_id: int | None = None
    language: qa.Language = "zh"
    detail: qa.Detail = "standard"


class FeedbackRequest(BaseModel):
    value: Literal[1, -1]
    reason: str | None = Field(default=None, max_length=500)


def _message(message: Message) -> dict:
    return {"id": message.id, "role": message.role, "content": message.content,
            "status": message.status, "citations": message.citations or [],
            "details": message.details or {}, "latency_ms": message.latency_ms,
            "feedback": message.feedback}


@router.post("/courses/{course_id}/ask")
def ask(course_id: int, payload: AskRequest, db: Session = Depends(get_db)) -> dict:
    question = payload.question.strip()
    if not question:
        raise HTTPException(status_code=422, detail=t("请输入问题"))
    _get(db, Course, course_id)
    conversation, turns = None, []
    if payload.conversation_id is not None:
        conversation = _get(db, Conversation, payload.conversation_id)
        if conversation.course_id != course_id:
            raise HTTPException(status_code=404, detail=t("内容不存在或已删除"))
        turns = [(m.role, m.content) for m in conversation.messages if m.status != "retrieval_only"]
    try:
        result = qa.answer_question(db, course_id, question, turns=turns,
                                    language=payload.language, detail=payload.detail)
    except EmbeddingError:
        raise HTTPException(status_code=503, detail=t("向量模型不可用，请检查 EMBEDDING_ 开头的配置")) from None
    # Saved only after an answer exists, so a failed call leaves no half exchange.
    if conversation is None:
        conversation = Conversation(course_id=course_id, title=question[:80])
        db.add(conversation)
        db.flush()
    answer = Message(conversation_id=conversation.id, role="assistant", content=result["answer"],
                     status=result["status"], citations=result["citations"],
                     details=result["details"], latency_ms=result["latency_ms"])
    db.add(Message(conversation_id=conversation.id, role="user", content=question))
    db.flush()
    db.add(answer)
    db.commit()
    return {"conversation_id": conversation.id, "message": _message(answer)}


@router.get("/courses/{course_id}/conversations")
def list_conversations(course_id: int, db: Session = Depends(get_db)) -> list[dict]:
    rows = db.scalars(select(Conversation).where(Conversation.course_id == course_id)
                      .order_by(Conversation.id.desc()).limit(50))
    return [{"id": c.id, "title": c.title, "created_at": c.created_at} for c in rows]


@router.get("/conversations/{conversation_id}")
def get_conversation(conversation_id: int, db: Session = Depends(get_db)) -> dict:
    conversation = _get(db, Conversation, conversation_id)
    return {"id": conversation.id, "course_id": conversation.course_id, "title": conversation.title,
            "messages": [_message(m) for m in conversation.messages]}


@router.delete("/conversations/{conversation_id}", status_code=204)
def delete_conversation(conversation_id: int, db: Session = Depends(get_db)) -> Response:
    db.delete(_get(db, Conversation, conversation_id))
    db.commit()
    return Response(status_code=204)


@router.post("/messages/{message_id}/feedback")
def give_feedback(
    message_id: int, payload: FeedbackRequest,
    user: User = Depends(current_user), db: Session = Depends(get_db),
) -> dict:
    """Store the rating. The owner's own thumbs-down also opens a bad case.

    Bad cases quote the question and the answer, so other students' are not copied there.
    """
    message = _get(db, Message, message_id)
    if message.role != "assistant":
        raise HTTPException(status_code=409, detail=t("只能评价 AI 的回答"))
    message.feedback, message.feedback_reason = payload.value, payload.reason
    case = db.scalar(select(BadCase).where(BadCase.message_id == message_id))
    if payload.value == -1 and user.is_admin:
        messages = message.conversation.messages
        question = next((m.content for m in reversed(messages) if m.role == "user" and m.id < message.id), "")
        if case is None:
            case = BadCase(course_id=message.conversation.course_id, message_id=message_id,
                           source="feedback", question=question, detail=t(""))
            db.add(case)
        case.detail = t("用户反馈：{reason}\n\n回答：{answer}",
                        reason=payload.reason or t("未填写原因"), answer=message.content)
    elif case is not None and case.status == "open":
        db.delete(case)
    db.commit()
    return _message(message)


# --- Assignments ----------------------------------------------------------

class DocumentRequest(BaseModel):
    document_id: int


class AssignmentTask(BaseModel):
    title: str = Field(min_length=1, max_length=300)
    minutes: int = Field(ge=10, le=600)


class ConfirmAssignment(BaseModel):
    due_date: date | None = None
    tasks: list[AssignmentTask] = Field(min_length=1, max_length=30)


def _assignment(row: Assignment) -> dict:
    return {"id": row.id, "document_id": row.document_id, "title": row.title,
            "due_date": row.due_date, "confirmed": row.confirmed, "data": row.data}


@router.get("/courses/{course_id}/assignments")
def list_assignments(course_id: int, db: Session = Depends(get_db)) -> list[dict]:
    return [_assignment(row) for row in db.scalars(
        select(Assignment).where(Assignment.course_id == course_id).order_by(Assignment.id.desc()))]


@router.post("/courses/{course_id}/assignments", status_code=201)
def analyze_assignment(course_id: int, payload: DocumentRequest, db: Session = Depends(get_db)) -> dict:
    document = _document(db, course_id, payload.document_id)
    data = _generate(study.analyze_assignment, db, document)
    due = data.pop("due_date")
    row = Assignment(course_id=course_id, document_id=document.id, title=data.pop("title"),
                     due_date=date.fromisoformat(due) if due else None, data=data)
    db.add(row)
    db.commit()
    return _assignment(row)


@router.post("/assignments/{assignment_id}/confirm")
def confirm_assignment(assignment_id: int, payload: ConfirmAssignment, db: Session = Depends(get_db)) -> dict:
    """The student checks the due date and steps before they become tasks."""
    row = _get(db, Assignment, assignment_id)
    if row.confirmed:
        raise HTTPException(status_code=409, detail=t("这份作业已经加入任务清单"))
    row.confirmed, row.due_date = True, payload.due_date
    db.add_all(Task(course_id=row.course_id, assignment_id=row.id, title=item.title,
                    kind="assignment", minutes=item.minutes, due_date=payload.due_date)
               for item in payload.tasks)
    db.commit()
    return _assignment(row)


@router.delete("/assignments/{assignment_id}", status_code=204)
def delete_assignment(assignment_id: int, db: Session = Depends(get_db)) -> Response:
    db.delete(_get(db, Assignment, assignment_id))
    db.commit()
    return Response(status_code=204)


# --- Revision -------------------------------------------------------------

@router.get("/courses/{course_id}/study-sets")
def list_study_sets(course_id: int, db: Session = Depends(get_db)) -> list[dict]:
    rows = db.scalars(select(StudySet).where(StudySet.course_id == course_id).order_by(StudySet.id.desc()))
    return [{"id": r.id, "title": r.title, "created_at": r.created_at, "data": r.data} for r in rows]


@router.post("/courses/{course_id}/study-sets", status_code=201)
def create_study_set(course_id: int, payload: DocumentRequest, db: Session = Depends(get_db)) -> dict:
    document = _document(db, course_id, payload.document_id)
    data = _generate(study.build_study_set, db, document)
    row = StudySet(course_id=course_id, title=t("{name} 复习笔记", name=document.name)[:300], data=data)
    db.add(row)
    db.commit()
    return {"id": row.id, "title": row.title, "created_at": row.created_at, "data": row.data}


@router.get("/study-sets/{set_id}/export")
def export_study_set(set_id: int, language: Language | None = None, db: Session = Depends(get_db)) -> Response:
    """A download link cannot send headers, so it names the language in its address."""
    if language:
        use_language(language)
    row = _get(db, StudySet, set_id)
    name = url_quote(re.sub(r'[\\/:*?"<>|\r\n]+', "_", row.title) + ".md")
    return Response(study.study_set_markdown(row.title, row.data), media_type="text/markdown; charset=utf-8",
                    headers={"Content-Disposition": f"attachment; filename*=UTF-8''{name}"})


@router.delete("/study-sets/{set_id}", status_code=204)
def delete_study_set(set_id: int, db: Session = Depends(get_db)) -> Response:
    db.delete(_get(db, StudySet, set_id))
    db.commit()
    return Response(status_code=204)


# --- Quizzes --------------------------------------------------------------

class QuizRequest(DocumentRequest):
    count: int = Field(default=5, ge=1, le=10)
    difficulty: Literal["easy", "medium", "hard"] = "medium"
    types: list[Literal["single", "boolean", "short"]] = Field(
        default=["single", "boolean", "short"], min_length=1)
    topic: str | None = Field(default=None, max_length=120)


class AttemptRequest(BaseModel):
    answer: str = Field(min_length=1, max_length=4000)


def _question(row: QuizQuestion) -> dict:
    last = row.attempts[-1] if row.attempts else None
    data = {"id": row.id, "type": row.type, "topic": row.topic, "difficulty": row.difficulty,
            "question": row.question, "options": row.options, "attempts": len(row.attempts),
            "last_attempt": None}
    if last:  # The answer key is only sent once the student has tried.
        data["last_attempt"] = {"answer": last.answer, "score": last.score, "feedback": last.feedback}
        data |= {"answer": row.answer, "explanation": row.explanation, "citation": row.citation}
    return data


@router.get("/courses/{course_id}/quiz")
def get_quiz(course_id: int, db: Session = Depends(get_db)) -> dict:
    rows = db.scalars(select(QuizQuestion).options(selectinload(QuizQuestion.attempts))
                      .where(QuizQuestion.course_id == course_id).order_by(QuizQuestion.id.desc()))
    return {"questions": [_question(row) for row in rows],
            "mastery": [{"topic": m.topic, "attempts": m.attempts, "accuracy": m.accuracy,
                         "level": m.level} for m in _mastery(db, course_id)]}


@router.post("/courses/{course_id}/quiz", status_code=201)
def create_quiz(course_id: int, payload: QuizRequest, db: Session = Depends(get_db)) -> dict:
    document = _document(db, course_id, payload.document_id)
    existing = db.execute(select(QuizQuestion.topic, QuizQuestion.question)
                          .where(QuizQuestion.course_id == course_id).order_by(QuizQuestion.id)).all()
    questions, dropped = _generate(
        study.build_quiz, db, document, count=payload.count, difficulty=payload.difficulty,
        types=payload.types, topic=payload.topic,
        existing_topics=sorted({topic for topic, _ in existing}),
        existing_questions=[question for _, question in existing])
    rows = [QuizQuestion(course_id=course_id, **question) for question in questions]
    db.add_all(rows)
    db.commit()
    return {"questions": [_question(row) for row in rows], "dropped": dropped}


@router.post("/quiz/{question_id}/attempts")
def answer_quiz(question_id: int, payload: AttemptRequest, db: Session = Depends(get_db)) -> dict:
    question = _get(db, QuizQuestion, question_id)
    answer, feedback = payload.answer.strip(), None
    if question.type == "short":
        score, feedback = study.grade_short_answer(db, question, answer)
    else:
        score = float(answer.casefold() == question.answer.casefold())
    question.attempts.append(QuizAttempt(answer=answer, score=score, feedback=feedback))
    db.commit()
    return _question(question)


@router.delete("/quiz/{question_id}", status_code=204)
def delete_question(question_id: int, db: Session = Depends(get_db)) -> Response:
    db.delete(_get(db, QuizQuestion, question_id))
    db.commit()
    return Response(status_code=204)


# --- Tasks and planning ---------------------------------------------------

class TaskCreate(BaseModel):
    title: str = Field(min_length=1, max_length=300)
    minutes: int = Field(default=30, ge=5, le=600)
    due_date: date | None = None


class TaskUpdate(BaseModel):
    done: bool | None = None
    title: str | None = Field(default=None, min_length=1, max_length=300)
    minutes: int | None = Field(default=None, ge=5, le=600)
    scheduled_date: date | None = None


class PlanEntry(BaseModel):
    title: str = Field(min_length=1, max_length=300)
    kind: Literal["assignment", "review", "practice", "custom"]
    minutes: int = Field(ge=1, le=600)
    scheduled_date: date
    reason: str | None = Field(default=None, max_length=300)
    task_id: int | None = None


class PlanConfirm(BaseModel):
    entries: list[PlanEntry] = Field(max_length=500)


@router.get("/courses/{course_id}/tasks")
def list_tasks(course_id: int, db: Session = Depends(get_db)) -> list[dict]:
    return [_task(t) for t in db.scalars(
        select(Task).where(Task.course_id == course_id)
        .order_by(Task.scheduled_date.asc().nulls_last(), Task.id))]


@router.post("/courses/{course_id}/tasks", status_code=201)
def create_task(course_id: int, payload: TaskCreate, db: Session = Depends(get_db)) -> dict:
    _get(db, Course, course_id)
    task = Task(course_id=course_id, kind="custom", **payload.model_dump())
    db.add(task)
    db.commit()
    return _task(task)


@router.patch("/tasks/{task_id}")
def update_task(task_id: int, payload: TaskUpdate, db: Session = Depends(get_db)) -> dict:
    task = _get(db, Task, task_id)
    for field, value in payload.model_dump(exclude_unset=True).items():
        if value is not None or field == "scheduled_date":
            setattr(task, field, value)
    db.commit()
    return _task(task)


@router.delete("/tasks/{task_id}", status_code=204)
def delete_task(task_id: int, db: Session = Depends(get_db)) -> Response:
    db.delete(_get(db, Task, task_id))
    db.commit()
    return Response(status_code=204)


@router.post("/courses/{course_id}/plan/preview")
def preview_plan(course_id: int, today: date | None = None, db: Session = Depends(get_db)) -> dict:
    """Propose a schedule without saving anything."""
    course = _get(db, Course, course_id)
    today = today or date.today()
    tasks = db.scalars(select(Task).where(Task.course_id == course_id).order_by(Task.id)).all()
    finished = {re.sub(r"(（\d+/\d+）| \(\d+/\d+\))$", "", task.title) for task in tasks if task.done and task.from_plan
                and task.scheduled_date and task.scheduled_date >= today - timedelta(days=30)}
    mastery = _mastery(db, course_id)
    items = planner.build_items(
        today=today, exam_date=course.exam_date if course.exam_date and course.exam_date >= today else None,
        open_tasks=[{"id": t.id, "title": t.title, "kind": t.kind, "minutes": t.minutes,
                     "due_date": t.due_date} for t in tasks if not t.done and not t.from_plan],
        lectures=list(db.scalars(select(Document.name).where(
            Document.course_id == course_id, Document.kind == "lecture").order_by(Document.id))),
        mastery=mastery)
    # A lecture already reviewed is not scheduled again; weak topics are, because
    # they stay on the list only while quiz results still show a problem.
    items = [i for i in items if not (
        i.lecture and finished.intersection(every_language("复习：{name}", name=i.lecture)))]
    entries, dropped = planner.schedule(items, today=today, daily_minutes=course.daily_minutes)
    return {"entries": entries, "dropped": dropped,
            "weak_topics": [m.topic for m in mastery if m.level == "weak"]}


@router.post("/courses/{course_id}/plan/confirm")
def confirm_plan(course_id: int, payload: PlanConfirm, db: Session = Depends(get_db)) -> list[dict]:
    """Apply a reviewed plan, replacing unfinished entries of the previous plan."""
    _get(db, Course, course_id)
    db.execute(delete(Task).where(Task.course_id == course_id, Task.from_plan.is_(True),
                                  Task.done.is_(False)))
    by_task: dict[int, list[PlanEntry]] = {}
    for entry in payload.entries:
        if entry.task_id is None:
            db.add(Task(course_id=course_id, from_plan=True, **entry.model_dump(exclude={"task_id"})))
        else:
            by_task.setdefault(entry.task_id, []).append(entry)
    for task_id, entries in by_task.items():
        task = db.get(Task, task_id)
        if task is None or task.course_id != course_id or task.done:
            continue
        if len(entries) == 1:
            task.scheduled_date, task.minutes = entries[0].scheduled_date, entries[0].minutes
            continue
        # A step spread over several days becomes one checkbox per day.
        for entry in entries:
            db.add(Task(course_id=course_id, assignment_id=task.assignment_id, due_date=task.due_date,
                        **entry.model_dump(exclude={"task_id"})))
        db.delete(task)
    db.commit()
    return list_tasks(course_id, db)
