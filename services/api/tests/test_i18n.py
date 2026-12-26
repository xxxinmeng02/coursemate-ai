"""Every message a student can see exists in Chinese and English."""
import ast
import json
from pathlib import Path
import re
import string

from fastapi.testclient import TestClient
import pytest

from app import i18n
from app.database import get_db
from app.evaluation import DEMO_DIR, load_dataset
from app.main import app

APP = Path(i18n.__file__).parent
CHINESE = re.compile(r"[\u4e00-\u9fff]")


@pytest.fixture()
def client(sqlite_factory, sign_in):
    def session():
        with sqlite_factory() as db:
            yield db

    app.dependency_overrides[get_db] = session
    yield sign_in(TestClient(app))
    app.dependency_overrides.clear()


def chinese_text() -> set[str]:
    found = set()
    for path in APP.rglob("*.py"):
        if path.name == "i18n.py":
            continue
        tree = ast.parse(path.read_text(encoding="utf-8"))
        glued = {id(part) for node in ast.walk(tree) if isinstance(node, ast.JoinedStr) for part in node.values}
        for node in ast.walk(tree):
            # Single characters are only used to recognise Chinese input.
            if isinstance(node, ast.Constant) and isinstance(node.value, str) and len(node.value) > 1 and CHINESE.search(node.value):
                assert id(node) not in glued, f"{path.name}:{node.lineno} use t() with named values instead of an f-string"
                found.add(node.value)
    return found


def fields(text: str) -> set[str]:
    return {name for _, name, _, _ in string.Formatter().parse(text) if name}


def test_every_chinese_message_has_an_english_one_with_the_same_values():
    # Punctuation marks are used as keys too, but contain no Chinese characters to find.
    keys = {key for key in i18n.EN if CHINESE.search(key)}
    dataset = load_dataset()
    demo = json.loads((DEMO_DIR / "course.json").read_text(encoding="utf-8"))["name"]
    assert chinese_text() | {dataset["name"], dataset["note"], demo} == keys
    assert [key for key, english in i18n.EN.items() if fields(key) != fields(english)] == []


@pytest.mark.parametrize("header,language", [
    (None, "zh"), ("*", "zh"), ("zh-CN,zh;q=0.9", "zh"), ("en", "en"), ("en-GB,en;q=0.8", "en"), ("fr", "en")])
def test_language_comes_from_the_request(client, header, language):
    response = client.get("/courses/999", headers={"Accept-Language": header} if header else {})
    text = "课程不存在或已删除"
    assert response.json()["detail"] == (i18n.EN[text] if language == "en" else text)
    # One student's language never reaches the next request.
    assert client.get("/courses/999", headers={"Accept-Language": "zh"}).json()["detail"] == text


def test_a_refusal_before_the_endpoint_is_translated_too(client):
    client.cookies.clear()
    english = {"Accept-Language": "en"}
    assert client.get("/courses", headers=english).json()["detail"] == "Sign in first"
    blocked = client.post("/auth/login", headers={**english, "Origin": "https://evil.example"}, json={})
    assert blocked.json()["detail"] == "This website may not use the CourseMate API"
