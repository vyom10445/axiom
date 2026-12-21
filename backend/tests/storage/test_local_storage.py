"""LocalFileStorage: unique names, no overwrites, cleanup on failure, keys can't escape the root."""

import hashlib
import uuid
from pathlib import Path

import pytest

from app.storage import local
from app.storage.local import LocalFileStorage


@pytest.fixture
def storage(tmp_path: Path) -> LocalFileStorage:
    return LocalFileStorage(tmp_path / "storage")


def test_save_new_writes_bytes_and_reports_size_and_hash(storage: LocalFileStorage) -> None:
    stored = storage.save_new([b"hello ", b"world"], folder="pdfs", suffix=".pdf")

    assert stored.key.startswith("pdfs/") and stored.key.endswith(".pdf")
    assert storage.path_of(stored.key).read_bytes() == b"hello world"
    assert stored.size_bytes == 11
    assert stored.sha256 == hashlib.sha256(b"hello world").hexdigest()


def test_every_save_gets_its_own_file(storage: LocalFileStorage) -> None:
    first = storage.save_new([b"same"], folder="pdfs", suffix=".pdf")
    second = storage.save_new([b"same"], folder="pdfs", suffix=".pdf")

    assert first.key != second.key
    assert storage.path_of(first.key).is_file() and storage.path_of(second.key).is_file()


def test_an_existing_file_is_never_overwritten(storage: LocalFileStorage, monkeypatch: pytest.MonkeyPatch) -> None:
    fixed = uuid.UUID("01900000-0000-7000-8000-000000000000")
    monkeypatch.setattr(local.uuid, "uuid7", lambda: fixed)  # force a name collision
    first = storage.save_new([b"original"], folder="pdfs", suffix=".pdf")

    with pytest.raises(FileExistsError):
        storage.save_new([b"intruder"], folder="pdfs", suffix=".pdf")

    assert storage.path_of(first.key).read_bytes() == b"original"


def test_a_failed_write_leaves_no_partial_file(storage: LocalFileStorage) -> None:
    def chunks():
        yield b"part of a file"
        raise RuntimeError("rejected mid-stream")

    with pytest.raises(RuntimeError):
        storage.save_new(chunks(), folder="pdfs", suffix=".pdf")

    assert list((storage.root / "pdfs").iterdir()) == []


@pytest.mark.parametrize("key", ["../escape.pdf", "pdfs/../../escape.pdf", "/etc/passwd", "", "."])
def test_keys_outside_the_root_are_refused(storage: LocalFileStorage, key: str) -> None:
    with pytest.raises(ValueError):
        storage.path_of(key)


def test_delete_is_idempotent(storage: LocalFileStorage) -> None:
    stored = storage.save_new([b"x"], folder="pdfs", suffix=".pdf")

    storage.delete(stored.key)
    storage.delete(stored.key)  # already gone: no error

    assert not storage.path_of(stored.key).exists()
