"""Numbered sources for prompts, and checks that a model's quotes really exist."""
from dataclasses import dataclass
import re
import unicodedata

from app.models.document import Document
from app.parsing import content_pages

MIN_QUOTE_CHARS = 8
MAX_DOCUMENT_CHARS = 48_000


@dataclass(frozen=True)
class Source:
    id: int
    document_id: int
    document_name: str
    page: int | None
    text: str
    chunk_id: int | None = None

    def as_citation(self, quote: str | None = None) -> dict:
        return {"id": self.id, "document_id": self.document_id, "document_name": self.document_name,
                "page": self.page, "text": self.text, "quote": quote, "verified": quote is not None}


def render_sources(sources: list[Source]) -> str:
    """The delimiter cannot be closed early by text inside a course file."""
    blocks = []
    for source in sources:
        text = re.sub(r"</?\s*source", "‹source", source.text, flags=re.I)
        name = source.document_name.replace('"', "'").replace("\n", " ")
        blocks.append(f'<source id="{source.id}" file="{name}" page="{source.page or "?"}">\n{text}\n</source>')
    return "\n\n".join(blocks)


def document_sources(document: Document) -> tuple[list[Source], int]:
    """Whole pages from the start of a document, and its total page count.

    Long files are cut at the character budget; callers report the coverage.
    """
    pages = content_pages(document.content)
    sources, used = [], 0
    for number, text in enumerate(pages, start=1):
        if not text:
            continue
        if sources and used + len(text) > MAX_DOCUMENT_CHARS:
            break
        text = text[:MAX_DOCUMENT_CHARS]
        used += len(text)
        sources.append(Source(number, document.id, document.name, number, text))
    return sources, len(pages)


def _letters(text: str) -> str:
    """Compare letters and digits only: PDF spacing, hyphens and case vary."""
    return "".join(c for c in unicodedata.normalize("NFKC", text).casefold() if c.isalnum())


def quote_matches(quote: str, source_text: str) -> bool:
    """True when every part of the quote (split at ellipses) appears in order."""
    haystack = _letters(source_text)
    parts = [part for part in (_letters(p) for p in re.split(r"\.{3,}|…", quote)) if part]
    if sum(map(len, parts)) < MIN_QUOTE_CHARS:
        return False
    position = 0
    for part in parts:
        found = haystack.find(part, position)
        if found < 0:
            return False
        position = found + len(part)
    return True


def verify(sources: list[Source], source_id: int | None, quote: str | None) -> dict | None:
    """Build a citation from the server's own metadata, or None if the source is invented."""
    source = next((item for item in sources if item.id == source_id), None)
    if source is None:
        return None
    quote = (quote or "").strip()
    return source.as_citation(quote if quote and quote_matches(quote, source.text) else None)
