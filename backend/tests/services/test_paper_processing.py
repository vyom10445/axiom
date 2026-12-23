"""paper_processing: status lifecycle, claims and leases, idempotent retries, metadata provenance."""

import io
import uuid
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from sqlalchemy import delete, func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models import Paper, PaperChunk, PaperFile, PaperPage
from app.services import paper_processing
from app.services.chunking import ChunkingConfig
from app.services import papers as paper_service
from app.services import users as user_service
from app.services.errors import ConflictError, NotFoundError
from app.storage import LocalFileStorage
from tests.fakes import make_pdf, make_research_pdf, make_scanned_pdf

TITLE = "Organizing Research Papers with Layout Signals"


@pytest.fixture
def storage(tmp_path: Path) -> LocalFileStorage:
    return LocalFileStorage(tmp_path / "storage")


@pytest.fixture
def scope(db_session: Session):
    @contextmanager
    def session_scope() -> Iterator[Session]:
        yield db_session

    return session_scope


@pytest.fixture
def owner_id(db_session: Session) -> uuid.UUID:
    return user_service.ensure_user(db_session, "ada@example.org", "ada").id


@pytest.fixture
def upload(db_session: Session, storage: LocalFileStorage, owner_id: uuid.UUID):
    def _upload(data: bytes | None = None, title: str | None = None, filename: str = "draft_v2.pdf") -> Paper:
        return paper_service.upload_pdf(
            db_session,
            storage,
            owner_id,
            source=io.BytesIO(make_research_pdf() if data is None else data),
            filename=filename,
            content_type="application/pdf",
            max_bytes=10 * 1024 * 1024,
            title=title,
        )

    return _upload


def page_count(db: Session, paper: Paper) -> int:
    return db.scalar(select(func.count()).select_from(PaperPage).where(PaperPage.paper_file_id == paper.file.id))


def reload(db: Session, paper: Paper) -> Paper:
    db.expire_all()
    return db.get(Paper, paper.id)


# --- the happy path ------------------------------------------------------------------------


@pytest.mark.db
def test_upload_starts_as_uploaded_with_title_provenance(upload) -> None:
    paper = upload()
    assert paper.file.processing_status == "uploaded" and paper.file.processing_attempts == 0
    assert paper.metadata_sources == {"title": "filename"}
    assert upload(make_research_pdf(title="Another Paper on Things"), title="Typed by me").metadata_sources == {"title": "user"}


@pytest.mark.db
def test_extraction_completes_and_stores_pages_and_metadata(db_session: Session, scope, storage, upload) -> None:
    paper = upload(make_research_pdf(body_pages=2, arxiv_stamp="arXiv:2401.01234v1 [cs.DL] 3 Jan 2024"))

    assert paper_processing.run_extraction(scope, storage, paper.file.id) == "completed"

    paper = reload(db_session, paper)
    file = paper.file
    assert (file.processing_status, file.processing_attempts, file.page_count) == ("completed", 1, 2)
    assert file.processing_started_at is not None and file.processed_at is not None
    assert file.processing_error_code is None
    assert page_count(db_session, paper) == 2
    assert file.extracted_metadata["title"]["value"] == TITLE
    # Applied to the paper: title (replacing the filename one), abstract, arXiv id.
    assert paper.title == TITLE
    assert paper.abstract.startswith("Large collections")
    assert paper.arxiv_id == "2401.01234"
    assert paper.metadata_sources == {"title": "pdf_layout", "abstract": "pdf_text", "arxiv_id": "pdf_text"}
    # Layout authors are low confidence: kept as a candidate, not applied.
    assert paper.authors == [] and file.extracted_metadata["authors"]["confidence"] == "low"


@pytest.mark.db
def test_a_users_title_is_never_replaced(db_session: Session, scope, storage, upload) -> None:
    paper = upload(title="My Own Title")
    paper_processing.run_extraction(scope, storage, paper.file.id)

    paper = reload(db_session, paper)
    assert paper.title == "My Own Title" and paper.metadata_sources["title"] == "user"
    assert paper.file.extracted_metadata["title"]["value"] == TITLE  # still recorded as detected


@pytest.mark.db
def test_medium_confidence_authors_from_metadata_are_applied(db_session: Session, scope, storage, upload) -> None:
    paper = upload(make_research_pdf(metadata={"author": "Ada Lovelace; Charles Babbage"}))
    paper_processing.run_extraction(scope, storage, paper.file.id)
    paper = reload(db_session, paper)
    assert paper.authors == ["Ada Lovelace", "Charles Babbage"] and paper.metadata_sources["authors"] == "pdf_metadata"


@pytest.mark.db
def test_a_detected_doi_already_in_the_library_is_not_applied(db_session: Session, scope, storage, upload, owner_id) -> None:
    db_session.add(Paper(owner_id=owner_id, title="Imported earlier", doi="10.1234/example.5678"))
    db_session.commit()
    paper = upload(make_research_pdf(extra_first_page_lines=("doi:10.1234/example.5678",)))

    assert paper_processing.run_extraction(scope, storage, paper.file.id) == "completed"  # no constraint crash

    paper = reload(db_session, paper)
    assert paper.doi is None
    assert any("already belongs to 'Imported earlier'" in w for w in paper.file.extracted_metadata["warnings"])


# --- retries are idempotent -------------------------------------------------------------------


@pytest.mark.db
def test_rerunning_replaces_pages_instead_of_duplicating_them(db_session: Session, scope, storage, upload) -> None:
    paper = upload(make_research_pdf(body_pages=3))
    paper_processing.run_extraction(scope, storage, paper.file.id)
    paper_processing.request_extraction(db_session, paper.owner_id, paper.id)
    paper_processing.run_extraction(scope, storage, paper.file.id)

    paper = reload(db_session, paper)
    assert page_count(db_session, paper) == 3
    assert (paper.file.processing_status, paper.file.processing_attempts) == ("completed", 2)


@pytest.mark.db
def test_rerunning_updates_values_extraction_set_but_not_user_edits(db_session: Session, scope, storage, upload) -> None:
    paper = upload()
    paper_processing.run_extraction(scope, storage, paper.file.id)
    paper = reload(db_session, paper)
    # The user corrects the abstract (a future PATCH endpoint would record "user").
    paper.abstract, paper.metadata_sources = "My corrected abstract.", {**paper.metadata_sources, "abstract": "user"}
    db_session.commit()

    paper_processing.run_extraction(scope, storage, paper.file.id)

    paper = reload(db_session, paper)
    assert paper.abstract == "My corrected abstract." and paper.title == TITLE


@pytest.mark.db
def test_duplicate_pages_are_impossible(db_session: Session, scope, storage, upload) -> None:
    paper = upload()
    paper_processing.run_extraction(scope, storage, paper.file.id)
    db_session.add(PaperPage(paper_file_id=paper.file.id, page_number=1, text="again"))
    with pytest.raises(IntegrityError):
        db_session.flush()
    db_session.rollback()


# --- claims and leases --------------------------------------------------------------------------


@pytest.mark.db
def test_a_running_extraction_is_not_started_twice(db_session: Session, scope, storage, upload) -> None:
    paper = upload()
    assert paper_processing._claim(db_session, paper.file.id) is not None  # first run holds the claim

    assert paper_processing.run_extraction(scope, storage, paper.file.id) is None
    with pytest.raises(ConflictError, match="already running"):
        paper_processing.request_extraction(db_session, paper.owner_id, paper.id)


@pytest.mark.db
def test_a_stale_claim_can_be_taken_over(db_session: Session, scope, storage, upload) -> None:
    paper = upload()
    paper_processing._claim(db_session, paper.file.id)
    long_ago = datetime.now(UTC) - timedelta(hours=1)
    db_session.execute(update(PaperFile).where(PaperFile.id == paper.file.id).values(processing_started_at=long_ago))
    db_session.commit()

    assert paper_processing.run_extraction(scope, storage, paper.file.id) == "completed"


@pytest.mark.db
def test_a_run_that_lost_its_lease_cannot_save(db_session: Session, storage, upload) -> None:
    paper = upload()
    old_attempt, _ = paper_processing._claim(db_session, paper.file.id)
    # Meanwhile the claim went stale and a newer run took over (attempt + 1).
    db_session.execute(
        update(PaperFile).where(PaperFile.id == paper.file.id).values(processing_attempts=old_attempt + 1)
    )
    db_session.commit()
    result = paper_processing.extract_pdf(storage.path_of(paper.file.storage_key))

    assert paper_processing._save_result(db_session, paper.file.id, old_attempt, result, ChunkingConfig()) is False
    assert page_count(db_session, reload(db_session, paper)) == 0


# --- failures ------------------------------------------------------------------------------


@pytest.mark.db
def test_a_scanned_pdf_fails_with_a_reason(db_session: Session, scope, storage, upload) -> None:
    paper = upload(make_scanned_pdf())

    assert paper_processing.run_extraction(scope, storage, paper.file.id) == "failed"

    file = reload(db_session, paper).file
    assert (file.processing_status, file.processing_error_code) == ("failed", "no_text_layer")
    assert "OCR" in file.processing_error and file.extracted_metadata is None


@pytest.mark.db
def test_a_missing_file_fails_as_file_missing(db_session: Session, scope, storage, upload) -> None:
    paper = upload()
    storage.path_of(paper.file.storage_key).unlink()
    paper_processing.run_extraction(scope, storage, paper.file.id)
    assert reload(db_session, paper).file.processing_error_code == "file_missing"


@pytest.mark.db
def test_an_unexpected_crash_is_recorded_without_details(
    db_session: Session, scope, storage, upload, monkeypatch: pytest.MonkeyPatch
) -> None:
    paper = upload()

    def crash(path):
        raise ValueError("secret internal detail")

    monkeypatch.setattr(paper_processing, "extract_pdf", crash)
    assert paper_processing.run_extraction(scope, storage, paper.file.id) == "failed"

    file = reload(db_session, paper).file
    assert file.processing_error_code == "internal_error" and "secret" not in file.processing_error


@pytest.mark.db
def test_a_failed_retry_clears_the_earlier_result(db_session: Session, scope, storage, upload) -> None:
    paper = upload()
    paper_processing.run_extraction(scope, storage, paper.file.id)
    storage.path_of(paper.file.storage_key).unlink()
    paper_processing.request_extraction(db_session, paper.owner_id, paper.id)
    paper_processing.run_extraction(scope, storage, paper.file.id)

    paper = reload(db_session, paper)
    assert paper.file.processing_status == "failed" and page_count(db_session, paper) == 0
    assert paper.title == TITLE  # values already applied to the paper stay


@pytest.mark.db
def test_the_database_enforces_status_and_error_consistency(db_session: Session, upload) -> None:
    paper = upload()
    for values in ({"processing_status": "banana"}, {"processing_status": "failed"}, {"processing_error_code": "x"}):
        with pytest.raises(IntegrityError):
            db_session.execute(update(PaperFile).where(PaperFile.id == paper.file.id).values(**values))
            db_session.flush()
        db_session.rollback()


# --- reading text ----------------------------------------------------------------------------


@pytest.mark.db
def test_text_is_available_only_when_completed(db_session: Session, scope, storage, upload, owner_id) -> None:
    paper = upload(make_research_pdf(body_pages=2))
    with pytest.raises(ConflictError, match="hasn't run yet"):
        paper_processing.get_paper_text(db_session, owner_id, paper.id)

    paper_processing.run_extraction(scope, storage, paper.file.id)
    _, pages = paper_processing.get_paper_text(db_session, owner_id, paper.id)

    assert [page.page_number for page in pages] == [1, 2]


@pytest.mark.db
def test_text_of_a_failed_file_explains_why(db_session: Session, scope, storage, upload, owner_id) -> None:
    paper = upload(make_scanned_pdf())
    paper_processing.run_extraction(scope, storage, paper.file.id)
    with pytest.raises(ConflictError, match="failed: The PDF has no text layer"):
        paper_processing.get_paper_text(db_session, owner_id, paper.id)


@pytest.mark.db
def test_other_users_and_paperless_records_are_404(db_session: Session, upload, owner_id) -> None:
    paper = upload(make_pdf("x"))
    alan = user_service.ensure_user(db_session, "alan@example.org", "alan")
    bare = Paper(owner_id=owner_id, title="No PDF")
    db_session.add(bare)
    db_session.commit()

    for call in (paper_processing.get_paper_text, paper_processing.request_extraction):
        with pytest.raises(NotFoundError):
            call(db_session, alan.id, paper.id)
        with pytest.raises(NotFoundError, match="no PDF"):
            call(db_session, owner_id, bare.id)


# --- chunking (Session 3.2) -------------------------------------------------------------------

SMALL_CHUNKS = ChunkingConfig(chunk_size=40, overlap=8, min_tokens=5)


def chunks_of(db: Session, paper: Paper) -> list[PaperChunk]:
    db.expire_all()
    return list(
        db.scalars(
            select(PaperChunk).where(PaperChunk.paper_file_id == paper.file.id).order_by(PaperChunk.chunk_index)
        ).all()
    )


@pytest.mark.db
def test_extraction_chunks_the_pages_in_the_same_transaction(db_session: Session, scope, storage, upload) -> None:
    paper = upload(make_research_pdf(body_pages=3))

    assert paper_processing.run_extraction(scope, storage, paper.file.id, SMALL_CHUNKS) == "completed"

    chunks = chunks_of(db_session, paper)
    assert len(chunks) >= 3
    assert [c.chunk_index for c in chunks] == list(range(len(chunks)))
    assert all(c.token_count <= SMALL_CHUNKS.chunk_size and c.text.strip() for c in chunks)
    assert {c.start_page for c in chunks} >= {1, 2, 3}  # every page is covered
    assert any(c.section == "Abstract" for c in chunks)
    paper = reload(db_session, paper)
    assert paper.file.chunking == {**SMALL_CHUNKS.describe(), "chunk_count": len(chunks)}
    # Offsets point back into the stored, unchanged page text.
    pages = {p.page_number: p.text for p in db_session.scalars(select(PaperPage).where(PaperPage.paper_file_id == paper.file.id))}
    first = chunks[0]
    if first.start_page == first.end_page:
        assert " ".join(pages[first.start_page][first.start_offset : first.end_offset].split()) == first.text


@pytest.mark.db
def test_retrying_extraction_replaces_chunks_without_duplicates(db_session: Session, scope, storage, upload) -> None:
    paper = upload(make_research_pdf(body_pages=2))
    paper_processing.run_extraction(scope, storage, paper.file.id, SMALL_CHUNKS)
    before = [(c.chunk_index, c.text, c.start_page) for c in chunks_of(db_session, paper)]

    paper_processing.request_extraction(db_session, paper.owner_id, paper.id)
    paper_processing.run_extraction(scope, storage, paper.file.id, SMALL_CHUNKS)

    after = [(c.chunk_index, c.text, c.start_page) for c in chunks_of(db_session, paper)]
    assert after == before  # same pages in, same chunks out, nothing doubled


@pytest.mark.db
def test_a_failed_retry_leaves_no_chunks(db_session: Session, scope, storage, upload) -> None:
    paper = upload(make_research_pdf())
    paper_processing.run_extraction(scope, storage, paper.file.id, SMALL_CHUNKS)
    assert chunks_of(db_session, paper)

    storage.path_of(paper.file.storage_key).write_bytes(b"%PDF-1.7 not really")  # the file goes bad
    paper_processing.request_extraction(db_session, paper.owner_id, paper.id)
    assert paper_processing.run_extraction(scope, storage, paper.file.id, SMALL_CHUNKS) == "failed"

    assert chunks_of(db_session, paper) == []  # deleted with the pages (ON DELETE CASCADE)
    assert reload(db_session, paper).file.chunking is None


@pytest.mark.db
def test_chunks_cannot_point_at_missing_pages(db_session: Session, scope, storage, upload) -> None:
    paper = upload(make_research_pdf())
    paper_processing.run_extraction(scope, storage, paper.file.id, SMALL_CHUNKS)

    db_session.add(
        PaperChunk(
            paper_file_id=paper.file.id, chunk_index=999, text="orphan", token_count=1,
            start_page=40, start_offset=0, end_page=40, end_offset=6,
        )
    )  # fmt: skip
    with pytest.raises(IntegrityError):
        db_session.flush()
    db_session.rollback()


@pytest.mark.db
def test_deleting_a_paper_deletes_its_chunks(db_session: Session, scope, storage, upload, owner_id) -> None:
    paper = upload(make_research_pdf())
    paper_processing.run_extraction(scope, storage, paper.file.id, SMALL_CHUNKS)
    file_id = paper.file.id

    paper_service.delete_paper(db_session, storage, owner_id, paper.id)

    count = db_session.scalar(select(func.count()).select_from(PaperChunk).where(PaperChunk.paper_file_id == file_id))
    assert count == 0


@pytest.mark.db
def test_a_chunking_bug_is_recorded_without_failing_extraction(
    db_session: Session, scope, storage, upload, monkeypatch
) -> None:
    def broken(pages, config):
        raise RuntimeError("bug")

    monkeypatch.setattr(paper_processing, "chunk_pages", broken)
    paper = upload(make_research_pdf())

    assert paper_processing.run_extraction(scope, storage, paper.file.id, SMALL_CHUNKS) == "completed"

    paper = reload(db_session, paper)
    assert paper.file.chunking["error"] and paper.file.chunking["chunk_count"] == 0
    assert page_count(db_session, paper) == 1 and chunks_of(db_session, paper) == []


@pytest.mark.db
def test_rechunk_finds_stale_files_and_rebuilds_them_from_stored_pages(
    db_session: Session, scope, storage, upload
) -> None:
    paper = upload(make_research_pdf(body_pages=3))
    paper_processing.run_extraction(scope, storage, paper.file.id, SMALL_CHUNKS)
    small_count = len(chunks_of(db_session, paper))
    pages_before = db_session.execute(
        select(PaperPage.page_number, PaperPage.text).where(PaperPage.paper_file_id == paper.file.id)
    ).all()
    storage.delete(paper.file.storage_key)  # proves re-chunking never re-reads the PDF

    bigger = ChunkingConfig(chunk_size=400, overlap=0, min_tokens=5)
    assert paper_processing.files_to_rechunk(db_session, SMALL_CHUNKS) == []  # up to date
    assert paper_processing.files_to_rechunk(db_session, bigger) == [paper.file.id]  # other settings

    count = paper_processing.rechunk_file(db_session, paper.file.id, bigger)

    chunks = chunks_of(db_session, paper)
    assert count == len(chunks) and 0 < len(chunks) < small_count  # bigger chunks, fewer of them
    assert reload(db_session, paper).file.chunking == {**bigger.describe(), "chunk_count": count}
    assert paper_processing.files_to_rechunk(db_session, bigger) == []
    pages_after = db_session.execute(
        select(PaperPage.page_number, PaperPage.text).where(PaperPage.paper_file_id == paper.file.id)
    ).all()
    assert pages_after == pages_before  # the extracted source text is untouched


@pytest.mark.db
def test_files_extracted_before_chunking_are_found_and_unfinished_ones_skipped(
    db_session: Session, scope, storage, upload
) -> None:
    done = upload(make_research_pdf())
    paper_processing.run_extraction(scope, storage, done.file.id, SMALL_CHUNKS)
    db_session.execute(update(PaperFile).where(PaperFile.id == done.file.id).values(chunking=None))
    db_session.execute(delete(PaperChunk).where(PaperChunk.paper_file_id == done.file.id))
    db_session.commit()
    pending = upload(make_research_pdf(title="Still Waiting for Its Turn Here"))

    assert paper_processing.files_to_rechunk(db_session, SMALL_CHUNKS) == [done.file.id]
    assert paper_processing.rechunk_file(db_session, pending.file.id, SMALL_CHUNKS) is None
    assert paper_processing.rechunk_file(db_session, done.file.id, SMALL_CHUNKS) > 0
