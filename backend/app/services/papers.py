"""Paper service: upload a PDF into the user's Library; find, read, edit, organize and delete papers.

The upload is the first place where Axiom accepts **untrusted bytes**, so it is
checked in layers, cheapest first, before anything is kept:

    1. filename extension is .pdf            (client-controlled: a consistency check)
    2. declared Content-Type isn't a         (client-controlled: a consistency check)
       different type
    3. content starts with "%PDF-"           (the check a client can't fake by renaming)
    4. size ≤ max_bytes, counted while       (the HTTP layer also caps the whole request
       streaming, and the file isn't empty    body before it is parsed; see routes/papers.py)
    5. the same bytes aren't already in      (SHA-256; enforced by a unique constraint)
       this user's Library

None of this makes a PDF *safe*: a well-formed PDF can still exploit a PDF reader.
Axiom never executes or renders uploads on the server; it stores them and serves
them back only to their owner, as application/pdf. Text extraction runs after the
upload (services/paper_processing.py) and treats the file as hostile input too.

Consistency between disk and database: the file is written first, then the rows.
If anything after the write fails (duplicate, constraint, crash of the commit), the
file is deleted again. A process killed between the two steps can still leave an
orphaned file (never an orphaned row); sweeping those is a deferred maintenance task.
"""

import logging
import unicodedata
import uuid
from collections.abc import Iterator, Mapping, Sequence
from pathlib import Path, PurePosixPath
from typing import BinaryIO

from sqlalchemy import ColumnElement, delete, func, or_, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from app.models import Paper, PaperFile, workspace_papers
from app.services.errors import (
    ConflictError,
    FileTooLargeError,
    InvalidFileError,
    NotFoundError,
    StorageError,
    UnsupportedFileTypeError,
)
from app.services.workspaces import get_workspace
from app.storage import LocalFileStorage

logger = logging.getLogger(__name__)

PDF_MEDIA_TYPE = "application/pdf"
# Declared types we accept. A declaration proves nothing (the client wrote it), so it
# is only used to refuse files that *claim* to be something else (image/png,
# text/html). "application/octet-stream" means "binary, type unknown"; some clients
# send it for every file, so it isn't a contradiction. The content check decides.
ACCEPTED_DECLARED_TYPES = frozenset({PDF_MEDIA_TYPE, "application/x-pdf", "application/octet-stream"})
# Every PDF begins with a header line like "%PDF-1.7". Some readers tolerate junk
# before it (up to 1 KiB); we don't, which is stricter and rejects a few damaged files.
PDF_SIGNATURE = b"%PDF-"
CHUNK_SIZE = 1024 * 1024  # stream in 1 MiB pieces: memory use stays flat for any file size
STORAGE_FOLDER = "pdfs"
DUPLICATE_CONSTRAINT = "uq_paper_files_owner_id_sha256"
MAX_FILENAME_LENGTH = 255  # paper_files.original_filename
MAX_DERIVED_TITLE_LENGTH = 300
UNTITLED = "Untitled paper"
# Fields a user may edit (PATCH). Each one edited is recorded as the user's (provenance).
UPDATABLE_FIELDS = frozenset({"title", "authors", "abstract", "publication_year", "venue", "doi", "arxiv_id", "url"})
UNIQUE_CONSTRAINTS = {
    "uq_papers_owner_id_doi": "DOI",
    "uq_papers_owner_id_arxiv_id": "arXiv ID",
    "uq_papers_owner_id_openalex_id": "OpenAlex ID",
}
# Fields a research source's record may fill when a paper is saved from Discovery
# (services/discovery.py): the editable ones, plus the OpenAlex id, which isn't editable.
SOURCE_FIELDS = UPDATABLE_FIELDS | {"openalex_id"}
MAX_SEARCH_TERMS = 10
# ORDER BY for each sort the API offers. id breaks ties, so paging is stable.
SORTS: dict[str, tuple[ColumnElement, ...]] = {
    "newest": (Paper.created_at.desc(), Paper.id.desc()),
    "oldest": (Paper.created_at.asc(), Paper.id.asc()),
    "title": (func.lower(Paper.title).asc(), Paper.id.asc()),
    "title_desc": (func.lower(Paper.title).desc(), Paper.id.desc()),
}
MULTIPART_FILENAME_ESCAPES = {"%22": '"', "%0D": "\r", "%0A": "\n"}


# --- reading ------------------------------------------------------------------


def list_papers(
    db: Session,
    owner_id: uuid.UUID,
    *,
    workspace_id: uuid.UUID | None = None,
    status: str | None = None,
    query: str | None = None,
    sort: str = "newest",
    limit: int,
    offset: int,
) -> tuple[Sequence[Paper], int]:
    """One page of the user's papers matching every given filter, plus how many match.

    workspace_id  only papers linked to that workspace (it must be the user's: 404 otherwise)
    status        only papers whose PDF is in that processing state
    query         metadata search: every word must appear (case-insensitive) in the
                  title, authors, abstract, venue, DOI or arXiv id
    sort          one of SORTS

    Every condition starts from `owner_id`, so no filter can reach another user's rows.
    """
    conditions: list[ColumnElement[bool]] = [Paper.owner_id == owner_id]
    if workspace_id is not None:
        get_workspace(db, owner_id, workspace_id)
        linked = select(workspace_papers.c.paper_id).where(workspace_papers.c.workspace_id == workspace_id)
        conditions.append(Paper.id.in_(linked))
    if status is not None:
        conditions.append(Paper.id.in_(select(PaperFile.paper_id).where(PaperFile.processing_status == status)))
    if query:
        conditions.extend(_matches(term) for term in query.split()[:MAX_SEARCH_TERMS])

    total = db.scalar(select(func.count()).select_from(Paper).where(*conditions))
    items = db.scalars(
        select(Paper)
        .where(*conditions)
        # The response includes each paper's file and workspace ids. Without these
        # options SQLAlchemy would load them lazily, two extra queries per paper
        # (the "N+1" problem); selectinload fetches each relationship for the whole
        # page in one query: 3 queries in total for any page size.
        .options(selectinload(Paper.file), selectinload(Paper.workspaces))
        .order_by(*SORTS[sort])
        .limit(limit)
        .offset(offset)
    ).all()
    return items, total


def _matches(term: str) -> ColumnElement[bool]:
    """One search word, matched as a substring of any searchable field.

    ILIKE is a case-insensitive LIKE. The term is a bound *parameter* (never pasted
    into the SQL), and LIKE's own wildcards in it are escaped, so searching for
    "50%" or "a_b" finds those characters instead of matching anything. Authors are
    an array: joined into one string so a name (or part of one) can be found.
    """
    escaped = term.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    pattern = f"%{escaped}%"
    fields = (
        Paper.title,
        func.array_to_string(Paper.authors, " "),
        Paper.abstract,
        Paper.venue,
        Paper.doi,
        Paper.arxiv_id,
    )
    return or_(*(field.ilike(pattern, escape="\\") for field in fields))


def get_paper(db: Session, owner_id: uuid.UUID, paper_id: uuid.UUID) -> Paper:
    paper = db.scalars(select(Paper).where(Paper.id == paper_id, Paper.owner_id == owner_id)).one_or_none()
    if paper is None:
        raise NotFoundError("Paper not found")
    return paper


def update_paper(db: Session, owner_id: uuid.UUID, paper_id: uuid.UUID, changes: Mapping[str, object]) -> Paper:
    """Apply a partial update; every field sent becomes the user's (see PaperUpdate).

    DOI and arXiv id are unique per user: the database constraint decides (no
    check-then-write race), and a clash becomes a ConflictError naming the field.
    """
    unknown = changes.keys() - UPDATABLE_FIELDS
    if unknown:
        raise ValueError(f"Not updatable: {sorted(unknown)}")  # a programming error, not a client error

    paper = get_paper(db, owner_id, paper_id)
    if not changes:
        return paper
    for field, value in changes.items():
        setattr(paper, field, value)
    # A new dict (not an in-place edit), so SQLAlchemy sees the JSONB column change.
    paper.metadata_sources = {**(paper.metadata_sources or {}), **{field: "user" for field in changes}}
    try:
        db.commit()
    except IntegrityError as error:
        db.rollback()
        label = UNIQUE_CONSTRAINTS.get(getattr(error.orig.diag, "constraint_name", None) or "")
        if label:
            raise ConflictError(f"Another paper in your Library already has this {label}") from error
        raise
    db.refresh(paper)
    return paper


def delete_paper(db: Session, storage: LocalFileStorage, owner_id: uuid.UUID, paper_id: uuid.UUID) -> None:
    """Delete a paper: its row, and with it (ON DELETE CASCADE) its file record, its
    extracted pages and its workspace links; then the stored PDF.

    Database first, file second. If the commit fails, nothing is lost: the paper and
    its file are still there. If deleting the file fails after the commit (a disk
    error, or Windows refusing to delete a file that extraction has open), the paper
    is still gone for the user and the file is logged as orphaned for the deferred
    sweep. The other order could leave a paper pointing at a file that no longer
    exists. A background extraction still running for it finds its lease gone and
    saves nothing (paper_processing).
    """
    paper = get_paper(db, owner_id, paper_id)
    storage_key = paper.file.storage_key if paper.file else None
    db.delete(paper)
    db.commit()
    if storage_key:
        _discard(storage, storage_key)


def link_workspace(db: Session, owner_id: uuid.UUID, paper_id: uuid.UUID, workspace_id: uuid.UUID) -> Paper:
    """Add the paper to the workspace. Idempotent: linking twice is not an error.

    Both must be the user's (404 otherwise). INSERT … ON CONFLICT DO NOTHING lets the
    composite primary key absorb a duplicate, even from two concurrent requests.
    """
    paper = get_paper(db, owner_id, paper_id)
    get_workspace(db, owner_id, workspace_id)
    db.execute(insert(workspace_papers).values(workspace_id=workspace_id, paper_id=paper_id).on_conflict_do_nothing())
    db.commit()
    db.refresh(paper, attribute_names=["workspaces"])
    return paper


def unlink_workspace(db: Session, owner_id: uuid.UUID, paper_id: uuid.UUID, workspace_id: uuid.UUID) -> Paper:
    """Remove the paper from the workspace (the paper stays in the Library). Idempotent."""
    paper = get_paper(db, owner_id, paper_id)
    get_workspace(db, owner_id, workspace_id)
    db.execute(
        delete(workspace_papers).where(
            workspace_papers.c.workspace_id == workspace_id, workspace_papers.c.paper_id == paper_id
        )
    )
    db.commit()
    db.refresh(paper, attribute_names=["workspaces"])
    return paper


def get_paper_file(
    db: Session, storage: LocalFileStorage, owner_id: uuid.UUID, paper_id: uuid.UUID
) -> tuple[PaperFile, Path]:
    """The file record and the path of its bytes, for the user's own paper only.

    Returning a local Path suits local storage (the route streams it with Range
    support). Object storage would return a stream or a short-lived signed URL here.
    """
    paper = get_paper(db, owner_id, paper_id)
    if paper.file is None:
        raise NotFoundError("This paper has no PDF")
    path = storage.path_of(paper.file.storage_key)
    if not path.is_file():
        # The row says the file exists but the disk disagrees: an operational fault,
        # not the client's mistake. Log the details, tell the client only that it failed.
        logger.error("Stored file missing for paper %s (key %s)", paper.id, paper.file.storage_key)
        raise StorageError("The stored file is unavailable")
    return paper.file, path


# --- uploading ----------------------------------------------------------------


def upload_pdf(
    db: Session,
    storage: LocalFileStorage,
    owner_id: uuid.UUID,
    *,
    source: BinaryIO,
    filename: str | None,
    content_type: str | None,
    max_bytes: int,
    title: str | None = None,
    workspace_id: uuid.UUID | None = None,
    metadata: Mapping[str, object] | None = None,
    metadata_source: str | None = None,
) -> Paper:
    """Store an uploaded PDF as a new paper in the user's Library (and link it to a workspace).

    `title` defaults to one derived from the filename; extraction may improve it later.
    `metadata` (with `metadata_source`, e.g. "arxiv") is a research source's record of
    the paper, for a PDF saved from Discovery: those fields are recorded as the source's,
    so extraction never replaces them (it still fills the ones the record left empty).
    Raises UnsupportedFileTypeError, FileTooLargeError, InvalidFileError, NotFoundError
    (unknown workspace), ConflictError (same PDF, DOI, arXiv or OpenAlex id already in
    the Library) or StorageError.
    """
    original_filename = clean_filename(filename)
    _check_declared_type(original_filename, content_type)
    # Resolve the workspace before writing any bytes: a bad id costs nothing.
    workspace = get_workspace(db, owner_id, workspace_id) if workspace_id is not None else None

    try:
        stored = storage.save_new(_pdf_chunks(source, max_bytes), folder=STORAGE_FOLDER, suffix=".pdf")
    except OSError as error:
        logger.exception("Could not write an uploaded PDF to storage")
        raise StorageError("The file could not be stored. Try again later.") from error

    try:
        existing = _find_duplicate(db, owner_id, stored.sha256)
        if existing is not None:
            raise ConflictError(f"This PDF is already in your Library as {existing.title!r}")

        if metadata:
            paper = _paper_from_record(owner_id, metadata, metadata_source)
        else:
            paper = Paper(
                owner_id=owner_id,
                title=title or title_from_filename(original_filename),
                # Provenance: text extraction may later replace a filename-derived title,
                # but never one the user typed (services/paper_processing.py).
                metadata_sources={"title": "user" if title else "filename"},
            )
        paper.file = PaperFile(
            owner_id=owner_id,
            storage_key=stored.key,
            original_filename=original_filename,
            content_type=PDF_MEDIA_TYPE,  # what we verified, not what the client declared
            size_bytes=stored.size_bytes,
            sha256=stored.sha256,
        )
        if workspace is not None:
            paper.workspaces.append(workspace)
        db.add(paper)
        db.commit()
    except IntegrityError as error:
        # The pre-check above can race with an identical upload in another request;
        # the unique constraint can't. Either way the new file must go.
        db.rollback()
        _discard(storage, stored.key)
        constraint = getattr(error.orig.diag, "constraint_name", None) or ""
        if constraint == DUPLICATE_CONSTRAINT:
            raise ConflictError("This PDF is already in your Library") from error
        if constraint in UNIQUE_CONSTRAINTS:
            raise ConflictError(f"A paper with this {UNIQUE_CONSTRAINTS[constraint]} is already in your Library") from error
        raise
    except BaseException:
        db.rollback()
        _discard(storage, stored.key)
        raise

    db.refresh(paper)  # timestamps were set by the database
    return paper


def create_paper(
    db: Session,
    owner_id: uuid.UUID,
    metadata: Mapping[str, object],
    *,
    metadata_source: str,
    workspace_id: uuid.UUID | None = None,
) -> Paper:
    """Add a paper without a PDF, from a research source's record (services/discovery.py).

    Raises NotFoundError (unknown workspace) or ConflictError (its DOI, arXiv id or
    OpenAlex id is already in the Library: the unique constraints decide, no race).
    """
    workspace = get_workspace(db, owner_id, workspace_id) if workspace_id is not None else None
    paper = _paper_from_record(owner_id, metadata, metadata_source)
    if workspace is not None:
        paper.workspaces.append(workspace)
    db.add(paper)
    try:
        db.commit()
    except IntegrityError as error:
        db.rollback()
        label = UNIQUE_CONSTRAINTS.get(getattr(error.orig.diag, "constraint_name", None) or "")
        if label:
            raise ConflictError(f"A paper with this {label} is already in your Library") from error
        raise
    db.refresh(paper)
    return paper


def _paper_from_record(owner_id: uuid.UUID, metadata: Mapping[str, object], source: str | None) -> Paper:
    """A new Paper from a source's record: only the fields it gave, each recorded as the source's."""
    unknown = metadata.keys() - SOURCE_FIELDS
    if unknown or not source:
        raise ValueError(f"Not a source record: {sorted(unknown)} / {source!r}")  # a programming error
    present = {field: value for field, value in metadata.items() if value not in (None, "", [])}
    if "title" not in present:
        raise ValueError("A source record needs a title")
    return Paper(
        owner_id=owner_id,
        **present,
        # openalex_id is an identifier, not a bibliographic field: no provenance entry.
        metadata_sources={field: source for field in present if field != "openalex_id"},
    )


def clean_filename(raw: str | None) -> str:
    """The client's filename made safe to store and show. Never used as a path.

    Browsers send only the base name, but other clients may send "C:\\Users\\x\\a.pdf"
    or "../../a.pdf": keep the last component only. Control characters (newlines in a
    header, NUL, bidi overrides that disguise "pdf.exe" as "exe.pdf") are removed.
    """
    name = (raw or "").replace("\\", "/").rsplit("/", 1)[-1]
    # Browsers escape exactly three characters in a multipart filename (WHATWG HTML
    # spec): '"' → %22, CR → %0D, LF → %0A. Undo those, and nothing else.
    for escaped, char in MULTIPART_FILENAME_ESCAPES.items():
        name = name.replace(escaped, char).replace(escaped.lower(), char)
    name = unicodedata.normalize("NFC", name)
    name = "".join(ch for ch in name if not unicodedata.category(ch).startswith("C")).strip()
    if len(name) > MAX_FILENAME_LENGTH:
        suffix = PurePosixPath(name).suffix[:16]
        name = name[: MAX_FILENAME_LENGTH - len(suffix)] + suffix
    return name


def title_from_filename(filename: str) -> str:
    """A provisional title: "attention_is_all_you_need.pdf" → "attention is all you need"."""
    stem = filename[: -len(".pdf")] if _has_pdf_extension(filename) else PurePosixPath(filename).stem
    stem = stem.replace("_", " ")
    title = " ".join(stem.split())[:MAX_DERIVED_TITLE_LENGTH]
    return title or UNTITLED


def _check_declared_type(filename: str, content_type: str | None) -> None:
    if not _has_pdf_extension(filename):
        raise UnsupportedFileTypeError("Only PDF files can be uploaded (the file name must end in .pdf)")
    # "application/pdf; charset=binary" → "application/pdf"
    media_type = (content_type or "").split(";", 1)[0].strip().lower()
    if media_type and media_type not in ACCEPTED_DECLARED_TYPES:
        raise UnsupportedFileTypeError(f"Only PDF files can be uploaded (received {media_type})")


def _has_pdf_extension(filename: str) -> bool:
    # Not PurePath.suffix: pathlib treats ".pdf" as a dotfile with no suffix.
    return filename.lower().endswith(".pdf")


def _pdf_chunks(source: BinaryIO, max_bytes: int) -> Iterator[bytes]:
    """Yield the upload in chunks, checking its content and size as it streams.

    Raising here (inside the storage write loop) makes storage delete the partial
    file, so a rejected upload never stays on disk.
    """
    chunk = source.read(CHUNK_SIZE)
    if not chunk:
        raise InvalidFileError("The file is empty")
    if not chunk.startswith(PDF_SIGNATURE):
        raise UnsupportedFileTypeError("The file is not a PDF (its content doesn't start with a PDF header)")
    total = 0
    while chunk:
        total += len(chunk)
        if total > max_bytes:
            raise FileTooLargeError(f"The file is larger than the {_readable_size(max_bytes)} limit")
        yield chunk
        chunk = source.read(CHUNK_SIZE)


def _find_duplicate(db: Session, owner_id: uuid.UUID, sha256: str) -> Paper | None:
    """The user's paper whose file has these exact bytes, if any (for a helpful 409 message)."""
    return db.scalars(
        select(Paper).join(PaperFile).where(PaperFile.owner_id == owner_id, PaperFile.sha256 == sha256)
    ).one_or_none()


def _discard(storage: LocalFileStorage, key: str) -> None:
    """Best-effort cleanup that must not hide the error being handled."""
    try:
        storage.delete(key)
    except OSError:
        logger.exception("Could not delete stored file %s; it is now orphaned", key)


def _readable_size(size: int) -> str:
    if size >= 1024 * 1024:
        return f"{size / (1024 * 1024):g} MB"
    return f"{size / 1024:g} KB"
