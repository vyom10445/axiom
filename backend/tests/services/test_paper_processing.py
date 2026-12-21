"""paper_processing: status lifecycle, claims and leases, idempotent retries, metadata provenance."""

import io
import uuid
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from sqlalchemy import func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models import Paper, PaperFile, PaperPage
from app.services import paper_processing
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

    assert paper_processing._save_result(db_session, paper.file.id, old_attempt, result) is False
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
