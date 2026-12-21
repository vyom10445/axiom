"""Paper processing: run text extraction for a stored PDF and save what it found.

    run_extraction       claim → parse (pdf_extraction, no transaction open) → save
    request_extraction   queue a (re-)run for the retry endpoint
    get_paper_text       the extracted pages of a completed file

Why "claim" and "lease". Extraction runs in the background (routes/papers.py), and
may be requested again while it runs (a retry, a double click, two server
processes). Two runs on one file must never both write. So a run first *claims* the
file with one atomic UPDATE:

    UPDATE paper_files SET processing_status = 'processing', processing_attempts = attempts + 1, ...
     WHERE id = :id AND (processing_status <> 'processing' OR started long ago)
    RETURNING processing_attempts

PostgreSQL row locking makes this compare-and-set: if two runs race, the second
UPDATE waits, re-checks the WHERE, and matches nothing. The returned attempt number
is the run's **lease**. Saving (or failing) is only allowed while the row still has
that attempt number and status 'processing', checked under a row lock (SELECT ...
FOR UPDATE). A run declared stale and replaced by a newer one can't overwrite the
newer result: its lease is gone.

The parse itself happens with no transaction open: holding a database connection
(and row locks) during seconds of CPU work would block other requests.

Retrying never duplicates anything: the file's pages are deleted and re-inserted in
the same transaction that marks it completed (and the (paper_file_id, page_number)
primary key forbids duplicates anyway). Detected metadata replaces only values that
were produced automatically, never a user's (`apply_detected_metadata`).

Known limit of BackgroundTasks (docs/ARCHITECTURE.md §6.7): work queued in a process
that stops is lost. A file is then left 'uploaded', or 'processing' until it goes
stale (STALE_AFTER), and recovered by a retry.
"""

import logging
import uuid
from collections.abc import Callable
from contextlib import AbstractContextManager
from datetime import UTC, datetime, timedelta

from sqlalchemy import delete, func, insert, or_, select, update
from sqlalchemy.orm import Session

from app.models import Paper, PaperFile, PaperPage
from app.services.errors import ConflictError, NotFoundError
from app.services.papers import get_paper
from app.services.pdf_extraction import ExtractionFailure, ExtractionResult, extract_pdf
from app.storage import LocalFileStorage

logger = logging.getLogger(__name__)

SessionScope = Callable[[], AbstractContextManager[Session]]

STALE_AFTER = timedelta(minutes=15)  # a 'processing' claim older than this is presumed dead
# Extraction may overwrite a paper field only if its current value came from one of these.
AUTOMATIC_SOURCES = frozenset({"filename", "pdf_metadata", "pdf_layout", "pdf_text"})
# Copied into the paper only at these confidences; "low" stays a candidate in extracted_metadata.
APPLY_CONFIDENCES = frozenset({"high", "medium"})
APPLIED_FIELDS = ("title", "authors", "abstract", "doi", "arxiv_id")
UNIQUE_FIELDS = {"doi": "DOI", "arxiv_id": "arXiv id"}  # uq_papers_owner_id_doi / _arxiv_id
INTERNAL_ERROR = "Text extraction failed unexpectedly. Try again later."


# --- running ------------------------------------------------------------------------


def run_extraction(session_scope: SessionScope, storage: LocalFileStorage, paper_file_id: uuid.UUID) -> str | None:
    """Extract one file. Returns the final status, or None if another run holds the claim.

    Never raises for a bad PDF: every outcome is recorded on the row, because a
    background task has no caller to report to.
    """
    with session_scope() as db:
        claim = _claim(db, paper_file_id)
        if claim is None:
            logger.info("Extraction of %s skipped: already being processed", paper_file_id)
            return None
        attempt, storage_key = claim

        try:
            path = storage.path_of(storage_key)
            if not path.is_file():
                raise ExtractionFailure("file_missing", "The stored PDF is missing; upload it again")
            result = extract_pdf(path)
        except ExtractionFailure as failure:
            logger.info("Extraction of %s failed: %s", paper_file_id, failure.code)
            _record_failure(db, paper_file_id, attempt, failure.code, failure.message)
            return "failed"
        except Exception:
            logger.exception("Extraction of %s crashed", paper_file_id)
            _record_failure(db, paper_file_id, attempt, "internal_error", INTERNAL_ERROR)
            return "failed"

        try:
            saved = _save_result(db, paper_file_id, attempt, result)
        except Exception:
            db.rollback()
            logger.exception("Saving the extraction of %s failed", paper_file_id)
            _record_failure(db, paper_file_id, attempt, "internal_error", INTERNAL_ERROR)
            return "failed"
        return "completed" if saved else None


def _claim(db: Session, paper_file_id: uuid.UUID) -> tuple[int, str] | None:
    row = db.execute(
        update(PaperFile)
        .where(
            PaperFile.id == paper_file_id,
            or_(
                PaperFile.processing_status != "processing",
                PaperFile.processing_started_at < func.now() - STALE_AFTER,
            ),
        )
        .values(
            processing_status="processing",
            processing_attempts=PaperFile.processing_attempts + 1,
            processing_started_at=func.now(),
            processed_at=None,
            processing_error_code=None,
            processing_error=None,
        )
        .returning(PaperFile.processing_attempts, PaperFile.storage_key)
        # Core-style statement: don't try to sync ORM objects in this session with it.
        .execution_options(synchronize_session=False)
    ).one_or_none()
    db.commit()  # make the claim visible to everyone now, before the slow part
    return (row.processing_attempts, row.storage_key) if row else None


def _leased_file(db: Session, paper_file_id: uuid.UUID, attempt: int) -> PaperFile | None:
    """The file row, locked, if this run's lease is still valid."""
    return db.scalars(
        select(PaperFile)
        .where(
            PaperFile.id == paper_file_id,
            PaperFile.processing_attempts == attempt,
            PaperFile.processing_status == "processing",
        )
        .with_for_update()
        .execution_options(populate_existing=True)  # read the row as it is now, not a cached copy
    ).one_or_none()


def _save_result(db: Session, paper_file_id: uuid.UUID, attempt: int, result: ExtractionResult) -> bool:
    paper_file = _leased_file(db, paper_file_id, attempt)
    if paper_file is None:
        db.rollback()
        logger.warning("Extraction result for %s discarded: a newer run took over", paper_file_id)
        return False

    db.execute(delete(PaperPage).where(PaperPage.paper_file_id == paper_file_id))
    db.execute(
        insert(PaperPage),
        [{"paper_file_id": paper_file_id, "page_number": n, "text": text} for n, text in enumerate(result.pages, start=1)],
    )
    paper = db.get(Paper, paper_file.paper_id, populate_existing=True)
    result.warnings.extend(apply_detected_metadata(db, paper, result))

    paper_file.processing_status = "completed"
    paper_file.processed_at = func.now()
    paper_file.page_count = len(result.pages)
    paper_file.extracted_metadata = result.metadata_document()
    db.commit()  # pages, metadata, paper fields and status: all or nothing
    return True


def _record_failure(db: Session, paper_file_id: uuid.UUID, attempt: int, code: str, message: str) -> None:
    paper_file = _leased_file(db, paper_file_id, attempt)
    if paper_file is None:
        db.rollback()
        return
    # The row describes the latest attempt only: results of an earlier success go.
    db.execute(delete(PaperPage).where(PaperPage.paper_file_id == paper_file_id))
    paper_file.processing_status = "failed"
    paper_file.processing_error_code = code
    paper_file.processing_error = message
    paper_file.processed_at = func.now()
    paper_file.page_count = None
    paper_file.extracted_metadata = None
    db.commit()


# --- applying detected metadata ----------------------------------------------------------


def apply_detected_metadata(db: Session, paper: Paper, result: ExtractionResult) -> list[str]:
    """Copy trustworthy detected values into the paper. Returns warnings.

    A value is applied when (1) its confidence is high or medium, (2) the paper's
    field is empty or was itself filled automatically (filename, earlier extraction),
    never typed by the user, and (3) for DOI / arXiv id, no other paper of this user
    already has it (the unique constraints would reject it; it may be a duplicate).
    """
    warnings: list[str] = []
    sources = dict(paper.metadata_sources or {})
    for field in APPLIED_FIELDS:
        detected = getattr(result, field)
        if detected is None or detected.confidence not in APPLY_CONFIDENCES:
            continue
        if not _automatically_writable(paper, field, sources):
            continue
        if field in UNIQUE_FIELDS:
            other = db.scalar(
                select(Paper.title).where(
                    Paper.owner_id == paper.owner_id, getattr(Paper, field) == detected.value, Paper.id != paper.id
                )
            )
            if other is not None:
                warnings.append(
                    f"The detected {UNIQUE_FIELDS[field]} {detected.value} already belongs to "
                    f"{other!r} in your Library (possibly the same paper); it was not applied"
                )
                continue
        if getattr(paper, field) != detected.value:
            setattr(paper, field, detected.value)
        sources[field] = detected.source
    paper.metadata_sources = sources  # a new dict, so SQLAlchemy sees the JSONB change
    return warnings


def _automatically_writable(paper: Paper, field: str, sources: dict[str, str]) -> bool:
    source = sources.get(field)
    if source is not None:
        return source in AUTOMATIC_SOURCES
    return getattr(paper, field) in (None, "", [])  # no recorded source: only fill an empty field


# --- requests from the API ---------------------------------------------------------------


def request_extraction(db: Session, owner_id: uuid.UUID, paper_id: uuid.UUID) -> Paper:
    """Queue a (re-)extraction of the paper's PDF: status back to 'uploaded'.

    The caller then schedules run_extraction. Refused while a run is active (409);
    a run that has been 'processing' longer than STALE_AFTER counts as dead.
    """
    paper = get_paper(db, owner_id, paper_id)
    paper_file = paper.file
    if paper_file is None:
        raise NotFoundError("This paper has no PDF")
    if paper_file.processing_status == "processing" and not _is_stale(paper_file):
        raise ConflictError("Text extraction is already running for this paper")
    paper_file.processing_status = "uploaded"
    paper_file.processing_error_code = None
    paper_file.processing_error = None
    db.commit()
    db.refresh(paper)
    return paper


def _is_stale(paper_file: PaperFile) -> bool:
    started = paper_file.processing_started_at
    return started is None or started < datetime.now(UTC) - STALE_AFTER


NOT_READY = {
    "uploaded": "Text extraction hasn't run yet",
    "processing": "Text extraction is still running; try again shortly",
}


def get_paper_text(db: Session, owner_id: uuid.UUID, paper_id: uuid.UUID) -> tuple[PaperFile, list[PaperPage]]:
    """The extracted pages, in order. ConflictError (409) until extraction has completed."""
    paper = get_paper(db, owner_id, paper_id)
    paper_file = paper.file
    if paper_file is None:
        raise NotFoundError("This paper has no PDF")
    if paper_file.processing_status != "completed":
        message = NOT_READY.get(paper_file.processing_status) or f"Text extraction failed: {paper_file.processing_error}"
        raise ConflictError(message)
    pages = db.scalars(
        select(PaperPage).where(PaperPage.paper_file_id == paper_file.id).order_by(PaperPage.page_number)
    ).all()
    return paper_file, list(pages)
