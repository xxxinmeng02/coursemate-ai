from __future__ import annotations

import hashlib
import os
import shutil
from dataclasses import dataclass
from pathlib import Path
from tempfile import NamedTemporaryFile

from fastapi import UploadFile

STORAGE_DIR = Path(os.getenv("STORAGE_DIR", "").strip() or Path(__file__).resolve().parents[1] / "storage")
STORAGE_KEY_PREFIX = "storage"
MAX_DOCUMENT_SIZE_BYTES = 10 * 1024 * 1024

def limit(name: str) -> int | None:
    """A size limit for shared servers, read from the environment. Unset means no limit."""
    value = os.getenv(name, "").strip()
    return int(value) if value else None


UPLOAD_CHUNK_SIZE_BYTES = 1024 * 1024
PDF_SIGNATURE = b"%PDF-"
PPTX_TYPE = "application/vnd.openxmlformats-officedocument.presentationml.presentation"
# Browsers often report no useful type for these, so the bytes are checked instead.
GENERIC_TYPES = {"", "application/octet-stream"}
TEXT_EXTENSIONS = {"txt", "md", "srt", "vtt"}
FILE_TYPES = {"pdf": "application/pdf", "pptx": PPTX_TYPE,
              **{extension: "text/plain" for extension in TEXT_EXTENSIONS}}


class InvalidPdfError(ValueError):
    """Raised when an upload does not pass the file type checks."""


class DocumentTooLargeError(ValueError):
    """Raised when an upload exceeds MAX_DOCUMENT_SIZE_BYTES."""


@dataclass(frozen=True)
class StagedUpload:
    """A validated upload stored in a temporary path until DB commit."""

    path: Path
    content_hash: str
    extension: str = "pdf"

    @property
    def file_type(self) -> str:
        return FILE_TYPES[self.extension]


def storage_path_for_hash(content_hash: str, extension: str = "pdf") -> Path:
    """Return the hash-derived filesystem path for a stored file."""
    return STORAGE_DIR / f"{content_hash}.{extension}"


def storage_path_for_key(content_hash: str, storage_key: str) -> Path:
    """Resolve a stored file; only the extension is taken from the key."""
    extension = storage_key.rsplit(".", 1)[-1]
    return storage_path_for_hash(content_hash, extension if extension in FILE_TYPES else "pdf")


def storage_key_for_hash(content_hash: str, extension: str = "pdf") -> str:
    """Return the stable, database-safe key for a stored file."""
    return f"{STORAGE_KEY_PREFIX}/{content_hash}.{extension}"


def _validated_extension(filename: str, content_type: str) -> str:
    extension = filename.lower().rsplit(".", 1)[-1] if "." in filename else ""
    if extension == "pdf" and content_type == "application/pdf":
        return extension
    if extension == "pptx" and content_type in {PPTX_TYPE, *GENERIC_TYPES}:
        return extension
    if extension in TEXT_EXTENSIONS and (
        content_type.startswith("text/") or content_type in {*GENERIC_TYPES, "application/x-subrip"}
    ):
        return extension
    raise InvalidPdfError("Only PDF files are accepted, plus PPTX, TXT, MD, SRT and VTT")


async def stage_pdf_upload(upload: UploadFile) -> StagedUpload:
    """Validate and stream an upload into a temporary storage file."""
    filename = upload.filename or ""
    content_type = (upload.content_type or "").split(";", 1)[0].lower()

    extension = _validated_extension(filename, content_type)

    STORAGE_DIR.mkdir(parents=True, exist_ok=True)
    temporary_path: Path | None = None

    try:
        with NamedTemporaryFile(
            dir=STORAGE_DIR,
            prefix=".upload-",
            suffix=".tmp",
            delete=False,
        ) as temporary_file:
            temporary_path = Path(temporary_file.name)
            digest = hashlib.sha256()
            total_size = 0
            signature_bytes = bytearray()

            while True:
                chunk = await upload.read(UPLOAD_CHUNK_SIZE_BYTES)
                if not chunk:
                    break

                total_size += len(chunk)
                if total_size > MAX_DOCUMENT_SIZE_BYTES:
                    raise DocumentTooLargeError(
                        f"Document exceeds the {MAX_DOCUMENT_SIZE_BYTES} byte limit"
                    )

                if len(signature_bytes) < len(PDF_SIGNATURE):
                    signature_bytes.extend(
                        chunk[: len(PDF_SIGNATURE) - len(signature_bytes)]
                    )
                digest.update(chunk)
                temporary_file.write(chunk)

            if extension == "pdf" and not bytes(signature_bytes).startswith(PDF_SIGNATURE):
                raise InvalidPdfError("File does not have a valid PDF signature")
            if extension == "pptx" and not bytes(signature_bytes).startswith(b"PK"):
                raise InvalidPdfError("File is not a valid PPTX")
            if total_size == 0:
                raise InvalidPdfError("File is empty")

        return StagedUpload(temporary_path, digest.hexdigest(), extension)
    except Exception:
        if temporary_path is not None:
            temporary_path.unlink(missing_ok=True)
        raise
    finally:
        await upload.close()


def promote_staged_upload(staged: StagedUpload) -> tuple[Path, bool]:
    """Atomically link a staged file to its hash-derived final path.

    The boolean indicates whether this request created the final file and may
    therefore clean it up if its database transaction fails.
    """
    final_path = storage_path_for_hash(staged.content_hash, staged.extension)
    try:
        os.link(staged.path, final_path)
    except FileExistsError:
        staged.path.unlink(missing_ok=True)
        return final_path, False
    except OSError:  # Mounted cloud storage has no hard links.
        try:
            target = open(final_path, "xb")
        except FileExistsError:
            staged.path.unlink(missing_ok=True)
            return final_path, False
        try:
            with target, open(staged.path, "rb") as source:
                shutil.copyfileobj(source, target)
        except Exception:
            final_path.unlink(missing_ok=True)
            raise

    staged.path.unlink(missing_ok=True)
    return final_path, True


def discard_staged_upload(staged: StagedUpload | None) -> None:
    """Remove a temporary upload if it still exists."""
    if staged is not None:
        staged.path.unlink(missing_ok=True)


def cleanup_owned_file(path: Path | None, owned_by_request: bool) -> None:
    """Remove a final file only when this request created it."""
    if path is not None and owned_by_request:
        path.unlink(missing_ok=True)
