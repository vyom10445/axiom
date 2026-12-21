"""Paper service: upload validation, storage/database consistency, ownership, filename handling."""

import io
import uuid
from pathlib import Path

import pytest
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import Paper, PaperFile
from app.services import papers as paper_service
from app.services import users as user_service
from app.services import workspaces as workspace_service
from app.services.errors import (
    ConflictError,
    FileTooLargeError,
    InvalidFileError,
    NotFoundError,
    StorageError,
    UnsupportedFileTypeError,
)
from app.storage import LocalFileStorage
from tests.fakes import make_pdf

MAX = 1024 * 1024


@pytest.fixture
def storage(tmp_path: Path) -> LocalFileStorage:
    return LocalFileStorage(tmp_path / "storage")


@pytest.fixture
def owner_id(db_session: Session) -> uuid.UUID:
    return user_service.ensure_user(db_session, "ada@example.org", "ada").id


def upload(db: Session, storage: LocalFileStorage, owner_id: uuid.UUID, data: bytes | None = None, **overrides):
    arguments = {
        "source": io.BytesIO(make_pdf() if data is None else data),
        "filename": "attention_is_all_you_need.pdf",
        "content_type": "application/pdf",
        "max_bytes": MAX,
    }
    return paper_service.upload_pdf(db, storage, owner_id, **(arguments | overrides))


def stored_files(storage: LocalFileStorage) -> list[Path]:
    folder = storage.root / "pdfs"
    return sorted(folder.iterdir()) if folder.exists() else []


def row_count(db: Session, model: type, owner_id: uuid.UUID) -> int:
    """Rows of `model` owned by this test's user. Scoped, so data already in the dev database can't interfere."""
    return db.scalar(select(func.count()).select_from(model).where(model.owner_id == owner_id))


# --- pure helpers (no database) -----------------------------------------------


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("paper.pdf", "paper.pdf"),
        ("C:\\Users\\ada\\Desktop\\paper.pdf", "paper.pdf"),  # Windows path from some clients
        ("../../app/main.pdf", "main.pdf"),  # traversal attempt: only the last component
        ("evil\r\nX-Injected: 1.pdf", "evilX-Injected: 1.pdf"),  # header injection characters removed
        ("invoice\u202efdp.exe", "invoicefdp.exe"),  # right-to-left override removed
        ("  spaced.pdf  ", "spaced.pdf"),
        ('R%C3%A9sum%C3%A9 %22final%22.pdf', 'R%C3%A9sum%C3%A9 "final".pdf'),  # only the 3 browser escapes are decoded
        ("a%0D%0AInjected.pdf", "aInjected.pdf"),  # escaped CR/LF decoded, then removed
        (None, ""),
    ],
)
def test_clean_filename(raw: str | None, expected: str) -> None:
    assert paper_service.clean_filename(raw) == expected


def test_readable_size() -> None:
    assert paper_service._readable_size(64 * 1024) == "64 KB"
    assert paper_service._readable_size(50 * 1024 * 1024) == "50 MB"


def test_clean_filename_keeps_the_extension_when_truncating() -> None:
    name = paper_service.clean_filename("a" * 400 + ".pdf")
    assert len(name) == 255 and name.endswith(".pdf")


@pytest.mark.parametrize(
    ("filename", "title"),
    [("attention_is_all_you_need.pdf", "attention is all you need"), ("GPT-4  report.pdf", "GPT-4 report"), (".pdf", "Untitled paper")],
)
def test_title_from_filename(filename: str, title: str) -> None:
    assert paper_service.title_from_filename(filename) == title


# --- successful upload ----------------------------------------------------------


@pytest.mark.db
def test_upload_stores_the_file_and_records_it(db_session: Session, storage: LocalFileStorage, owner_id: uuid.UUID) -> None:
    data = make_pdf("stored")

    paper = upload(db_session, storage, owner_id, data)

    assert paper.title == "attention is all you need"
    assert paper.owner_id == owner_id
    assert paper.file.original_filename == "attention_is_all_you_need.pdf"
    assert paper.file.content_type == "application/pdf"
    assert paper.file.size_bytes == len(data)
    assert paper.file.owner_id == owner_id
    [path] = stored_files(storage)
    assert path.read_bytes() == data  # stored byte for byte
    assert storage.path_of(paper.file.storage_key) == path
    assert "attention" not in paper.file.storage_key  # the client's name plays no part in the path


@pytest.mark.db
def test_explicit_title_wins(db_session: Session, storage: LocalFileStorage, owner_id: uuid.UUID) -> None:
    assert upload(db_session, storage, owner_id, title="Attention Is All You Need").title == "Attention Is All You Need"


@pytest.mark.db
def test_declared_octet_stream_is_accepted_when_the_content_is_pdf(
    db_session: Session, storage: LocalFileStorage, owner_id: uuid.UUID
) -> None:
    assert upload(db_session, storage, owner_id, content_type="application/octet-stream").file is not None


@pytest.mark.db
def test_upload_links_the_paper_to_a_workspace(db_session: Session, storage: LocalFileStorage, owner_id: uuid.UUID) -> None:
    workspace = workspace_service.create_workspace(db_session, owner_id, name="Thesis", description=None)

    paper = upload(db_session, storage, owner_id, workspace_id=workspace.id)

    assert paper.workspace_ids == [workspace.id]


# --- rejected uploads leave nothing behind ---------------------------------------


@pytest.mark.parametrize(
    ("overrides", "error"),
    [
        ({"filename": "paper.txt"}, UnsupportedFileTypeError),
        ({"filename": "paper"}, UnsupportedFileTypeError),
        ({"filename": "paper.pdf.exe"}, UnsupportedFileTypeError),
        ({"content_type": "image/png"}, UnsupportedFileTypeError),
        ({"content_type": "text/html; charset=utf-8"}, UnsupportedFileTypeError),
        ({"source": io.BytesIO(b"<html><script>alert(1)</script></html>")}, UnsupportedFileTypeError),
        ({"source": io.BytesIO(b"MZ\x90\x00 renamed executable")}, UnsupportedFileTypeError),
        ({"source": io.BytesIO(b"")}, InvalidFileError),
        ({"source": io.BytesIO(make_pdf(padding=4096)), "max_bytes": 4096}, FileTooLargeError),
    ],
)
@pytest.mark.db
def test_invalid_uploads_are_rejected_without_a_trace(
    db_session: Session, storage: LocalFileStorage, owner_id: uuid.UUID, overrides: dict, error: type
) -> None:
    with pytest.raises(error):
        upload(db_session, storage, owner_id, **overrides)

    assert stored_files(storage) == []
    assert row_count(db_session, Paper, owner_id) == 0 and row_count(db_session, PaperFile, owner_id) == 0


@pytest.mark.db
def test_a_file_spanning_several_chunks_is_size_checked_as_it_streams(
    db_session: Session, storage: LocalFileStorage, owner_id: uuid.UUID, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(paper_service, "CHUNK_SIZE", 256)  # force many small chunks
    data = make_pdf(padding=5000)

    with pytest.raises(FileTooLargeError):
        upload(db_session, storage, owner_id, data, max_bytes=len(data) - 1)
    assert stored_files(storage) == []

    assert upload(db_session, storage, owner_id, data, max_bytes=len(data)).file.size_bytes == len(data)  # exactly at the limit


@pytest.mark.db
def test_unknown_workspace_is_404_before_anything_is_written(
    db_session: Session, storage: LocalFileStorage, owner_id: uuid.UUID
) -> None:
    with pytest.raises(NotFoundError):
        upload(db_session, storage, owner_id, workspace_id=uuid.uuid7())
    assert stored_files(storage) == []


@pytest.mark.db
def test_another_users_workspace_is_404(db_session: Session, storage: LocalFileStorage, owner_id: uuid.UUID) -> None:
    alan = user_service.ensure_user(db_session, "alan@example.org", "alan")
    alans_workspace = workspace_service.create_workspace(db_session, alan.id, name="Alan's", description=None)

    with pytest.raises(NotFoundError):
        upload(db_session, storage, owner_id, workspace_id=alans_workspace.id)


# --- duplicates -------------------------------------------------------------------


@pytest.mark.db
def test_the_same_pdf_twice_is_a_conflict_and_keeps_one_file(
    db_session: Session, storage: LocalFileStorage, owner_id: uuid.UUID
) -> None:
    upload(db_session, storage, owner_id, make_pdf("twice"), title="First copy")

    with pytest.raises(ConflictError, match="already in your Library as 'First copy'"):
        upload(db_session, storage, owner_id, make_pdf("twice"), filename="renamed.pdf")

    assert len(stored_files(storage)) == 1
    assert row_count(db_session, PaperFile, owner_id) == 1


@pytest.mark.db
def test_a_racing_duplicate_is_caught_by_the_constraint(
    db_session: Session, storage: LocalFileStorage, owner_id: uuid.UUID, monkeypatch: pytest.MonkeyPatch
) -> None:
    upload(db_session, storage, owner_id, make_pdf("race"))
    # Simulate a concurrent request: its pre-check ran before the first upload committed.
    monkeypatch.setattr(paper_service, "_find_duplicate", lambda *args: None)

    with pytest.raises(ConflictError):
        upload(db_session, storage, owner_id, make_pdf("race"))

    assert len(stored_files(storage)) == 1


@pytest.mark.db
def test_two_users_may_upload_the_same_pdf(db_session: Session, storage: LocalFileStorage, owner_id: uuid.UUID) -> None:
    alan = user_service.ensure_user(db_session, "alan@example.org", "alan")

    upload(db_session, storage, owner_id, make_pdf("shared"))
    upload(db_session, storage, alan.id, make_pdf("shared"))

    assert len(stored_files(storage)) == 2  # separate copies: deleting one never affects the other


# --- failures after the file was written -------------------------------------------


@pytest.mark.db
def test_a_failed_commit_removes_the_stored_file(
    db_session: Session, storage: LocalFileStorage, owner_id: uuid.UUID, monkeypatch: pytest.MonkeyPatch
) -> None:
    def broken_commit() -> None:
        raise RuntimeError("database went away (simulated)")

    monkeypatch.setattr(db_session, "commit", broken_commit)

    with pytest.raises(RuntimeError):
        upload(db_session, storage, owner_id)
    assert stored_files(storage) == []


@pytest.mark.db
def test_a_disk_failure_becomes_a_storage_error(
    db_session: Session, storage: LocalFileStorage, owner_id: uuid.UUID, monkeypatch: pytest.MonkeyPatch
) -> None:
    def disk_full(*args, **kwargs):
        raise OSError(28, "No space left on device")

    monkeypatch.setattr(storage, "save_new", disk_full)

    with pytest.raises(StorageError) as caught:
        upload(db_session, storage, owner_id)
    assert "space" not in caught.value.message  # OS details stay in the log


# --- reading ---------------------------------------------------------------------


@pytest.mark.db
def test_get_paper_file_returns_the_path(db_session: Session, storage: LocalFileStorage, owner_id: uuid.UUID) -> None:
    paper = upload(db_session, storage, owner_id, make_pdf("read me"))

    paper_file, path = paper_service.get_paper_file(db_session, storage, owner_id, paper.id)

    assert paper_file.id == paper.file.id and path.read_bytes() == make_pdf("read me")


@pytest.mark.db
def test_get_paper_file_is_404_for_other_users_and_paperless_records(
    db_session: Session, storage: LocalFileStorage, owner_id: uuid.UUID
) -> None:
    paper = upload(db_session, storage, owner_id)
    alan = user_service.ensure_user(db_session, "alan@example.org", "alan")
    bare = Paper(owner_id=owner_id, title="Imported by DOI, no PDF")
    db_session.add(bare)
    db_session.commit()

    with pytest.raises(NotFoundError, match="Paper not found"):
        paper_service.get_paper_file(db_session, storage, alan.id, paper.id)
    with pytest.raises(NotFoundError, match="no PDF"):
        paper_service.get_paper_file(db_session, storage, owner_id, bare.id)


@pytest.mark.db
def test_a_missing_file_on_disk_is_a_storage_error(db_session: Session, storage: LocalFileStorage, owner_id: uuid.UUID) -> None:
    paper = upload(db_session, storage, owner_id)
    storage.path_of(paper.file.storage_key).unlink()

    with pytest.raises(StorageError):
        paper_service.get_paper_file(db_session, storage, owner_id, paper.id)
