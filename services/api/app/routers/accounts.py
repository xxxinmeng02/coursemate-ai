"""Register, sign in and sign out."""
import re

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy import func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app import accounts
from app.database import get_db
from app.i18n import t
from app.models.course import Course
from app.models.user import User

router = APIRouter(prefix="/auth", tags=["accounts"])

failed_logins = accounts.Limiter(10, 15 * 60)     # per email and address
failed_addresses = accounts.Limiter(100, 15 * 60)  # per address, across emails
registrations = accounts.Limiter(30, 60 * 60)      # per address


class Credentials(BaseModel):
    email: str = Field(max_length=254)
    password: str = Field(max_length=accounts.MAX_PASSWORD)


def _address(request: Request) -> str:
    return request.client.host if request.client else ""


def _user(user: User) -> dict:
    return {"id": user.id, "email": user.email, "is_admin": user.is_admin}


def _is_first(db: Session) -> bool:
    return db.scalar(select(User.id).limit(1)) is None


@router.get("/session")
def session(user: User | None = Depends(accounts.signed_in_user), db: Session = Depends(get_db)) -> dict:
    """Who is signed in. Before the first account exists, also what it will take over."""
    waiting = None
    if user is None and _is_first(db):
        waiting = db.scalar(select(func.count()).select_from(Course).where(Course.user_id.is_(None)))
    return {"user": _user(user) if user else None, "courses_for_first_account": waiting}


@router.post("/register", status_code=201)
def register(payload: Credentials, request: Request, response: Response, db: Session = Depends(get_db)) -> dict:
    registrations.check(_address(request))
    email = payload.email.strip().lower()
    if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email):
        raise HTTPException(status_code=422, detail=t("邮箱格式不正确"))
    if len(payload.password) < accounts.MIN_PASSWORD:
        raise HTTPException(status_code=422, detail=t("密码至少要 {n} 个字符", n=accounts.MIN_PASSWORD))
    registrations.add(_address(request))
    password_hash = accounts.hash_password(payload.password)
    for first in ([True, False] if _is_first(db) else [False]):
        user = User(email=email, password_hash=password_hash, is_admin=first)
        db.add(user)
        try:
            db.flush()
        except IntegrityError:
            db.rollback()  # The email is taken, or someone else has just become the first account.
            continue
        if first:  # Courses made before accounts existed belong to the person who ran the site.
            db.execute(update(Course).where(Course.user_id.is_(None)).values(user_id=user.id))
        accounts.start_session(db, response, user)
        return _user(user)
    raise HTTPException(status_code=409, detail=t("这个邮箱已经注册过，请直接登录"))


@router.post("/login")
def login(payload: Credentials, request: Request, response: Response, db: Session = Depends(get_db)) -> dict:
    email, address = payload.email.strip().lower(), _address(request)
    failed_logins.check(f"{address} {email}")
    failed_addresses.check(address)
    user = db.scalar(select(User).where(User.email == email))
    if not accounts.check_password(payload.password, user.password_hash if user else accounts.UNKNOWN_USER_HASH):
        failed_logins.add(f"{address} {email}")
        failed_addresses.add(address)
        raise HTTPException(status_code=401, detail=t("邮箱或密码不正确"))
    accounts.start_session(db, response, user)
    return _user(user)


@router.post("/logout", status_code=204)
def logout(request: Request, db: Session = Depends(get_db)) -> Response:
    response = Response(status_code=204)
    accounts.end_session(db, request, response)
    return response
