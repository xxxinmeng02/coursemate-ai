"""Accounts: passwords, sign-in sessions, and who may open which data.

Set a new password for someone who forgot theirs:
    python -m app.accounts student@example.com
"""
import base64
from datetime import datetime, timedelta, timezone
from getpass import getpass
import hashlib
import hmac
import os
import secrets
import sys
import threading
import time
from urllib.parse import urlsplit

from fastapi import Depends, HTTPException, Request, Response
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.database import get_db, get_session_factory
from app.i18n import t
from app.models.course import Course
from app.models.document import Document
from app.models.learning import Assignment, Conversation, Message, QuizQuestion, StudySet, Task
from app.models.user import LoginSession, User

COOKIE = "coursemate_session"
SESSION_LENGTH = timedelta(days=30)
MIN_PASSWORD, MAX_PASSWORD = 8, 128
SCRYPT = {"n": 2**14, "r": 8, "p": 5}


# --- Passwords ------------------------------------------------------------

def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.scrypt(password.encode(), salt=salt, **SCRYPT)
    return "$".join(["scrypt", *(str(SCRYPT[k]) for k in "nrp"),
                     *(base64.b64encode(part).decode() for part in (salt, digest))])


def check_password(password: str, stored: str) -> bool:
    _, n, r, p, salt, digest = stored.split("$")
    actual = hashlib.scrypt(password.encode(), salt=base64.b64decode(salt), n=int(n), r=int(r), p=int(p))
    return hmac.compare_digest(actual, base64.b64decode(digest))


# Checked when the email is unknown, so the response time does not tell which emails exist.
UNKNOWN_USER_HASH = hash_password(secrets.token_urlsafe())


# --- Sessions -------------------------------------------------------------

def _token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def start_session(db: Session, response: Response, user: User) -> None:
    """Sign the user in on this browser. Commits."""
    now, token = datetime.now(timezone.utc), secrets.token_urlsafe(32)
    db.execute(delete(LoginSession).where(LoginSession.expires_at < now))
    db.add(LoginSession(token_hash=_token_hash(token), user_id=user.id, expires_at=now + SESSION_LENGTH))
    db.commit()
    response.set_cookie(COOKIE, token, max_age=int(SESSION_LENGTH.total_seconds()), httponly=True,
                        samesite="lax", secure=os.getenv("COOKIE_SECURE", "").strip() == "1")


def end_session(db: Session, request: Request, response: Response) -> None:
    if token := request.cookies.get(COOKIE):
        db.execute(delete(LoginSession).where(LoginSession.token_hash == _token_hash(token)))
        db.commit()
    response.delete_cookie(COOKIE)


def signed_in_user(request: Request, db: Session = Depends(get_db)) -> User | None:
    token = request.cookies.get(COOKIE)
    if not token:
        return None
    return db.scalar(select(User).join(LoginSession, LoginSession.user_id == User.id).where(
        LoginSession.token_hash == _token_hash(token),
        LoginSession.expires_at > datetime.now(timezone.utc)))


# --- Access ---------------------------------------------------------------

def allowed_origins() -> list[str]:
    extra = os.getenv("EXTRA_CORS_ORIGINS", "").split(",")
    return ["http://localhost:3000", "http://127.0.0.1:3000", *filter(None, (o.strip() for o in extra))]


async def block_other_sites(request: Request) -> None:
    """Browsers name the page that sends a change; other websites may not use a visitor's session."""
    origin = request.headers.get("origin")
    if request.method in {"GET", "HEAD", "OPTIONS"} or origin is None or origin in allowed_origins():
        return
    if urlsplit(origin).netloc != request.headers.get("host"):
        raise HTTPException(status_code=403, detail=t("这个网站不能使用 CourseMate 的接口"))


def current_user(user: User | None = Depends(signed_in_user)) -> User:
    if user is None:
        raise HTTPException(status_code=401, detail=t("请先登录"))
    return user


def require_admin(user: User = Depends(current_user)) -> User:
    if not user.is_admin:
        raise HTTPException(status_code=403, detail=t("只有网站的管理者可以打开评测后台"))
    return user


# Every id that can appear in a student-facing address, and the row it names.
OWNED = {
    "course_id": Course, "document_id": Document, "conversation_id": Conversation, "message_id": Message,
    "assignment_id": Assignment, "set_id": StudySet, "question_id": QuizQuestion, "task_id": Task,
}


def own_data_only(
    request: Request, user: User = Depends(current_user), db: Session = Depends(get_db),
) -> None:
    """Answer 404 for anything in the address that belongs to another account.

    Runs before every student-facing endpoint. An address with an id that is not
    in ``OWNED`` fails, so a new endpoint cannot skip the check by accident.
    """
    for name, value in request.path_params.items():
        model = OWNED[name]
        if not value.isdecimal():  # Endpoints also read "+7" or "7.0" as 7, which must not skip the check.
            raise HTTPException(status_code=422, detail=t("地址中的编号不正确"))
        query = select(model.id).where(model.id == int(value), Course.user_id == user.id)
        if model is Message:
            query = query.join(Conversation).join(Course, Course.id == Conversation.course_id)
        elif model is not Course:
            query = query.join(Course, Course.id == model.course_id)
        if db.scalar(query) is None:
            detail = {"course_id": t("课程不存在或已删除"), "document_id": t("资料不存在或已删除")}
            raise HTTPException(status_code=404, detail=detail.get(name, t("内容不存在或已删除")))


# --- Slowing down guessing ------------------------------------------------

class Limiter:
    """Counts events per key in this process; enough for the single API process we run."""

    def __init__(self, most: int, seconds: int) -> None:
        self.most, self.seconds = most, seconds
        self._events: dict[str, list[float]] = {}
        self._lock = threading.Lock()

    def check(self, key: str) -> None:
        with self._lock:
            recent = self._recent(key)
        if len(recent) >= self.most:
            raise HTTPException(status_code=429, detail=t("尝试次数太多，请过一会儿再试"))

    def add(self, key: str) -> None:
        with self._lock:
            if len(self._events) > 10_000:
                self._events = {k: recent for k in list(self._events) if (recent := self._recent(k))}
            self._events[key] = [*self._recent(key), time.monotonic()]

    def _recent(self, key: str) -> list[float]:
        return [at for at in self._events.get(key, []) if at > time.monotonic() - self.seconds]

    def clear(self) -> None:
        with self._lock:
            self._events.clear()


def main() -> int:
    if len(sys.argv) != 2:
        print(__doc__)
        return 2
    with get_session_factory()() as db:
        user = db.scalar(select(User).where(User.email == sys.argv[1].strip().lower()))
        if user is None:
            print("No account uses this email.")
            return 1
        password = getpass("New password: ")
        if not MIN_PASSWORD <= len(password) <= MAX_PASSWORD:
            print(f"Use {MIN_PASSWORD} to {MAX_PASSWORD} characters.")
            return 1
        user.password_hash = hash_password(password)
        db.execute(delete(LoginSession).where(LoginSession.user_id == user.id))
        db.commit()
    print("Password changed. Every browser has to sign in again.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
