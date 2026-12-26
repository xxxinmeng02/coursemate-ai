"""What a hosted copy needs beyond the local setup."""
import os

import pytest

from fastapi.testclient import TestClient

from app import storage
from app.database import get_database_url, get_db, get_session_factory
from app.main import app


@pytest.fixture()
def client(sqlite_factory, tmp_path, monkeypatch, sign_in):
    monkeypatch.setattr(storage, "STORAGE_DIR", tmp_path)

    def session():
        with sqlite_factory() as db:
            yield db

    app.dependency_overrides[get_db] = session
    app.dependency_overrides[get_session_factory] = lambda: sqlite_factory
    yield lambda email: sign_in(TestClient(app), email)
    app.dependency_overrides.clear()


@pytest.mark.parametrize("given", [
    "postgresql://u:p@host/db?sslmode=require",
    "postgres://u:p@host/db?sslmode=require",
    "postgresql+psycopg://u:p@host/db?sslmode=require",
])
def test_database_url_always_uses_the_installed_driver(monkeypatch, given):
    monkeypatch.setenv("DATABASE_URL", given)
    assert get_database_url() == "postgresql+psycopg://u:p@host/db?sslmode=require"


def test_uploads_work_on_storage_without_hard_links(monkeypatch, tmp_path):
    def no_links(*args):
        raise OSError("Operation not supported")

    monkeypatch.setattr(storage, "STORAGE_DIR", tmp_path)
    monkeypatch.setattr(os, "link", no_links)

    def staged():
        path = tmp_path / ".upload-1.tmp"
        path.write_bytes(b"%PDF-1")
        return storage.StagedUpload(path, "abc")

    final, owned = storage.promote_staged_upload(staged())
    assert owned and final.read_bytes() == b"%PDF-1"
    assert storage.promote_staged_upload(staged()) == (final, False)
    assert [item.name for item in tmp_path.iterdir()] == ["abc.pdf"]


def test_a_full_account_cannot_upload_more(client, monkeypatch):
    monkeypatch.setenv("MAX_DOCUMENTS_PER_USER", "1")
    client("owner@example.com")  # The first account is the site owner.
    student = client("student@example.com")

    def upload(name):
        course = student.post("/courses", json={"name": name}).json()["id"]
        return student.post(f"/courses/{course}/documents", files={"file": (f"{name}.txt", name.encode(), "text/plain")})

    assert upload("first").status_code == 201
    refused = upload("second")  # Counted over all courses of the account.
    assert refused.status_code == 409 and "最多保存 1 份" in refused.json()["detail"]
    assert client("other@example.com").post("/courses", json={"name": "x"}).status_code == 201


def test_a_document_with_too_much_text_is_not_stored(client, monkeypatch):
    monkeypatch.setenv("MAX_CHUNKS_PER_DOCUMENT", "2")
    student = client("student@example.com")
    course = student.post("/courses", json={"name": "c"}).json()["id"]
    student.post(f"/courses/{course}/documents", files={"file": ("long.txt", b"many words here " * 2000, "text/plain")})
    document = student.get(f"/courses/{course}").json()["documents"][0]
    assert document["processing_state"] == "failed"
