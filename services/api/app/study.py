"""Assignment breakdown, revision notes and quizzes, each tied to checked quotes."""
from datetime import date
from typing import Literal

from pydantic import BaseModel, Field, field_validator
from sqlalchemy.orm import Session

from app import llm, prompting
from app.evidence import Source, document_sources, render_sources, verify
from app.i18n import current_language, t
from app.models.document import Document


class Quoted(BaseModel):
    source: int | None = None
    quote: str = ""


class Requirement(Quoted):
    text: str


class Criterion(Quoted):
    criterion: str
    weight: str | None = None
    description: str = ""


class Step(BaseModel):
    title: str = Field(min_length=1, max_length=300)
    minutes: int = 60
    covers: list[int] = []

    @field_validator("minutes")
    @classmethod
    def sensible(cls, value: int) -> int:
        return max(10, min(value, 600))


class AssignmentOutput(BaseModel):
    title: str = Field(min_length=1, max_length=300)
    due_date: date | None = None
    due_text: str | None = None
    weight: str | None = None
    submission_format: str | None = None
    requirements: list[Requirement] = Field(min_length=1)
    rubric: list[Criterion] = []
    tasks: list[Step] = Field(min_length=1)
    focus: list[str] = []
    ambiguities: list[str] = []


class Point(Quoted):
    text: str


class Section(BaseModel):
    title: str
    points: list[Point]


class Flashcard(Quoted):
    front: str
    back: str


class Term(BaseModel):
    en: str
    zh: str = ""
    explanation: str = ""


class StudyOutput(BaseModel):
    summary: str
    sections: list[Section] = Field(min_length=1)
    flashcards: list[Flashcard] = []
    glossary: list[Term] = []


class QuestionOutput(Quoted):
    type: Literal["single", "boolean", "short"]
    topic: str = Field(min_length=1, max_length=120)
    question: str = Field(min_length=1)
    options: list[str] = []
    answer: str = Field(min_length=1)
    explanation: str = ""

    @field_validator("answer", mode="before")
    @classmethod
    def as_text(cls, value):
        return str(value).lower() if isinstance(value, bool) else value


class QuizOutput(BaseModel):
    questions: list[QuestionOutput] = Field(min_length=1)


class GradeOutput(BaseModel):
    score: Literal[0, 0.5, 1]
    feedback: str = ""


class NoTextError(RuntimeError):
    """The document has no usable text."""


def _load(document: Document) -> tuple[list[Source], dict]:
    if document.content.status != "ready":
        raise NoTextError(t("资料还没有解析完成"))
    try:
        sources, total = document_sources(document)
    except Exception:
        raise NoTextError(t("无法读取这份资料的原文件")) from None
    if not sources:
        raise NoTextError(t("这份资料里没有可用的文字"))
    return sources, {"covered_pages": sources[-1].page, "total_pages": total}


def _output_language() -> str:
    return "Output language: " + ("English" if current_language() == "en" else "Simplified Chinese")


def _cited(item: Quoted, sources: list[Source]) -> dict:
    return {**item.model_dump(exclude={"source", "quote"}),
            "citation": verify(sources, item.source, item.quote)}


def analyze_assignment(db: Session, document: Document) -> dict:
    sources, coverage = _load(document)
    system, version = prompting.load("assignment")
    result = llm.complete(db, feature="assignment", prompt_version=version, system=system,
                          user=f"Sources:\n{render_sources(sources)}\n\n{_output_language()}", schema=AssignmentOutput,
                          course_id=document.course_id)
    output = result.parsed
    covered = {index for task in output.tasks for index in task.covers}
    data = output.model_dump(mode="json")
    data["requirements"] = [
        {**_cited(item, sources), "covered": index in covered}
        for index, item in enumerate(output.requirements)]
    data["rubric"] = [_cited(item, sources) for item in output.rubric]
    return {**data, **coverage, "telemetry": result.telemetry()}


def build_study_set(db: Session, document: Document) -> dict:
    sources, coverage = _load(document)
    system, version = prompting.load("study")
    result = llm.complete(db, feature="study", prompt_version=version, system=system,
                          user=f"Sources:\n{render_sources(sources)}\n\n{_output_language()}", schema=StudyOutput,
                          course_id=document.course_id)
    output = result.parsed
    return {
        "summary": output.summary,
        "sections": [{"title": s.title, "points": [_cited(p, sources) for p in s.points]}
                     for s in output.sections],
        "flashcards": [_cited(card, sources) for card in output.flashcards],
        "glossary": [term.model_dump() for term in output.glossary],
        **coverage, "telemetry": result.telemetry(),
    }


def _valid_question(item: QuestionOutput) -> str | None:
    """Return the normalized answer, or None when the question cannot be used."""
    answer = item.answer.strip()
    if item.type == "single":
        letter = answer[:1].upper()
        usable = len(item.options) == 4 and len(set(item.options)) == 4 and letter in set("ABCD")
        return letter if usable and answer.strip(".、) ").upper() == letter else None
    if item.type == "boolean":
        return answer.lower() if answer.lower() in {"true", "false"} else None
    return answer


def build_quiz(
    db: Session, document: Document, *, count: int, difficulty: str, types: list[str],
    topic: str | None, existing_topics: list[str], existing_questions: list[str],
) -> tuple[list[dict], int]:
    """Return usable questions and how many were dropped.

    A question whose quote is not in the material is dropped, not shown with a
    warning: a student cannot be expected to notice a wrong answer key.
    """
    sources, _ = _load(document)
    system, version = prompting.load("quiz")
    avoid = "\n".join(f"- {text[:200]}" for text in existing_questions[-20:]) or "(none)"
    result = llm.complete(
        db, feature="quiz", prompt_version=version, system=system, schema=QuizOutput,
        course_id=document.course_id,
        user=(f"Sources:\n{render_sources(sources)}\n\nNumber of questions: {count}\n"
              f"Difficulty: {difficulty}\nAllowed types: {', '.join(types)}\n"
              f"Focus topic: {topic or '(any)'}\nExisting topics: {', '.join(existing_topics) or '(none)'}\n"
              f"Questions to avoid repeating:\n{avoid}\n{_output_language()}"))
    questions = []
    for item in result.parsed.questions[:count]:
        answer, citation = _valid_question(item), verify(sources, item.source, item.quote)
        if answer is None or item.type not in types or not citation or not citation["verified"]:
            continue
        questions.append({
            "type": item.type, "topic": item.topic.strip(), "difficulty": difficulty,
            "question": item.question, "options": item.options if item.type == "single" else [],
            "answer": answer, "explanation": item.explanation, "citation": citation})
    return questions, len(result.parsed.questions[:count]) - len(questions)


def grade_short_answer(db: Session, question, answer: str) -> tuple[float, str]:
    system, version = prompting.load("grade")
    result = llm.complete(
        db, feature="grade", prompt_version=version, system=system, schema=GradeOutput,
        course_id=question.course_id,
        user=(f"Question:\n{question.question}\n\nReference answer:\n{question.answer}\n\n"
              f"Course quote:\n{question.citation.get('quote') or ''}\n\n"
              f"<student_answer>\n{answer}\n</student_answer>\n\n{_output_language()}"))
    return float(result.parsed.score), result.parsed.feedback


def study_set_markdown(title: str, data: dict) -> str:
    def cite(item: dict) -> str:
        citation = item.get("citation")
        if not citation:
            return ""
        mark = "" if citation["verified"] else t("，引文未核实")
        return t("（{source}{mark}）", source=f"{citation['document_name']} · {citation['page']}", mark=mark)

    lines = [f"# {title}", "", data["summary"], ""]
    for section in data["sections"]:
        lines += [f"## {section['title']}", ""]
        lines += [f"- {point['text']}{cite(point)}" for point in section["points"]] + [""]
    if data["flashcards"]:
        lines += ["## " + t("知识卡片"), ""]
        for card in data["flashcards"]:
            lines += [t("**问：{text}**", text=card["front"]), "", t("答：{text}", text=card["back"]) + cite(card), ""]
    if data["glossary"]:
        def cell(text: str) -> str:
            return text.replace("|", "\\|").replace("\n", " ")
        lines += ["## " + t("中英术语对照"), "", f"| English | {t('中文')} | {t('解释')} |", "| --- | --- | --- |"]
        lines += [f"| {cell(term['en'])} | {cell(term['zh'])} | {cell(term['explanation'])} |" for term in data["glossary"]]
    return "\n".join(lines) + "\n"
