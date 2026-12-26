"""The whole study loop over HTTP, with only the model and vector search faked."""
import json

import httpx
import pytest
from fastapi.testclient import TestClient

from app import embeddings, llm, qa, storage
from app.database import get_db, get_session_factory
from app.main import app
from app.retrieval import RetrievalResult

GRAIN = "The grain states exactly what one row of the fact table represents"


@pytest.fixture()
def client(sqlite_factory, tmp_path, monkeypatch, sign_in):
    monkeypatch.setattr(storage, "STORAGE_DIR", tmp_path)
    monkeypatch.setattr(embeddings, "embed_text", lambda text, config=None: [1.0] + [0.0] * 1535)
    for name in ("LLM_BASE_URL", "LLM_API_KEY", "LLM_MODEL", "LLM_INPUT_PRICE", "LLM_OUTPUT_PRICE", "LLM_EXTRA_BODY"):
        monkeypatch.delenv(name, raising=False)

    def fake_retrieve(db, course_id, query, top_k, strategy):
        if "nothing" in query:
            return [], strategy
        return [RetrievalResult(7, GRAIN + ", for example one receipt line.", 2, 2,
                                "Lecture 2 - Dimensional Modelling.pdf", 0.9)], strategy

    def session():
        with sqlite_factory() as db:
            yield db

    monkeypatch.setattr(qa, "retrieve", fake_retrieve)
    app.dependency_overrides[get_db] = session
    app.dependency_overrides[get_session_factory] = lambda: sqlite_factory
    yield sign_in(TestClient(app))
    app.dependency_overrides.clear()


@pytest.fixture()
def model(monkeypatch):
    """Queue model replies; records every request the app sends."""
    monkeypatch.setenv("LLM_BASE_URL", "https://llm.example/v1")
    monkeypatch.setenv("LLM_API_KEY", "secret-key")
    monkeypatch.setenv("LLM_MODEL", "test-model")
    monkeypatch.setenv("LLM_INPUT_PRICE", "1")
    monkeypatch.setenv("LLM_OUTPUT_PRICE", "2")
    replies, requests = [], []

    def handle(request):
        requests.append(json.loads(request.content))
        reply = replies.pop(0)
        if isinstance(reply, int):
            return httpx.Response(reply, json={"error": "secret provider detail"})
        text = reply if isinstance(reply, str) else json.dumps(reply)
        return httpx.Response(200, json={"choices": [{"message": {"content": text}}],
                                         "usage": {"prompt_tokens": 1000, "completion_tokens": 500}})

    monkeypatch.setattr(llm.httpx, "post", httpx.Client(transport=httpx.MockTransport(handle)).post)
    replies_and_requests = type("Model", (), {"replies": replies, "requests": requests})
    return replies_and_requests


@pytest.fixture()
def course(client):
    course_id = client.post("/demo-course").json()["id"]
    documents = {d["name"]: d for d in client.get(f"/courses/{course_id}").json()["documents"]}
    assert {d["processing_state"] for d in documents.values()} == {"indexed"}
    return course_id, {name: d["id"] for name, d in documents.items()}


def answer(text="一行代表什么 [1]", quote="what one row of the fact table represents", status="answered"):
    return {"status": status, "answer": text, "quotes": [{"source": 1, "quote": quote}], "follow_ups": ["?"]}


def test_demo_course_is_created_once_with_every_file_type(client, course):
    course_id, documents = course
    assert client.post("/demo-course").json()["id"] == course_id
    assert len(client.get("/courses").json()) == 1
    pptx = next(i for name, i in documents.items() if name.endswith(".pptx"))
    pages = client.get(f"/courses/{course_id}/documents/{pptx}/pages").json()["pages"]
    assert len(pages) == 5 and "Vanity Metrics" in pages[2]


def test_ask_without_a_model_returns_passages_and_says_so(client, course):
    body = client.post(f"/courses/{course[0]}/ask", json={"question": "什么是粒度"}).json()
    assert body["message"]["status"] == "retrieval_only"
    assert body["message"]["citations"][0]["page"] == 2


def test_chinese_question_is_rewritten_answered_and_followed_up(client, course, model):
    model.replies += [{"query": "What is the grain of a fact table?"}, answer()]
    first = client.post(f"/courses/{course[0]}/ask", json={"question": "什么是粒度"}).json()
    message = first["message"]
    assert message["status"] == "answered" and message["citations"][0]["verified"]
    assert message["details"]["query"] == "What is the grain of a fact table?"
    assert [round(c["cost"], 6) for c in message["details"]["calls"]] == [0.002, 0.002]

    model.replies += [{"query": "Why declare the grain first?"}, answer(quote="invented supporting sentence")]
    second = client.post(f"/courses/{course[0]}/ask", json={
        "question": "那为什么要先定它", "conversation_id": first["conversation_id"]}).json()
    assert second["message"]["status"] == "unverified"
    assert "什么是粒度" in model.requests[2]["messages"][1]["content"]
    saved = client.get(f"/conversations/{first['conversation_id']}").json()
    assert [m["role"] for m in saved["messages"]] == ["user", "assistant"] * 2


def test_no_evidence_means_no_answer_call(client, course, model):
    body = client.post(f"/courses/{course[0]}/ask", json={"question": "nothing relevant"}).json()
    assert body["message"]["status"] == "insufficient" and model.requests == []


def test_invalid_json_is_repaired_once_and_provider_errors_stay_private(client, course, model):
    model.replies += ["not json", "```json\n" + json.dumps(answer()) + "\n```"]
    ok = client.post(f"/courses/{course[0]}/ask", json={"question": "What is grain?"})
    assert ok.json()["message"]["status"] == "answered"
    model.replies += [500]
    failed = client.post(f"/courses/{course[0]}/ask", json={"question": "What is grain?"})
    assert failed.status_code == 502 and "secret" not in failed.text
    assert len(client.get(f"/courses/{course[0]}/conversations").json()) == 1  # no half-saved exchange
    calls = client.get("/admin/overview").json()["calls"]
    assert [(c["feature"], c["calls"], c["failed"]) for c in calls] == [("answer", 2, 1)]


def test_negative_feedback_opens_one_bad_case_and_can_be_withdrawn(client, course, model):
    model.replies.append(answer())
    message = client.post(f"/courses/{course[0]}/ask", json={"question": "What is grain?"}).json()["message"]
    for reason in ("引用不对", "没答到点上"):
        client.post(f"/messages/{message['id']}/feedback", json={"value": -1, "reason": reason})
    cases = client.get("/admin/bad-cases").json()
    assert len(cases) == 1 and "没答到点上" in cases[0]["detail"] and cases[0]["question"] == "What is grain?"
    fixed = client.patch(f"/admin/bad-cases/{cases[0]['id']}", json={"category": "citation", "status": "planned"}).json()
    assert (fixed["category"], fixed["status"]) == ("citation", "planned")
    client.post(f"/messages/{message['id']}/feedback", json={"value": 1})
    assert len(client.get("/admin/bad-cases").json()) == 1  # already triaged, so kept


def test_assignment_to_tasks_to_plan(client, course, model):
    course_id, documents = course
    model.replies.append({
        "title": "作业二", "due_date": "2027-03-19", "due_text": "Friday 19 March 2027", "weight": "30%",
        "requirements": [
            {"text": "报告不超过 2000 词", "source": 2, "quote": "no more than 2,000 words"},
            {"text": "至少三个 KPI", "source": 2, "quote": "at least nine KPIs"}],
        "rubric": [], "tasks": [{"title": "写报告", "minutes": 150, "covers": [0]}]})
    row = client.post(f"/courses/{course_id}/assignments",
                      json={"document_id": documents["Assignment 2 Specification.pdf"]}).json()
    first, second = row["data"]["requirements"]
    assert first["covered"] and first["citation"]["verified"]
    assert not second["covered"] and not second["citation"]["verified"]
    assert client.get(f"/courses/{course_id}/tasks").json() == []  # nothing before confirmation

    body = {"due_date": "2027-03-19", "tasks": [{"title": "写报告", "minutes": 150}]}
    assert client.post(f"/assignments/{row['id']}/confirm", json=body).json()["confirmed"]
    assert client.post(f"/assignments/{row['id']}/confirm", json=body).status_code == 409

    client.patch(f"/courses/{course_id}", json={"exam_date": "2027-03-25", "daily_minutes": 60})
    preview = client.post(f"/courses/{course_id}/plan/preview?today=2027-03-10").json()
    assert not any(t["scheduled_date"] for t in client.get(f"/courses/{course_id}/tasks").json())
    tasks = client.post(f"/courses/{course_id}/plan/confirm", json={"entries": preview["entries"]}).json()
    assert sum(t["minutes"] for t in tasks if t["kind"] == "assignment") == 150
    again = client.post(f"/courses/{course_id}/plan/preview?today=2027-03-10").json()
    after = client.post(f"/courses/{course_id}/plan/confirm", json={"entries": again["entries"]}).json()
    assert len(after) == len(tasks)  # replanning replaces, it does not pile up


def test_quiz_hides_answers_drops_unproven_questions_and_finds_weak_topics(client, course, model):
    course_id, documents = course
    good = {"type": "boolean", "topic": "粒度", "question": "先选维度再定粒度", "answer": False,
            "explanation": "先定粒度", "source": 2, "quote": "comes before choosing dimensions or facts"}
    model.replies.append({"questions": [good, good | {"question": "另一题"}, good | {"quote": "not in the lecture text"}]})
    made = client.post(f"/courses/{course_id}/quiz", json={
        "document_id": documents["Lecture 2 - Dimensional Modelling.pdf"], "count": 3}).json()
    assert made["dropped"] == 1 and "answer" not in made["questions"][0]
    for question in made["questions"]:
        result = client.post(f"/quiz/{question['id']}/attempts", json={"answer": "true"}).json()
        assert result["last_attempt"]["score"] == 0 and result["answer"] == "false"
    assert client.get(f"/courses/{course_id}/quiz").json()["mastery"][0]["level"] == "weak"
    plan = client.post(f"/courses/{course_id}/plan/preview?today=2027-03-10").json()
    assert plan["weak_topics"] == ["粒度"] and plan["entries"][0]["title"] == "重学薄弱点：粒度"
    assert client.get("/dashboard?today=2027-03-10").json()["weak_topics"][0]["topic"] == "粒度"


def test_study_set_exports_markdown_with_sources(client, course, model):
    course_id, documents = course
    model.replies.append({
        "summary": "讲维度建模", "sections": [{"title": "粒度", "points": [{"text": "先定粒度", "source": 2, "quote": GRAIN}]}],
        "flashcards": [], "glossary": [{"en": "grain | row", "zh": "粒度", "explanation": ""}]})
    row = client.post(f"/courses/{course_id}/study-sets",
                      json={"document_id": documents["Lecture 2 - Dimensional Modelling.pdf"]}).json()
    assert (row["data"]["covered_pages"], row["data"]["total_pages"]) == (5, 5)
    export = client.get(f"/study-sets/{row['id']}/export")
    assert "先定粒度（Lecture 2 - Dimensional Modelling.pdf · 2）" in export.text
    assert "grain \\| row" in export.text


def test_an_english_student_gets_english_notes_plans_and_exports(client, course, model):
    course_id, documents = course
    english = {"Accept-Language": "en"}
    assert client.post("/demo-course", headers=english).json()["id"] == course_id  # Not a second copy.
    model.replies.append({
        "summary": "Dimensional modelling", "sections": [{"title": "Grain", "points": [{"text": "Declare it first", "source": 2, "quote": GRAIN}]}],
        "flashcards": [{"front": "Why?", "back": "Because.", "source": 2, "quote": GRAIN}], "glossary": []})
    row = client.post(f"/courses/{course_id}/study-sets", headers=english,
                      json={"document_id": documents["Lecture 2 - Dimensional Modelling.pdf"]}).json()
    assert model.requests[0]["messages"][1]["content"].endswith("Output language: English")
    assert row["title"] == "Lecture 2 - Dimensional Modelling.pdf revision notes"
    export = client.get(f"/study-sets/{row['id']}/export?language=en").text
    assert "Declare it first (Lecture 2 - Dimensional Modelling.pdf · 2)" in export and "**Q: Why?**" in export

    # A lecture reviewed under the Chinese plan is not planned again after switching to English.
    preview = f"/courses/{course_id}/plan/preview?today=2027-03-10"
    review = next(e for e in client.post(preview).json()["entries"] if e["title"].startswith("复习："))
    [task] = client.post(f"/courses/{course_id}/plan/confirm", json={"entries": [review]}).json()
    client.patch(f"/tasks/{task['id']}", json={"done": True})
    titles = {e["title"] for e in client.post(preview, headers=english).json()["entries"]}
    assert review["title"].replace("复习：", "Review: ") not in titles
    assert any(title.startswith("Review: ") for title in titles)


def test_generated_evaluation_scores_cases_and_feeds_bad_cases(client, course, model, monkeypatch):
    from app import evaluation
    full = evaluation.load_dataset()
    cases = [full["cases"][4], full["cases"][-1]]  # the grain question and an unanswerable one
    monkeypatch.setattr(evaluation, "load_dataset", lambda: full | {"cases": cases})
    model.replies += [
        answer("Totals cannot be split [1]"), {"claims": [{"claim": "c", "supported": True}], "key_points": [{"covered": True}]},
        {"query": "assignment extension"}, answer("可以找老师 [1]")]
    run = client.post("/admin/evals", json={"course_id": course[0]}).json()
    detail = client.get(f"/admin/evals/{run['id']}").json()
    assert detail["status"] == "completed" and detail["config"]["model"] == "test-model"
    # The judge skipped the second key point, so it counts as missing.
    assert [r["failure"] for r in detail["results"]] == ["incomplete", "should_refuse"]
    assert detail["metrics"]["refusal_accuracy"] == 0 and detail["metrics"]["key_point_coverage"] == 0.5
    result_id = detail["results"][1]["id"]
    for _ in range(2):
        client.post(f"/admin/eval-results/{result_id}/bad-case")
    assert [c["category"] for c in client.get("/admin/bad-cases").json()] == ["should_refuse"]


def test_deleting_a_document_removes_its_file_and_text(client, course, tmp_path):
    course_id, documents = course
    before = len([p for p in tmp_path.iterdir()])
    document_id = next(iter(documents.values()))
    assert client.delete(f"/courses/{course_id}/documents/{document_id}").status_code == 204
    assert len([p for p in tmp_path.iterdir()]) == before - 1
    client.delete(f"/courses/{course_id}")
    assert list(tmp_path.iterdir()) == []


@pytest.mark.parametrize("name,kind,data,status", [
    ("notes.txt", "text/plain", "粒度是什么".encode("gb18030"), 201),
    ("notes.md", "application/octet-stream", b"# Notes\n\nGrain first.", 201),
    ("talk.srt", "application/x-subrip", b"1\n00:00:01,000 --> 00:00:02,000\nHello class\n", 201),
    ("fake.pptx", "application/octet-stream", b"plain text", 400),
    ("empty.txt", "text/plain", b"", 400),
    ("run.exe", "application/octet-stream", b"MZ", 400),
])
def test_upload_types(client, name, kind, data, status):
    course_id = client.post("/courses", json={"name": "C"}).json()["id"]
    response = client.post(f"/courses/{course_id}/documents", files={"file": (name, data, kind)}, data={"kind": "notes"})
    assert response.status_code == status
    if status == 201:
        body = client.get(f"/courses/{course_id}").json()["documents"][0]
        assert (body["kind"], body["processing_state"]) == ("notes", "indexed")
        pages = client.get(f"/courses/{course_id}/documents/{body['id']}/pages").json()["pages"]
        assert "-->" not in pages[0] and pages[0]
