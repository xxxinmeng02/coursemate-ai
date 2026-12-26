"""Retrieval strategies the product and the evaluation can switch between."""
import re
from typing import Literal

from sqlalchemy import func, literal_column, select
from sqlalchemy.orm import Session

from app.embeddings import EmbeddingError
from app.models.chunk import Chunk
from app.models.content import Content
from app.models.course import Course
from app.models.document import Document
from app.retrieval import CourseNotFoundError, RetrievalResult, normalize_search_query, search_course

Strategy = Literal["vector", "keyword", "hybrid"]
RRF_K = 60
CANDIDATES = 20


def keyword_search(db: Session, course_id: int, query: str, top_k: int) -> list[RetrievalResult]:
    """English full-text search that matches any term; it needs no embeddings."""
    if db.get(Course, course_id) is None:
        raise CourseNotFoundError("Course not found")
    terms = list(dict.fromkeys(re.findall(r"[a-z0-9]+", query.lower())))[:40]
    if not terms:
        return []
    config = literal_column("'english'::regconfig")
    vector = func.to_tsvector(config, Chunk.text)
    tsquery = func.websearch_to_tsquery(config, " or ".join(f'"{term}"' for term in terms))
    score = func.ts_rank(vector, tsquery, 1)  # 1 dampens long chunks.
    documents = (
        select(Document.content_id, func.min(Document.id).label("document_id"))
        .where(Document.course_id == course_id).group_by(Document.content_id).subquery())
    rows = db.execute(
        select(Chunk.id.label("chunk_id"), Chunk.text, Chunk.page_number,
               Document.id.label("document_id"), Document.name.label("document_name"),
               score.label("score"))
        .join(Content, Content.id == Chunk.content_id)
        .join(documents, documents.c.content_id == Content.id)
        .join(Document, Document.id == documents.c.document_id)
        .where(Content.status == "ready", vector.op("@@")(tsquery))
        .order_by(score.desc(), Chunk.id).limit(top_k)
    ).mappings()
    return [RetrievalResult(**row) for row in rows]


def fuse(rankings: list[list[RetrievalResult]], top_k: int) -> list[RetrievalResult]:
    """Reciprocal rank fusion: uses positions, so unlike scores can be combined."""
    scores: dict[int, float] = {}
    found: dict[int, RetrievalResult] = {}
    for ranking in rankings:
        for rank, result in enumerate(ranking, start=1):
            scores[result.chunk_id] = scores.get(result.chunk_id, 0.0) + 1 / (RRF_K + rank)
            found.setdefault(result.chunk_id, result)
    order = sorted(scores, key=lambda chunk_id: (-scores[chunk_id], chunk_id))[:top_k]
    return [RetrievalResult(**{**found[i].__dict__, "score": scores[i]}) for i in order]


def retrieve(
    db: Session, course_id: int, query: str, top_k: int, strategy: Strategy,
) -> tuple[list[RetrievalResult], Strategy]:
    """Return results and the strategy actually used.

    Hybrid falls back to keywords when embeddings are unavailable, so a missing
    key degrades search instead of breaking it. Vector never falls back:
    an evaluation must not silently measure something else.
    """
    query = normalize_search_query(query)
    if strategy == "keyword":
        return keyword_search(db, course_id, query, top_k), "keyword"
    if strategy == "vector":
        return search_course(db, course_id, query, top_k), "vector"
    keywords = keyword_search(db, course_id, query, CANDIDATES)
    try:
        vectors = search_course(db, course_id, query, CANDIDATES)
    except EmbeddingError:
        return keywords[:top_k], "keyword"
    return fuse([vectors, keywords], top_k), "hybrid"
