from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from app.accounts import current_user
from app.database import get_db
from app.document_processing import processing_states, remove_unused_contents
from app.models.course import Course
from app.models.document import Document
from app.models.user import User
from app.embeddings import EmbeddingError
from app.retrieval import CourseNotFoundError, search_course
from app.schemas.retrieval import (
    RetrievalConfigurationError, SearchRequest, SearchResponse, get_default_top_k,
)
from app.schemas.course import (
    CourseCreate,
    CourseDetail,
    CourseSettings,
    CourseSummary,
    DocumentSummary,
)

router = APIRouter(prefix="/courses", tags=["courses"])

MAX_NAME_ATTEMPTS = 5


def _next_available_name(db: Session, user: User, base_name: str) -> str:
    """Return the user's first unused name following the ``Base (1)`` convention.

    Existing names that equal ``base_name`` or start with ``base_name + " ("``
    are considered taken. The lowest free numeric suffix is chosen so deleted
    duplicates leave reusable gaps, similar to how macOS names copies.
    """
    prefix = f"{base_name} ("
    existing = set(
        db.execute(
            select(Course.name).where(
                Course.user_id == user.id,
                (Course.name == base_name) | Course.name.startswith(prefix),
            )
        )
        .scalars()
        .all()
    )

    if base_name not in existing:
        return base_name

    index = 1
    while f"{base_name} ({index})" in existing:
        index += 1
    return f"{base_name} ({index})"


@router.post("", response_model=CourseSummary, status_code=status.HTTP_201_CREATED)
def create_course(
    payload: CourseCreate, user: User = Depends(current_user), db: Session = Depends(get_db),
) -> Course:
    """Create a course, generating a unique name on exact duplicates."""
    base_name = payload.name

    for _ in range(MAX_NAME_ATTEMPTS):
        name = _next_available_name(db, user, base_name)
        course = Course(user_id=user.id, name=name)
        db.add(course)

        try:
            db.commit()
        except IntegrityError:
            # Another request inserted the same name between our check and
            # commit. Roll back and retry with the next available name.
            db.rollback()
            continue

        db.refresh(course)
        return course

    raise HTTPException(
        status_code=status.HTTP_409_CONFLICT,
        detail="Could not generate a unique course name",
    )


@router.get("", response_model=list[CourseSummary])
def list_courses(user: User = Depends(current_user), db: Session = Depends(get_db)) -> list[Course]:
    """Return the user's courses without loading documents or chunks."""
    return list(db.execute(select(Course).where(Course.user_id == user.id).order_by(Course.id)).scalars().all())


@router.get("/{course_id}", response_model=CourseDetail)
def get_course(course_id: int, db: Session = Depends(get_db)) -> CourseDetail:
    """Return a course together with its documents and their content status."""
    course = db.execute(
        select(Course)
        .options(selectinload(Course.documents).selectinload(Document.content))
        .where(Course.id == course_id)
    ).scalar_one_or_none()

    if course is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Course not found",
        )

    documents = sorted(course.documents, key=lambda doc: doc.id)
    states = processing_states(db, [doc.content for doc in documents])
    return CourseDetail(
        id=course.id,
        name=course.name,
        created_at=course.created_at,
        exam_date=course.exam_date,
        daily_minutes=course.daily_minutes,
        documents=[
            DocumentSummary(
                id=doc.id,
                name=doc.name,
                created_at=doc.created_at,
                status=doc.content.status,
                kind=doc.kind,
                processing_state=states[doc.content_id],
            )
            for doc in documents
        ],
    )


@router.patch("/{course_id}", response_model=CourseSummary)
def update_course(course_id: int, payload: CourseSettings, db: Session = Depends(get_db)) -> Course:
    """Save the exam date and daily study time used for planning."""
    course = db.get(Course, course_id)
    if course is None:
        raise HTTPException(status_code=404, detail="Course not found")
    course.exam_date, course.daily_minutes = payload.exam_date, payload.daily_minutes
    db.commit()
    return course


@router.delete("/{course_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_course(course_id: int, db: Session = Depends(get_db)) -> Response:
    """Delete a course. Its documents are removed via the existing cascade."""
    course = db.get(Course, course_id)

    if course is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Course not found",
        )

    content_ids = [document.content_id for document in course.documents]
    db.delete(course)
    db.commit()
    remove_unused_contents(db, content_ids)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/{course_id}/search", response_model=SearchResponse)
def search_course_chunks(
    course_id: int, payload: SearchRequest, db: Session = Depends(get_db),
) -> SearchResponse:
    try:
        top_k = payload.top_k if "top_k" in payload.model_fields_set else get_default_top_k()
        results = search_course(db, course_id, payload.query, top_k)
    except CourseNotFoundError:
        raise HTTPException(status_code=404, detail="Course not found") from None
    except (EmbeddingError, RetrievalConfigurationError):
        raise HTTPException(status_code=503, detail="Retrieval service unavailable") from None
    return SearchResponse(results=results)
