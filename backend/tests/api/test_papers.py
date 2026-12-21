"""HTTP contract of /api/v1/papers: multipart upload, validation, limits, ownership, file retrieval."""

import hashlib
import uuid
from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.api.deps import get_storage
from app.api.dev_identity import DEV_USER_HEADER
from app.core.config import get_settings
from app.main import app
from app.storage import LocalFileStorage
from tests.fakes import make_pdf, make_research_pdf, make_scanned_pdf

URL = "/api/v1/papers"
UPLOAD = f"{URL}/upload"
ALAN = {DEV_USER_HEADER: "alan@example.org"}
SMALL_LIMIT = 64 * 1024


@pytest.fixture
def storage(tmp_path: Path) -> LocalFileStorage:
    return LocalFileStorage(tmp_path / "storage")


@pytest.fixture
def api(db_client: TestClient, storage: LocalFileStorage) -> Iterator[TestClient]:
    """db_client (rolled back) + storage in a temp dir + a small per-file limit."""
    settings = get_settings().model_copy(update={"max_upload_bytes": SMALL_LIMIT})
    app.dependency_overrides[get_storage] = lambda: storage
    app.dependency_overrides[get_settings] = lambda: settings
    yield db_client  # db_client clears every override afterwards


def post_pdf(client: TestClient, data: bytes | None = None, name: str = "paper.pdf", mime: str = "application/pdf", **form):
    files = {"file": (name, make_pdf() if data is None else data, mime)}
    return client.post(UPLOAD, files=files, data=form)


def stored_files(storage: LocalFileStorage) -> list[Path]:
    folder = storage.root / "pdfs"
    return list(folder.iterdir()) if folder.exists() else []


# --- upload -----------------------------------------------------------------------


@pytest.mark.db
def test_upload_returns_201_with_location_and_metadata(api: TestClient, storage: LocalFileStorage) -> None:
    data = make_pdf("contract")

    response = post_pdf(api, data, name="deep_learning_survey.pdf")

    assert response.status_code == 201, response.text
    body = response.json()
    assert body["title"] == "deep learning survey"
    assert body["workspace_ids"] == []
    assert body["file"] | {"uploaded_at": None} == {
        "original_filename": "deep_learning_survey.pdf",
        "content_type": "application/pdf",
        "size_bytes": len(data),
        "sha256": hashlib.sha256(data).hexdigest(),
        "uploaded_at": None,
        # The response is sent before the background extraction runs.
        "processing_status": "uploaded",
        "processing_error_code": None,
        "processing_error": None,
        "processing_attempts": 0,
        "processing_started_at": None,
        "processed_at": None,
        "page_count": None,
        "extracted_metadata": None,
    }
    assert body["metadata_sources"] == {"title": "filename"}
    assert "storage_key" not in str(body)  # where the bytes live is never exposed
    assert response.headers["location"].endswith(f"/api/v1/papers/{body['id']}")
    assert len(stored_files(storage)) == 1


@pytest.mark.db
def test_upload_with_title_and_workspace(api: TestClient) -> None:
    workspace = api.post("/api/v1/workspaces", json={"name": "Thesis"}).json()

    response = post_pdf(api, title="  A Survey of Deep Learning  ", workspace_id=workspace["id"])

    assert response.status_code == 201, response.text
    assert response.json()["title"] == "A Survey of Deep Learning"
    assert response.json()["workspace_ids"] == [workspace["id"]]


@pytest.mark.db
def test_blank_title_falls_back_to_the_filename(api: TestClient) -> None:
    assert post_pdf(api, name="my_paper.pdf", title="   ").json()["title"] == "my paper"


@pytest.mark.parametrize(
    ("kwargs", "status", "detail"),
    [
        ({"name": "notes.txt", "mime": "text/plain"}, 415, "must end in .pdf"),
        ({"mime": "image/png"}, 415, "received image/png"),
        ({"data": b"<!doctype html><script>alert(1)</script>"}, 415, "not a PDF"),
        ({"data": b""}, 422, "empty"),
        ({"data": make_pdf(padding=SMALL_LIMIT + 1)}, 413, "larger than the 64 KB limit"),
    ],
)
@pytest.mark.db
def test_invalid_files_are_rejected(
    api: TestClient, storage: LocalFileStorage, kwargs: dict, status: int, detail: str
) -> None:
    response = post_pdf(api, **kwargs)

    assert response.status_code == status, response.text
    assert detail in response.json()["detail"]
    assert stored_files(storage) == []


@pytest.mark.parametrize(
    "form",
    [
        {"workspace_id": "not-a-uuid"},
        {"title": "x" * 501},
    ],
)
@pytest.mark.db
def test_invalid_form_fields_are_422(api: TestClient, storage: LocalFileStorage, form: dict) -> None:
    response = post_pdf(api, **form)

    assert response.status_code == 422
    assert stored_files(storage) == []


@pytest.mark.db
def test_missing_file_part_is_422(api: TestClient) -> None:
    response = api.post(UPLOAD, data={"title": "No file"})
    assert response.status_code == 422
    assert response.json()["detail"][0]["loc"] == ["body", "file"]


@pytest.mark.db
def test_json_instead_of_multipart_is_422(api: TestClient) -> None:
    assert api.post(UPLOAD, json={"file": "JVBERi0xLjc="}).status_code == 422


@pytest.mark.db
def test_more_than_one_file_is_refused(api: TestClient, storage: LocalFileStorage) -> None:
    files = [("file", ("a.pdf", make_pdf("a"), "application/pdf")), ("file", ("b.pdf", make_pdf("b"), "application/pdf"))]

    response = api.post(UPLOAD, files=files)

    assert response.status_code == 400
    assert stored_files(storage) == []


@pytest.mark.db
def test_duplicate_upload_is_409(api: TestClient, storage: LocalFileStorage) -> None:
    post_pdf(api, make_pdf("dup"), title="Original")

    response = post_pdf(api, make_pdf("dup"), name="copy.pdf")

    assert response.status_code == 409
    assert response.json() == {"detail": "This PDF is already in your Library as 'Original'"}
    assert len(stored_files(storage)) == 1


@pytest.mark.db
def test_upload_into_another_users_workspace_is_404(api: TestClient, storage: LocalFileStorage) -> None:
    alans = api.post("/api/v1/workspaces", json={"name": "Alan's"}, headers=ALAN).json()

    response = post_pdf(api, workspace_id=alans["id"])

    assert response.status_code == 404
    assert stored_files(storage) == []


# --- request body limits (before parsing) -------------------------------------------


def test_json_endpoints_refuse_bodies_over_one_mebibyte(client: TestClient) -> None:
    response = client.post("/api/v1/workspaces", json={"name": "x", "description": "y" * (1024 * 1024)})
    assert response.status_code == 413


@pytest.mark.db
def test_the_upload_route_allows_more_than_the_app_wide_limit(db_client: TestClient, storage: LocalFileStorage) -> None:
    # Real settings (50 MiB) here, not the small test limit: a 2 MiB PDF must pass the
    # app's 1 MiB default because the route sets its own, larger max_body_size.
    app.dependency_overrides[get_storage] = lambda: storage
    response = post_pdf(db_client, make_pdf("big", padding=2 * 1024 * 1024))
    assert response.status_code == 201, response.text


# --- reading ------------------------------------------------------------------------


@pytest.mark.db
def test_get_paper_returns_metadata(api: TestClient) -> None:
    created = post_pdf(api).json()

    response = api.get(f"{URL}/{created['id']}")

    assert response.status_code == 200
    body = response.json()
    # The same record, except what the background extraction has changed since.
    assert body["id"] == created["id"] and body["file"]["sha256"] == created["file"]["sha256"]
    assert body["file"]["processing_status"] == "completed"


@pytest.mark.db
def test_get_file_returns_the_exact_bytes_with_safe_headers(api: TestClient) -> None:
    data = make_pdf("download")
    created = post_pdf(api, data, name='Résumé "final".pdf').json()

    response = api.get(f"{URL}/{created['id']}/file")

    assert response.status_code == 200
    assert response.content == data
    assert response.headers["content-type"] == "application/pdf"
    assert response.headers["x-content-type-options"] == "nosniff"
    assert response.headers["cache-control"] == "private, no-cache"
    disposition = response.headers["content-disposition"]
    assert disposition.startswith("inline;")
    assert "filename*=utf-8''R%C3%A9sum%C3%A9%20%22final%22.pdf" in disposition  # encoded, can't break the header


@pytest.mark.db
def test_get_file_supports_range_requests(api: TestClient) -> None:
    data = make_pdf("range")
    created = post_pdf(api, data).json()

    response = api.get(f"{URL}/{created['id']}/file", headers={"Range": "bytes=0-7"})

    assert response.status_code == 206
    assert response.content == data[:8] == b"%PDF-1.7"


@pytest.mark.db
def test_other_users_get_404_for_paper_and_file(api: TestClient) -> None:
    created = post_pdf(api).json()

    assert api.get(f"{URL}/{created['id']}", headers=ALAN).status_code == 404
    assert api.get(f"{URL}/{created['id']}/file", headers=ALAN).status_code == 404


@pytest.mark.db
def test_unknown_and_malformed_ids(api: TestClient) -> None:
    assert api.get(f"{URL}/{uuid.uuid7()}").status_code == 404
    assert api.get(f"{URL}/{uuid.uuid7()}/file").status_code == 404
    assert api.get(f"{URL}/not-a-uuid/file").status_code == 422


@pytest.mark.db
def test_missing_file_on_disk_is_503_without_details(api: TestClient, storage: LocalFileStorage) -> None:
    created = post_pdf(api).json()
    for path in stored_files(storage):
        path.unlink()

    response = api.get(f"{URL}/{created['id']}/file")

    assert response.status_code == 503
    assert response.json() == {"detail": "The stored file is unavailable"}


def test_storage_directory_is_not_served(client: TestClient) -> None:
    for path in ("/storage/pdfs/x.pdf", "/api/v1/storage/pdfs/x.pdf", "/pdfs/x.pdf"):
        assert client.get(path).status_code == 404


# --- text extraction (Session 2.5) ------------------------------------------------------


@pytest.mark.db
def test_upload_runs_extraction_in_the_background(api: TestClient) -> None:
    created = post_pdf(api, make_research_pdf(body_pages=2), name="draft_v2.pdf")
    assert created.json()["file"]["processing_status"] == "uploaded"  # the response comes first

    paper = api.get(f"{URL}/{created.json()['id']}").json()  # the task has run by now

    assert paper["file"]["processing_status"] == "completed"
    assert paper["file"]["page_count"] == 2
    assert paper["title"] == "Organizing Research Papers with Layout Signals"  # replaced "draft v2"
    assert paper["metadata_sources"]["title"] == "pdf_layout"
    detected = paper["file"]["extracted_metadata"]
    assert detected["title"] == {"value": paper["title"], "source": "pdf_layout", "confidence": "medium"}
    assert detected["authors"]["confidence"] == "low" and paper["authors"] == []
    assert detected["extractor"]["library"] == "pymupdf"


@pytest.mark.db
def test_text_endpoint_returns_pages(api: TestClient) -> None:
    paper_id = post_pdf(api, make_research_pdf(body_pages=3)).json()["id"]

    response = api.get(f"{URL}/{paper_id}/text")

    assert response.status_code == 200
    body = response.json()
    assert body["page_count"] == 3 and [p["page_number"] for p in body["pages"]] == [1, 2, 3]
    assert body["char_count"] == sum(len(p["text"]) for p in body["pages"])
    assert body["pages"][1]["text"].startswith("Page 2.")


@pytest.mark.db
def test_a_scanned_upload_fails_and_its_text_is_409(api: TestClient) -> None:
    paper_id = post_pdf(api, make_scanned_pdf()).json()["id"]

    file = api.get(f"{URL}/{paper_id}").json()["file"]
    assert (file["processing_status"], file["processing_error_code"]) == ("failed", "no_text_layer")

    response = api.get(f"{URL}/{paper_id}/text")
    assert response.status_code == 409 and "no text layer" in response.json()["detail"]


@pytest.mark.db
def test_retry_endpoint_reruns_without_duplicates(api: TestClient) -> None:
    paper_id = post_pdf(api, make_research_pdf(body_pages=2)).json()["id"]

    response = api.post(f"{URL}/{paper_id}/extraction")

    assert response.status_code == 202
    assert response.json()["file"]["processing_status"] == "uploaded"  # queued
    file = api.get(f"{URL}/{paper_id}").json()["file"]
    assert (file["processing_status"], file["processing_attempts"]) == ("completed", 2)
    assert api.get(f"{URL}/{paper_id}/text").json()["page_count"] == 2


@pytest.mark.db
def test_retry_while_running_is_409(api: TestClient, db_session) -> None:
    from sqlalchemy import func, update

    from app.models import PaperFile

    paper_id = post_pdf(api).json()["id"]
    db_session.execute(
        update(PaperFile)
        .where(PaperFile.paper_id == uuid.UUID(paper_id))
        .values(processing_status="processing", processing_error_code=None, processing_started_at=func.now())
    )
    db_session.commit()

    assert api.post(f"{URL}/{paper_id}/extraction").status_code == 409


@pytest.mark.db
def test_extraction_endpoints_are_owner_only(api: TestClient) -> None:
    paper_id = post_pdf(api).json()["id"]

    assert api.get(f"{URL}/{paper_id}/text", headers=ALAN).status_code == 404
    assert api.post(f"{URL}/{paper_id}/extraction", headers=ALAN).status_code == 404
    assert api.get(f"{URL}/{uuid.uuid7()}/text").status_code == 404
