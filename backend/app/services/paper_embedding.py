"""Embedding generation for a paper's chunks: lifecycle, leases, retries.

    run_embedding         claim → embed missing vectors batch by batch → completed
    request_embedding     queue a (re-)run for the retry endpoint
    files_to_embed        what the backfill command (app/commands/embed.py) should run
    prepare_for_embedding mark one file 'pending' (clearing another model's vectors)
    embedding_counts      how many of a file's chunks have vectors

The same claim/lease pattern as text extraction (services/paper_processing.py): the
claim is an atomic UPDATE that sets status 'processing' and bumps
`embedding_attempts`, whose new value is the run's lease. Every save checks, under a
row lock, that the lease still holds. If the chunks were rebuilt in the meantime
(re-extraction or re-chunking set the status back to 'pending'), the run stops and
its vectors are discarded: they'd describe text that no longer exists.

    pending ──claim──▶ processing ──(all chunks have vectors)──▶ completed
                         │  └─ each batch: save vectors, refresh the lease's clock
                         └──────────▶ failed (code + message); retry → pending

No duplicate work:
  * only chunks whose `embedding IS NULL` are embedded, so a retry after a failure or a
    crash continues where the last saved batch ended;
  * a completed file made with the current model isn't claimed again;
  * a file embedded with another model gets its vectors cleared first: vectors from
    two models are not comparable, so a file never mixes them.

Inference (seconds of CPU) runs with no transaction open, like PDF parsing.
"""

import logging
import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import bindparam, func, or_, select, update
from sqlalchemy.orm import Session

from app.models import Paper, PaperChunk, PaperFile
from app.services.embeddings import Embedder, EmbeddingError
from app.services.errors import ConflictError, NotFoundError
from app.services.paper_processing import SessionScope
from app.services.papers import get_paper

logger = logging.getLogger(__name__)

STALE_AFTER = timedelta(minutes=15)  # a 'processing' claim not refreshed for this long is presumed dead
SAVE_EVERY = 64  # chunks embedded between saves (~3–10 s on a laptop CPU); also the resume granularity
INTERNAL_ERROR = "Generating embeddings failed unexpectedly. Try again later."


# --- running -------------------------------------------------------------------------


def run_embedding(session_scope: SessionScope, embedder: Embedder, paper_file_id: uuid.UUID) -> str | None:
    """Embed the file's chunks that have no vector yet. Returns the final status, or
    None if there was nothing to claim (not pending, or another run holds it).

    Never raises: every outcome is recorded on the row (a background task has no caller).
    """
    with session_scope() as db:
        attempt = _claim(db, paper_file_id)
        if attempt is None:
            logger.info("Embedding of %s skipped: not pending, or already running", paper_file_id)
            return None
        try:
            done: set[int] = set()  # chunk indexes this run has saved
            while True:
                batch = db.execute(
                    select(PaperChunk.chunk_index, PaperChunk.text)
                    .where(PaperChunk.paper_file_id == paper_file_id, PaperChunk.embedding.is_(None))
                    .order_by(PaperChunk.chunk_index)
                    .limit(SAVE_EVERY)
                ).all()
                db.rollback()  # end the read transaction before seconds of inference
                if not batch:
                    break
                indexes = [row.chunk_index for row in batch]
                if done.intersection(indexes):
                    # A saved chunk still has no vector: the save didn't take. Stop
                    # instead of embedding the same chunks forever.
                    raise RuntimeError(f"No progress embedding {paper_file_id}: chunks {sorted(done.intersection(indexes))[:5]}")
                vectors = embedder.embed([row.text for row in batch])
                if not _save_batch(db, paper_file_id, attempt, indexes, vectors):
                    return None  # the chunks changed, or a newer run took over
                done.update(indexes)
            return "completed" if _complete(db, paper_file_id, attempt, embedder.model_id) else None
        except EmbeddingError as error:
            db.rollback()
            _record_failure(db, paper_file_id, attempt, error.code, error.message)
            return "failed"
        except Exception:
            db.rollback()
            logger.exception("Embedding of %s crashed", paper_file_id)
            _record_failure(db, paper_file_id, attempt, "internal_error", INTERNAL_ERROR)
            return "failed"


def _claim(db: Session, paper_file_id: uuid.UUID) -> int | None:
    attempt = db.execute(
        update(PaperFile)
        .where(
            PaperFile.id == paper_file_id,
            PaperFile.processing_status == "completed",
            or_(
                PaperFile.embedding_status == "pending",
                (PaperFile.embedding_status == "processing") & (PaperFile.embedding_started_at < func.now() - STALE_AFTER),
            ),
        )
        .values(
            embedding_status="processing",
            embedding_attempts=PaperFile.embedding_attempts + 1,
            embedding_started_at=func.now(),
            embedding_error_code=None,
            embedding_error=None,
        )
        .returning(PaperFile.embedding_attempts)
        .execution_options(synchronize_session=False)
    ).scalar_one_or_none()
    db.commit()
    return attempt


def _leased_file(db: Session, paper_file_id: uuid.UUID, attempt: int) -> PaperFile | None:
    """The file row, locked, if this run's lease still holds."""
    return db.scalars(
        select(PaperFile)
        .where(
            PaperFile.id == paper_file_id,
            PaperFile.embedding_attempts == attempt,
            PaperFile.embedding_status == "processing",
        )
        .with_for_update()
        .execution_options(populate_existing=True)
    ).one_or_none()


def _save_batch(
    db: Session, paper_file_id: uuid.UUID, attempt: int, indexes: list[int], vectors: list[list[float]]
) -> bool:
    paper_file = _leased_file(db, paper_file_id, attempt)
    if paper_file is None:
        db.rollback()
        logger.warning("Embeddings for %s discarded: the chunks changed or a newer run took over", paper_file_id)
        return False
    # executemany: one UPDATE statement, run with one parameter set per chunk. On the
    # Core table, not the ORM class: an ORM update() given a list of rows switches to
    # "bulk update by primary key" mode, which isn't what this is.
    # `embedding IS NULL` keeps an existing vector even if two runs ever overlapped.
    chunks = PaperChunk.__table__
    db.execute(
        update(chunks)
        .where(
            chunks.c.paper_file_id == paper_file_id,
            chunks.c.chunk_index == bindparam("index"),
            chunks.c.embedding.is_(None),
        )
        .values(embedding=bindparam("vector")),
        [{"index": i, "vector": v} for i, v in zip(indexes, vectors, strict=True)],
    )
    paper_file.embedding_started_at = func.now()  # keeps a long run's lease from going stale
    db.commit()
    return True


def _complete(db: Session, paper_file_id: uuid.UUID, attempt: int, model_id: str) -> bool:
    paper_file = _leased_file(db, paper_file_id, attempt)
    if paper_file is None:
        db.rollback()
        return False
    paper_file.embedding_status = "completed"
    paper_file.embedded_at = func.now()
    paper_file.embedding_model = model_id
    db.commit()
    return True


def _record_failure(db: Session, paper_file_id: uuid.UUID, attempt: int, code: str, message: str) -> None:
    """Mark the run failed. Vectors saved by earlier batches stay: a retry reuses them."""
    paper_file = _leased_file(db, paper_file_id, attempt)
    if paper_file is None:
        db.rollback()
        return
    logger.info("Embedding of %s failed: %s", paper_file_id, code)
    paper_file.embedding_status = "failed"
    paper_file.embedding_error_code = code
    paper_file.embedding_error = message
    db.commit()


# --- queueing ------------------------------------------------------------------------


def prepare_for_embedding(db: Session, paper_file: PaperFile, model_id: str) -> bool:
    """Set the file 'pending' if it needs (more) vectors for `model_id`. The caller commits.

    Returns False when there's nothing to do: no chunks, or a completed embedding by
    this model. Vectors made by another model are cleared, never mixed with new ones.
    """
    if paper_file.embedding_status is None:
        return False  # no chunks
    if paper_file.embedding_model is not None and paper_file.embedding_model != model_id:
        db.execute(
            update(PaperChunk)
            .where(PaperChunk.paper_file_id == paper_file.id)
            .values(embedding=None)
            .execution_options(synchronize_session=False)
        )
        paper_file.embedding_model = None
        paper_file.embedded_at = None
    elif paper_file.embedding_status == "completed":
        return False
    paper_file.embedding_status = "pending"
    paper_file.embedding_error_code = None
    paper_file.embedding_error = None
    return True


def request_embedding(db: Session, owner_id: uuid.UUID, paper_id: uuid.UUID, model_id: str) -> Paper:
    """Queue (re-)embedding of the paper's chunks; the caller schedules run_embedding.

    Safe to call repeatedly: a paper already embedded by the current model is left
    as it is (the scheduled run then finds nothing to claim).
    """
    paper = get_paper(db, owner_id, paper_id)
    paper_file = paper.file
    if paper_file is None:
        raise NotFoundError("This paper has no PDF")
    if paper_file.processing_status != "completed":
        raise ConflictError("The paper's text hasn't been extracted yet")
    if paper_file.embedding_status is None:
        raise ConflictError("The paper has no text chunks to embed")
    if paper_file.embedding_status == "processing" and not _is_stale(paper_file):
        raise ConflictError("Embeddings are already being generated for this paper")
    prepare_for_embedding(db, paper_file, model_id)
    db.commit()
    db.refresh(paper)
    return paper


def _is_stale(paper_file: PaperFile) -> bool:
    started = paper_file.embedding_started_at
    return started is None or started < datetime.now(UTC) - STALE_AFTER


def files_to_embed(db: Session, model_id: str) -> list[uuid.UUID]:
    """Files with chunks that lack vectors for `model_id`: pending, failed, stalled,
    or embedded by another model."""
    return list(
        db.scalars(
            select(PaperFile.id)
            .where(
                PaperFile.processing_status == "completed",
                or_(
                    PaperFile.embedding_status.in_(("pending", "failed")),
                    (PaperFile.embedding_status == "processing")
                    & (PaperFile.embedding_started_at < func.now() - STALE_AFTER),
                    (PaperFile.embedding_status == "completed") & (PaperFile.embedding_model != model_id),
                ),
            )
            .order_by(PaperFile.id)
        ).all()
    )


# --- reading -------------------------------------------------------------------------


def embedding_counts(db: Session, paper_file_id: uuid.UUID) -> tuple[int, int]:
    """(chunks with a vector, all chunks) for one file."""
    row = db.execute(
        select(func.count(PaperChunk.embedding), func.count()).where(PaperChunk.paper_file_id == paper_file_id)
    ).one()
    return row[0], row[1]
