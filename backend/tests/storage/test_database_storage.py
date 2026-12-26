"""DatabaseFileStorage: the database keeps the files, the disk only holds copies."""

from contextlib import nullcontext
from pathlib import Path

import pytest
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import StoredFilePart
from app.storage import DatabaseFileStorage
from app.storage import database as module

pytestmark = pytest.mark.db


@pytest.fixture
def storage(tmp_path: Path, db_session: Session) -> DatabaseFileStorage:
    return DatabaseFileStorage(tmp_path / "copies", lambda: nullcontext(db_session))


def parts(db: Session, key: str) -> int:
    return db.scalar(select(func.count()).select_from(StoredFilePart).filter_by(key=key))


def lose_the_disk(storage: DatabaseFileStorage) -> None:
    for file in storage.root.rglob("*.pdf"):
        file.unlink()


def test_a_file_survives_losing_the_disk(storage, db_session, monkeypatch) -> None:
    monkeypatch.setattr(module, "PART_BYTES", 4)
    stored = storage.save_new([b"hello ", b"world"], folder="pdfs", suffix=".pdf")
    assert parts(db_session, stored.key) == 3  # 4 + 4 + 3 bytes
    lose_the_disk(storage)

    path = storage.path_of(stored.key)
    assert path.read_bytes() == b"hello world"
    assert [f.name for f in path.parent.iterdir()] == [path.name]  # no half-written copy left


def test_a_copy_that_is_there_is_not_fetched_again(storage, db_session) -> None:
    stored = storage.save_new([b"bytes"], folder="pdfs", suffix=".pdf")
    db_session.execute(StoredFilePart.__table__.delete())
    assert storage.path_of(stored.key).read_bytes() == b"bytes"


def test_an_unknown_key_is_a_path_with_no_file(storage) -> None:
    path = storage.path_of("pdfs/unknown.pdf")
    assert not path.exists() and list(path.parent.iterdir()) == []


@pytest.mark.parametrize("key", ["../outside.pdf", "/etc/passwd", ""])
def test_keys_outside_the_root_are_refused(storage, key) -> None:
    with pytest.raises(ValueError, match="Invalid storage key"):
        storage.path_of(key)


def test_a_refused_file_leaves_nothing(storage, db_session) -> None:
    def too_large():
        yield b"start"
        raise ValueError("too large")

    with pytest.raises(ValueError, match="too large"):
        storage.save_new(too_large(), folder="pdfs", suffix=".pdf")
    assert db_session.scalar(select(func.count()).select_from(StoredFilePart)) == 0
    assert not list(storage.root.rglob("*.pdf"))


def test_a_file_the_database_refuses_leaves_no_copy(tmp_path) -> None:
    def broken_scope():
        raise RuntimeError("no database")

    storage = DatabaseFileStorage(tmp_path, broken_scope)
    with pytest.raises(RuntimeError):
        storage.save_new([b"bytes"], folder="pdfs", suffix=".pdf")
    assert not list(tmp_path.rglob("*.pdf"))


def test_delete_removes_the_file_from_both(storage, db_session) -> None:
    stored = storage.save_new([b"bytes"], folder="pdfs", suffix=".pdf")
    storage.delete(stored.key)
    storage.delete(stored.key)  # already gone: not an error
    assert parts(db_session, stored.key) == 0
    assert not storage.path_of(stored.key).exists()
