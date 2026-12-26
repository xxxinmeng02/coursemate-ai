from datetime import date, datetime
from typing import TYPE_CHECKING, Optional

from sqlalchemy import Date, DateTime, ForeignKey, Integer, String, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base

if TYPE_CHECKING:
    from app.models.document import Document


class Course(Base):
    __tablename__ = "courses"
    __table_args__ = (
        UniqueConstraint("user_id", "name", name="uq_courses_user_id_name"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    # Empty only for courses made before accounts existed; nobody can open those
    # until the first account takes them over.
    user_id: Mapped[Optional[int]] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE", name="fk_courses_user_id"))
    name: Mapped[str] = mapped_column(String, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )
    exam_date: Mapped[Optional[date]] = mapped_column(Date)
    daily_minutes: Mapped[int] = mapped_column(Integer, nullable=False, default=60, server_default="60")
    documents: Mapped[list["Document"]] = relationship(
        back_populates="course",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
