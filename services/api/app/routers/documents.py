from fastapi import (
    APIRouter, BackgroundTasks, Depends, File, Form, HTTPException, Response, UploadFile, status,
)
from sqlalchemy import func, select
from sqlalchemy.orm import Session, sessionmaker

from app import document_processing, storage
from app.accounts import current_user
from app.database import get_db, get_session_factory
from app.models.content import Content
from app.models.course import Course
from app.models.document import Document
from app.models.user import User
from app.parsing import content_pages
from app.schemas.course import DocumentKind, DocumentSummary, DocumentUpdate

router = APIRouter(
    prefix="/courses/{course_id}/documents",
    tags=["documents"],
)


@router.post("", response_model=DocumentSummary, status_code=status.HTTP_201_CREATED)
async def upload_document(
    course_id: int,
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    kind: DocumentKind = Form("lecture"),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
    session_factory: sessionmaker[Session] = Depends(get_session_factory),
) -> DocumentSummary:
    """Upload one file, attach its deduplicated content, and queue processing.

    New content is parsed and embedded after the response is sent. Reused
    content that is already searchable or failed is not processed again.
    """
    if db.get(Course, course_id) is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Course not found",
        )
    most = storage.limit("MAX_DOCUMENTS_PER_USER")
    if most is not None and not user.is_admin:
        owned = db.scalar(
            select(func.count(Document.id)).join(Course).where(Course.user_id == user.id))
        if owned >= most:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"每个账号最多保存 {most} 份资料，请先删除不需要的资料",
            )

    staged_upload: storage.StagedUpload | None = None
    final_path = None
    owns_final_file = False
    committed = False

    try:
        try:
            staged_upload = await storage.stage_pdf_upload(file)
        except storage.DocumentTooLargeError as exc:
            raise HTTPException(
                status_code=status.HTTP_413_CONTENT_TOO_LARGE,
                detail=str(exc),
            ) from exc
        except storage.InvalidPdfError as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=str(exc),
            ) from exc

        content = db.scalar(
            select(Content).where(
                Content.content_hash == staged_upload.content_hash,
            )
        )

        if content is not None:
            duplicate_document = db.scalar(
                select(Document).where(
                    Document.course_id == course_id,
                    Document.content_id == content.id,
                )
            )
            if duplicate_document is not None:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="This document is already attached to the course",
                )

            document = Document(
                course_id=course_id,
                content_id=content.id,
                name=file.filename or "document.pdf",
                kind=kind,
            )
            db.add(document)
        else:
            final_path, owns_final_file = storage.promote_staged_upload(
                staged_upload
            )
            content = Content(
                content_hash=staged_upload.content_hash,
                storage_key=storage.storage_key_for_hash(
                    staged_upload.content_hash, staged_upload.extension),
                file_type=staged_upload.file_type,
                status="uploaded",
            )
            document = Document(
                course_id=course_id,
                content=content,
                name=file.filename or "document.pdf",
                kind=kind,
            )
            db.add(document)

        db.commit()
        committed = True
        db.refresh(document)
    except HTTPException:
        db.rollback()
        raise
    except Exception as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Could not save document",
        ) from exc
    finally:
        storage.discard_staged_upload(staged_upload)
        storage.cleanup_owned_file(final_path, owns_final_file and not committed)

    # The document is saved; processing problems are reported via its state.
    state = document_processing.processing_states(db, [content])[content.id]
    if state == "not_indexed" and document_processing.claim(content.id):
        background_tasks.add_task(
            document_processing.run_pipeline, session_factory, content.id,
        )
        state = "processing"
    return _summary(document, content, state)


@router.post(
    "/{document_id}/process",
    response_model=DocumentSummary,
    status_code=status.HTTP_202_ACCEPTED,
)
def retry_document_processing(
    course_id: int,
    document_id: int,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    session_factory: sessionmaker[Session] = Depends(get_session_factory),
) -> DocumentSummary:
    """Queue parsing/embedding again for a failed or unsearchable document."""
    document = db.get(Document, document_id)
    if document is None or document.course_id != course_id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Document not found",
        )

    content = document.content
    state = document_processing.processing_states(db, [content])[content.id]
    if state not in document_processing.RETRYABLE_STATES:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Document is {state.replace('_', ' ')}",
        )
    if content.status == "pending_cleanup":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Document content is being removed",
        )

    if document_processing.claim(content.id):
        background_tasks.add_task(
            document_processing.run_pipeline, session_factory, content.id,
        )
    return _summary(document, content, "processing")


def _course_document(db: Session, course_id: int, document_id: int) -> Document:
    document = db.get(Document, document_id)
    if document is None or document.course_id != course_id:
        raise HTTPException(status_code=404, detail="Document not found")
    return document


@router.patch("/{document_id}", response_model=DocumentSummary)
def update_document(
    course_id: int, document_id: int, payload: DocumentUpdate, db: Session = Depends(get_db),
) -> DocumentSummary:
    document = _course_document(db, course_id, document_id)
    document.kind = payload.kind
    db.commit()
    state = document_processing.processing_states(db, [document.content])[document.content_id]
    return _summary(document, document.content, state)


@router.delete("/{document_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_document(course_id: int, document_id: int, db: Session = Depends(get_db)) -> Response:
    """Remove a document, and its text and file when no other course uses them."""
    document = _course_document(db, course_id, document_id)
    content_id = document.content_id
    db.delete(document)
    db.commit()
    document_processing.remove_unused_contents(db, [content_id])
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/{document_id}/pages")
def preview_document(course_id: int, document_id: int, db: Session = Depends(get_db)) -> dict:
    """Return the text the system extracted, so students can check it themselves."""
    document = _course_document(db, course_id, document_id)
    try:
        pages = content_pages(document.content)
    except Exception:
        raise HTTPException(status_code=409, detail="无法读取这份资料的文字") from None
    return {"id": document.id, "name": document.name, "pages": pages}


def _summary(
    document: Document,
    content: Content,
    state: document_processing.ProcessingState,
) -> DocumentSummary:
    return DocumentSummary(
        id=document.id,
        name=document.name,
        created_at=document.created_at,
        status=content.status,
        kind=document.kind,
        processing_state=state,
    )
