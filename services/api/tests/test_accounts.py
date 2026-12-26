"""Accounts, and the promise that nobody reaches another person's data."""
from datetime import date, datetime, timedelta, timezone
import re

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select, update

from app import accounts, storage
from app.database import get_db, get_session_factory
from app.main import app
from app.models import (
    Assignment, BadCase, Content, Conversation, Course, Document, LoginSession, Message, QuizQuestion, StudySet,
    Task, User,
)
from conftest import PASSWORD

PUBLIC = {"/", "/health", "/auth/session", "/auth/register", "/auth/login", "/auth/logout"}
ROUTES = sorted((method, route.path) for route in app.routes if hasattr(route, "dependant") for method in route.methods)


@pytest.fixture()
def browser(sqlite_factory, tmp_path, monkeypatch, sign_in):
    """Each call is a new browser with its own cookies."""
    monkeypatch.setattr(storage, "STORAGE_DIR", tmp_path)

    def session():
        with sqlite_factory() as db:
            yield db

    app.dependency_overrides[get_db] = session
    app.dependency_overrides[get_session_factory] = lambda: sqlite_factory
    yield lambda email=None: sign_in(TestClient(app), email) if email else TestClient(app)
    app.dependency_overrides.clear()


def log_in(client, email="first@example.com", password=PASSWORD):
    return client.post("/auth/login", json={"email": email, "password": password})


def fill_course(factory, email):
    """One row of everything a student can own. Returns the ids by address parameter."""
    with factory() as db:
        user = db.scalar(select(User).where(User.email == email))
        course = Course(user_id=user.id, name="Private course")
        content = Content(content_hash="p" * 64, storage_key="storage/p.txt", file_type="text/plain", status="ready")
        db.add_all([course, content])
        db.flush()
        rows = {
            "document_id": Document(course_id=course.id, content_id=content.id, name="private.txt"),
            "conversation_id": Conversation(course_id=course.id, title="Private question"),
            "assignment_id": Assignment(course_id=course.id, title="Private essay", due_date=date(2030, 1, 1), data={}),
            "set_id": StudySet(course_id=course.id, title="Private notes", data={}),
            "question_id": QuizQuestion(course_id=course.id, type="boolean", topic="t", difficulty="easy", question="q",
                                        options=[], answer="True", explanation="", citation={}),
            "task_id": Task(course_id=course.id, title="Private task", kind="custom", scheduled_date=date(2029, 1, 1)),
        }
        db.add_all(rows.values())
        db.flush()
        rows["message_id"] = Message(conversation_id=rows["conversation_id"].id, role="assistant",
                                     content="Private answer", status="answered")
        db.add(rows["message_id"])
        db.commit()
        return {"course_id": course.id, **{name: row.id for name, row in rows.items()}}


@pytest.mark.parametrize("method,path", [r for r in ROUTES if r[1] not in PUBLIC])
def test_every_endpoint_needs_an_account(browser, method, path):
    response = browser().request(method, re.sub(r"\{\w+\}", "1", path), json={})
    assert response.status_code == 401, response.text


@pytest.mark.parametrize("method,path", [r for r in ROUTES if "{" in r[1] and not r[1].startswith("/admin")])
def test_every_address_with_an_id_hides_other_peoples_data(browser, sqlite_factory, method, path):
    browser("owner@example.com")
    ids = fill_course(sqlite_factory, "owner@example.com")
    stranger = browser("stranger@example.com")
    address = path.format(**ids)
    assert stranger.request(method, address, json={}).status_code == 404
    # Python and Pydantic read these as the same number; the check must too, or refuse them.
    last = re.findall(r"\d+", address)[-1]
    for spelling in ("%2B" + last, last + ".0", "%20" + last, "0" + last):
        disguised = spelling.join(address.rsplit(last, 1))
        assert stranger.request(method, disguised, json={}).status_code in {404, 422}, disguised
    with sqlite_factory() as db:
        assert all(db.get(model, ids[name]) for name, model in accounts.OWNED.items())


def test_ids_inside_a_request_are_checked_too(browser, sqlite_factory):
    browser("owner@example.com")
    ids = fill_course(sqlite_factory, "owner@example.com")
    stranger = browser("stranger@example.com")
    own = stranger.post("/courses", json={"name": "Mine"}).json()["id"]
    document = {"document_id": ids["document_id"]}
    for path, body in [("ask", {"question": "?", "conversation_id": ids["conversation_id"]}),
                       ("assignments", document), ("study-sets", document), ("quiz", document)]:
        assert stranger.post(f"/courses/{own}/{path}", json=body).status_code == 404, path
    entry = {"title": "Changed", "kind": "custom", "minutes": 5, "scheduled_date": "2030-01-01", "task_id": ids["task_id"]}
    stranger.post(f"/courses/{own}/plan/confirm", json={"entries": [entry]})
    with sqlite_factory() as db:
        assert db.get(Task, ids["task_id"]).title == "Private task"


def test_lists_only_show_the_users_own_data(browser, sqlite_factory):
    owner = browser("owner@example.com")
    fill_course(sqlite_factory, "owner@example.com")
    stranger = browser("stranger@example.com")
    assert stranger.get("/courses").json() == []
    assert not any(stranger.get("/dashboard?today=2029-01-01").json().values())
    dashboard = owner.get("/dashboard?today=2029-01-01").json()
    assert [t["title"] for t in dashboard["today"]] == ["Private task"]
    assert dashboard["deadlines"] and dashboard["recent"] and dashboard["courses"][0]["documents"] == 1


def test_names_and_sample_courses_are_separate_for_each_account(browser):
    first, second = browser("a@example.com"), browser("b@example.com")
    assert first.post("/courses", json={"name": "BI"}).json()["name"] == "BI"
    assert second.post("/courses", json={"name": "BI"}).json()["name"] == "BI"
    samples = [client.post("/demo-course").json()["id"] for client in (first, second)]
    assert samples[0] != samples[1]
    assert first.get(f"/courses/{samples[1]}").status_code == 404
    # The sample files are stored once; deleting one course must not break the other.
    first.delete(f"/courses/{samples[0]}")
    documents = second.get(f"/courses/{samples[1]}").json()["documents"]
    assert second.get(f"/courses/{samples[1]}/documents/{documents[0]['id']}/pages").status_code == 200


def test_the_first_account_takes_over_existing_courses(browser, sqlite_factory):
    with sqlite_factory() as db:
        db.add_all([Course(name="Old A"), Course(name="Old B")])
        db.commit()
    assert browser().get("/auth/session").json() == {"user": None, "courses_for_first_account": 2}
    first, second = browser("first@example.com"), browser("second@example.com")
    assert [c["name"] for c in first.get("/courses").json()] == ["Old A", "Old B"]
    assert second.get("/courses").json() == []
    assert first.get("/auth/session").json()["user"]["is_admin"] is True
    assert second.get("/auth/session").json()["user"]["is_admin"] is False
    assert browser().get("/auth/session").json() == {"user": None, "courses_for_first_account": None}


def test_only_the_owner_opens_the_console_and_it_shows_no_other_persons_words(browser, sqlite_factory):
    owner, student = browser("owner@example.com"), browser("student@example.com")
    for path in ("/admin/overview", "/admin/bad-cases", "/admin/evals", "/admin/dataset", "/admin/prompts"):
        assert student.get(path).status_code == 403
        assert owner.get(path).status_code == 200
    ids = fill_course(sqlite_factory, "student@example.com")
    assert student.post(f"/messages/{ids['message_id']}/feedback", json={"value": -1}).json()["feedback"] == -1
    assert owner.get("/admin/bad-cases").json() == []
    sample = student.post("/demo-course").json()["id"]
    assert owner.get("/admin/dataset").json()["courses"] == []
    assert owner.post("/admin/evals", json={"course_id": sample}).status_code == 404
    with sqlite_factory() as db:
        assert db.scalar(select(BadCase)) is None


def test_sign_in_and_out(browser, sqlite_factory):
    first = browser("First@Example.com ")
    other = browser()
    assert log_in(other, " FIRST@example.com").status_code == 200
    copied = dict(other.cookies)
    assert other.get("/courses").status_code == 200
    assert other.post("/auth/logout").status_code == 204
    assert other.get("/courses").status_code == 401
    assert browser().get("/courses", headers={"Cookie": f"{accounts.COOKIE}={copied[accounts.COOKIE]}"}).status_code == 401
    assert first.get("/courses").status_code == 200  # The other browser stays signed in.
    with sqlite_factory() as db:
        user, session = db.scalar(select(User)), db.scalar(select(LoginSession))
        assert PASSWORD not in user.password_hash and session.token_hash != first.cookies[accounts.COOKIE]
        db.execute(update(LoginSession).values(expires_at=datetime.now(timezone.utc) - timedelta(seconds=1)))
        db.commit()
    assert first.get("/courses").status_code == 401


def test_the_cookie_is_hidden_from_scripts_and_secure_when_asked(browser, monkeypatch):
    browser("first@example.com")
    header = log_in(browser()).headers["set-cookie"]
    assert "HttpOnly" in header and "SameSite=lax" in header and "Secure" not in header
    monkeypatch.setenv("COOKIE_SECURE", "1")
    assert "Secure" in log_in(browser()).headers["set-cookie"]


@pytest.mark.parametrize("email,password,status", [
    ("not-an-email", PASSWORD, 422), ("a@example.com", "short", 422), ("a@example.com", "x" * 129, 422),
    ("FIRST@example.com", PASSWORD, 409),
])
def test_registration_refuses_bad_input(browser, email, password, status):
    browser("first@example.com")
    client = browser()
    assert client.post("/auth/register", json={"email": email, "password": password}).status_code == status
    assert client.get("/courses").status_code == 401


def test_wrong_passwords_look_the_same_and_are_limited(browser):
    browser("first@example.com")
    client = browser()
    wrong, unknown = log_in(client, password="wrong password"), log_in(client, "nobody@example.com")
    assert wrong.status_code == unknown.status_code == 401 and wrong.json() == unknown.json()
    for _ in range(9):
        log_in(client, password="wrong password")
    assert log_in(client).status_code == 429
    assert log_in(client, "nobody@example.com").status_code == 401  # Other accounts are not locked.


def test_other_websites_cannot_use_the_session(browser):
    client = browser("first@example.com")
    for origin, status in [("https://evil.example", 403), ("null", 403), ("http://localhost:3000", 201), ("http://testserver", 201)]:
        assert client.post("/courses", json={"name": "x"}, headers={"Origin": origin}).status_code == status


def test_a_forgotten_password_can_be_reset_on_the_server(browser, sqlite_factory, monkeypatch):
    client = browser("first@example.com")
    monkeypatch.setattr(accounts, "get_session_factory", lambda: sqlite_factory)
    monkeypatch.setattr(accounts, "getpass", lambda prompt: "a new password")
    monkeypatch.setattr(accounts.sys, "argv", ["accounts", "First@example.com"])
    assert accounts.main() == 0
    assert client.get("/courses").status_code == 401
    assert log_in(client).status_code == 401
    assert log_in(client, password="a new password").status_code == 200
