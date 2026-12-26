from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

DocumentKind = Literal["lecture", "assignment", "exam", "notes"]


class CourseCreate(BaseModel):
    """Payload for creating a course."""

    name: str

    @field_validator("name")
    @classmethod
    def normalize_name(cls, value: str) -> str:
        stripped = value.strip()
        if not stripped:
            raise ValueError("name must not be empty or whitespace only")
        return stripped


class CourseSummary(BaseModel):
    """Basic course information returned by list/create endpoints."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    created_at: datetime
    exam_date: date | None = None
    daily_minutes: int = 60


class CourseSettings(BaseModel):
    """Planning inputs the student controls."""

    exam_date: date | None = None
    daily_minutes: int = Field(default=60, ge=15, le=600)


class DocumentUpdate(BaseModel):
    kind: DocumentKind


class DocumentSummary(BaseModel):
    """Document summary inside a course detail response."""

    id: int
    name: str
    created_at: datetime
    status: str
    kind: DocumentKind = "lecture"
    # Derived for the UI: parse status plus whether vectors are searchable.
    processing_state: Literal["processing", "indexed", "not_indexed", "failed"]


class CourseDetail(CourseSummary):
    """Course information plus its documents and their processing status."""

    documents: list[DocumentSummary]
