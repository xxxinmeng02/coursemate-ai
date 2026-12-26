"""The bundled sample course: original material written for this project."""
import hashlib
import json

from fastapi import BackgroundTasks
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from app import document_processing, storage
from app.evaluation import DEMO_DIR
from app.i18n import every_language, t
from app.models.content import Content
from app.models.course import Course
from app.models.document import Document
from app.models.user import User


def create_demo_course(
    db: Session, user: User, session_factory: sessionmaker[Session], background_tasks: BackgroundTasks,
) -> int:
    """Create the course once per account; calling again returns the existing one."""
    manifest = json.loads((DEMO_DIR / "course.json").read_text(encoding="utf-8"))
    course = db.scalar(select(Course).where(Course.user_id == user.id, Course.name.in_(every_language(manifest["name"]))))
    if course is not None:
        return course.id
    course = Course(user_id=user.id, name=t(manifest["name"]))
    db.add(course)
    storage.STORAGE_DIR.mkdir(parents=True, exist_ok=True)
    contents = []
    for item in manifest["documents"]:
        data = (DEMO_DIR / "materials" / item["name"]).read_bytes()
        digest, extension = hashlib.sha256(data).hexdigest(), item["name"].rsplit(".", 1)[-1]
        storage.storage_path_for_hash(digest, extension).write_bytes(data)
        content = db.scalar(select(Content).where(Content.content_hash == digest))
        if content is None:
            content = Content(content_hash=digest, status="uploaded",
                              storage_key=storage.storage_key_for_hash(digest, extension),
                              file_type=storage.FILE_TYPES[extension])
        contents.append(content)
        db.add(Document(course=course, content=content, name=item["name"], kind=item["kind"]))
        db.flush()
    db.commit()
    for content in contents:
        if document_processing.claim(content.id):
            background_tasks.add_task(document_processing.run_pipeline, session_factory, content.id)
    return course.id
