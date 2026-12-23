"""Paper processing: run text extraction for a stored PDF and save what it found.

    run_extraction       claim → parse (pdf_extraction, no transaction open) → save
    request_extraction   queue a (re-)run for the retry endpoint
    get_paper_text       the extracted pages of a completed file
    rechunk_file         rebuild one file's chunks from its stored pages (Session 3.2)
    get_paper_chunks     the chunks of a completed file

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
primary key forbids duplicates anyway). Chunks (services/chunking.py) are made from
the new pages in that same transaction, so pages and chunks always match: deleting
the pages cascades to their chunks (foreign keys), and the new chunks reference the
new pages. A bug in chunking is logged and leaves the file without chunks
(`paper_files.chunking = {"error": ...}`); it never fails the extraction. New chunks
set `embedding_status` to 'pending'; services/paper_embedding.py then embeds them
(the routes schedule it right after extraction). Detected metadata replaces only values that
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
from sqlalchemy.orm import Session, undefer

from app.core.config import Settings
from app.models import Paper, PaperChunk, PaperFile, PaperPage
from app.services.chunking import ChunkingConfig, chunk_pages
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


def chunking_config(settings: Settings) -> ChunkingConfig:
    """The chunking settings (CHUNK_SIZE_TOKENS, ...) as the chunker's config."""
    return ChunkingConfig(
        chunk_size=settings.chunk_size_tokens,
        overlap=settings.chunk_overlap_tokens,
        min_tokens=settings.chunk_min_tokens,
    )


def run_extraction(
    session_scope: SessionScope,
    storage: LocalFileStorage,
    paper_file_id: uuid.UUID,
    chunking: ChunkingConfig | None = None,
) -> str | None:
    """Extract one file, then chunk its text. Returns the final status, or None if
    another run holds the claim.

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
            saved = _save_result(db, paper_file_id, attempt, result, chunking or ChunkingConfig())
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


def _save_result(
    db: Session, paper_file_id: uuid.UUID, attempt: int, result: ExtractionResult, chunking: ChunkingConfig
) -> bool:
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
    _replace_chunks(db, paper_file, result.pages, chunking)
    db.commit()  # pages, chunks, metadata, paper fields and status: all or nothing
    return True


def _record_failure(db: Session, paper_file_id: uuid.UUID, attempt: int, code: str, message: str) -> None:
    paper_file = _leased_file(db, paper_file_id, attempt)
    if paper_file is None:
        db.rollback()
        return
    # The row describes the latest attempt only: results of an earlier success go
    # (deleting the pages also deletes their chunks: ON DELETE CASCADE).
    db.execute(delete(PaperPage).where(PaperPage.paper_file_id == paper_file_id))
    paper_file.processing_status = "failed"
    paper_file.processing_error_code = code
    paper_file.processing_error = message
    paper_file.processed_at = func.now()
    paper_file.page_count = None
    paper_file.extracted_metadata = None
    paper_file.chunking = None
    _reset_embedding_state(paper_file, has_chunks=False)
    db.commit()


# --- chunking ------------------------------------------------------------------------------


def _replace_chunks(db: Session, paper_file: PaperFile, pages: list[str], config: ChunkingConfig) -> None:
    """Replace the file's chunks with new ones made from `pages` (the caller commits).

    Records how they were made in paper_files.chunking, and resets the embedding
    state: the old vectors were deleted with the old chunks. Chunking is pure CPU work
    on text already in memory (milliseconds), so it runs inside the transaction.
    """
    paper_file_id = paper_file.id
    db.execute(delete(PaperChunk).where(PaperChunk.paper_file_id == paper_file_id))
    try:
        chunks = chunk_pages(pages, config)
    except Exception:
        logger.exception("Chunking %s failed", paper_file_id)
        paper_file.chunking = {**config.describe(), "error": "Chunking failed unexpectedly", "chunk_count": 0}
        _reset_embedding_state(paper_file, has_chunks=False)
        return
    if chunks:
        db.execute(
            insert(PaperChunk),
            [
                {
                    "paper_file_id": paper_file_id,
                    "chunk_index": c.index,
                    "text": c.text,
                    "token_count": c.token_count,
                    "start_page": c.start_page,
                    "start_offset": c.start_offset,
                    "end_page": c.end_page,
                    "end_offset": c.end_offset,
                    "section": c.section[:300] if c.section else None,
                }
                for c in chunks
            ],
        )
    paper_file.chunking = {**config.describe(), "chunk_count": len(chunks)}
    _reset_embedding_state(paper_file, has_chunks=bool(chunks))


def _reset_embedding_state(paper_file: PaperFile, *, has_chunks: bool) -> None:
    """New (or no) chunks: nothing is embedded yet. `embedding_attempts` is kept: it's
    the lease counter, and a run still holding an old lease must never match again.
    Changing the status away from 'processing' is what stops such a run from saving."""
    paper_file.embedding_status = "pending" if has_chunks else None
    paper_file.embedding_error_code = None
    paper_file.embedding_error = None
    paper_file.embedded_at = None
    paper_file.embedding_model = None


def rechunk_file(db: Session, paper_file_id: uuid.UUID, config: ChunkingConfig) -> int | None:
    """Rebuild one file's chunks from its stored pages. Returns the chunk count, or
    None if the file isn't 'completed' (nothing to chunk, or extraction is running).

    Takes the same row lock as saving an extraction result, so the two can't
    interleave: whichever commits second sees the other's pages.
    """
    paper_file = db.scalars(
        select(PaperFile)
        .where(PaperFile.id == paper_file_id, PaperFile.processing_status == "completed")
        .with_for_update()
        .execution_options(populate_existing=True)
    ).one_or_none()
    if paper_file is None:
        db.rollback()
        return None
    pages = db.scalars(
        select(PaperPage.text).where(PaperPage.paper_file_id == paper_file_id).order_by(PaperPage.page_number)
    ).all()
    _replace_chunks(db, paper_file, list(pages), config)
    db.commit()
    return paper_file.chunking["chunk_count"]


def files_to_rechunk(db: Session, config: ChunkingConfig, *, everything: bool = False) -> list[uuid.UUID]:
    """Completed files whose chunks are missing, failed, or made with other settings."""
    wanted = config.describe()
    rows = db.execute(
        select(PaperFile.id, PaperFile.chunking).where(PaperFile.processing_status == "completed").order_by(PaperFile.id)
    ).all()
    return [
        row.id
        for row in rows
        if everything or not row.chunking or "error" in row.chunking or any(row.chunking.get(k) != v for k, v in wanted.items())
    ]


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


def _completed_file(db: Session, owner_id: uuid.UUID, paper_id: uuid.UUID) -> PaperFile:
    """The paper's file, if extraction has completed. ConflictError (409) until then."""
    paper = get_paper(db, owner_id, paper_id)
    paper_file = paper.file
    if paper_file is None:
        raise NotFoundError("This paper has no PDF")
    if paper_file.processing_status != "completed":
        message = NOT_READY.get(paper_file.processing_status) or f"Text extraction failed: {paper_file.processing_error}"
        raise ConflictError(message)
    return paper_file


def get_paper_text(db: Session, owner_id: uuid.UUID, paper_id: uuid.UUID) -> tuple[PaperFile, list[PaperPage]]:
    """The extracted pages, in order. ConflictError (409) until extraction has completed."""
    paper_file = _completed_file(db, owner_id, paper_id)
    pages = db.scalars(
        select(PaperPage).where(PaperPage.paper_file_id == paper_file.id).order_by(PaperPage.page_number)
    ).all()
    return paper_file, list(pages)


def get_paper_chunks(
    db: Session, owner_id: uuid.UUID, paper_id: uuid.UUID, *, limit: int, offset: int, with_embeddings: bool = False
) -> tuple[PaperFile, list[tuple[PaperChunk, bool]], int, int]:
    """A page of the paper's chunks in reading order, each with whether it has a vector;
    the total; and how many have vectors. 409 until extraction has completed.

    The vectors themselves (384 floats each) are loaded only `with_embeddings`.
    """
    paper_file = _completed_file(db, owner_id, paper_id)
    total, embedded = db.execute(
        select(func.count(), func.count(PaperChunk.embedding)).where(PaperChunk.paper_file_id == paper_file.id)
    ).one()
    query = (
        select(PaperChunk, PaperChunk.embedding.is_not(None))
        .where(PaperChunk.paper_file_id == paper_file.id)
        .order_by(PaperChunk.chunk_index)
        .limit(limit)
        .offset(offset)
    )
    if with_embeddings:
        query = query.options(undefer(PaperChunk.embedding))
    chunks = [(chunk, has_vector) for chunk, has_vector in db.execute(query).all()]
    return paper_file, chunks, total, embedded
