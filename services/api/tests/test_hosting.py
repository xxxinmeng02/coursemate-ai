"""What a hosted copy needs beyond the local setup."""
import os

import pytest

from app import storage
from app.database import get_database_url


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
