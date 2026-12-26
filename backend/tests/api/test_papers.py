"""HTTP contract of /api/v1/papers: multipart upload, validation, limits, ownership, file retrieval."""

import hashlib
import uuid
from collections.abc import Iterator
from contextlib import nullcontext
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.api.deps import get_storage
from app.core.config import get_settings
from app.main import app
from app.models import StoredFilePart
from app.storage import DatabaseFileStorage, LocalFileStorage
from tests.fakes import make_pdf, make_research_pdf, make_scanned_pdf
from tests.identity import TEST_USER_HEADER

URL = "/api/v1/papers"
UPLOAD = f"{URL}/upload"
ALAN = {TEST_USER_HEADER: "alan@example.org"}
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
        # Nothing to embed until extraction has made chunks.
        "embedding_status": None,
        "embedding_error_code": None,
        "embedding_error": None,
        "embedding_attempts": 0,
        "embedded_at": None,
        "embedding_model": None,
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


@pytest.mark.db
def test_chunks_endpoint_returns_passages_with_pages_and_settings(api: TestClient) -> None:
    paper_id = post_pdf(api, make_research_pdf(body_pages=3)).json()["id"]

    response = api.get(f"{URL}/{paper_id}/chunks")

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["chunking"]["chunk_size"] == get_settings().chunk_size_tokens
    assert body["chunking"]["chunk_count"] == body["total"] == len(body["chunks"]) > 0
    first = body["chunks"][0]
    assert set(first) == {
        "chunk_index", "text", "token_count", "start_page", "start_offset", "end_page", "end_offset", "section",
        "embedded", "embedding",
    }  # fmt: skip
    assert first["chunk_index"] == 0 and first["start_page"] == 1
    assert body["chunks"][-1]["end_page"] == 3

    page = api.get(f"{URL}/{paper_id}/chunks", params={"limit": 1, "offset": 1}).json()
    assert page["total"] == body["total"] and [c["chunk_index"] for c in page["chunks"]] == [1]
    assert api.get(f"{URL}/{paper_id}/chunks", params={"limit": 0}).status_code == 422
    assert api.get(f"{URL}/{paper_id}/chunks", params={"limit": 501}).status_code == 422


@pytest.mark.db
def test_chunks_follow_the_chunking_settings(api: TestClient) -> None:
    settings = get_settings().model_copy(update={"chunk_size_tokens": 60, "chunk_overlap_tokens": 10})
    app.dependency_overrides[get_settings] = lambda: settings
    paper_id = post_pdf(api, make_research_pdf(body_pages=3)).json()["id"]

    body = api.get(f"{URL}/{paper_id}/chunks").json()

    assert body["chunking"]["chunk_size"] == 60 and body["chunking"]["overlap"] == 10
    assert all(c["token_count"] <= 60 for c in body["chunks"])


@pytest.mark.db
def test_chunks_are_409_until_extraction_completes_and_owner_only(api: TestClient) -> None:
    scanned = post_pdf(api, make_scanned_pdf()).json()["id"]
    assert api.get(f"{URL}/{scanned}/chunks").status_code == 409

    paper_id = post_pdf(api).json()["id"]
    assert api.get(f"{URL}/{paper_id}/chunks", headers=ALAN).status_code == 404
    assert api.get(f"{URL}/{uuid.uuid7()}/chunks").status_code == 404


@pytest.mark.db
def test_an_upload_is_embedded_after_extraction(api: TestClient, fake_embedder) -> None:
    paper_id = post_pdf(api, make_research_pdf(body_pages=3)).json()["id"]

    file = api.get(f"{URL}/{paper_id}").json()["file"]
    assert (file["embedding_status"], file["embedding_model"]) == ("completed", fake_embedder.model_id)
    assert file["embedding_attempts"] == 1 and file["embedded_at"] is not None
    body = api.get(f"{URL}/{paper_id}/chunks").json()
    assert body["embedded_count"] == body["total"] > 0
    assert all(c["embedded"] and c["embedding"] is None for c in body["chunks"])  # vectors only on request

    with_vectors = api.get(f"{URL}/{paper_id}/chunks", params={"include_embeddings": True, "limit": 2}).json()
    vector = with_vectors["chunks"][0]["embedding"]
    assert len(vector) == 384 and abs(sum(x * x for x in vector) - 1) < 1e-4


@pytest.mark.db
def test_embedding_retry_endpoint_is_idempotent(api: TestClient, fake_embedder) -> None:
    paper_id = post_pdf(api, make_research_pdf(body_pages=2)).json()["id"]
    calls = len(fake_embedder.calls)

    response = api.post(f"{URL}/{paper_id}/embeddings")

    assert response.status_code == 202
    assert response.json()["file"]["embedding_status"] == "completed"  # nothing to redo
    assert len(fake_embedder.calls) == calls  # no chunk embedded twice
    assert api.get(f"{URL}/{paper_id}").json()["file"]["embedding_attempts"] == 1


@pytest.mark.db
def test_a_failed_embedding_is_reported_and_retried(api: TestClient, fake_embedder) -> None:
    fake_embedder.fail_after = 0
    paper_id = post_pdf(api, make_research_pdf()).json()["id"]

    file = api.get(f"{URL}/{paper_id}").json()["file"]
    assert (file["processing_status"], file["embedding_status"]) == ("completed", "failed")
    assert file["embedding_error_code"] == "model_unavailable" and file["embedding_error"]
    assert api.get(f"{URL}/{paper_id}/chunks").json()["embedded_count"] == 0  # the text is still readable

    fake_embedder.fail_after = None
    assert api.post(f"{URL}/{paper_id}/embeddings").status_code == 202
    file = api.get(f"{URL}/{paper_id}").json()["file"]
    assert (file["embedding_status"], file["embedding_error_code"], file["embedding_attempts"]) == ("completed", None, 2)


@pytest.mark.db
def test_embedding_retry_is_409_without_chunks_and_owner_only(api: TestClient) -> None:
    scanned = post_pdf(api, make_scanned_pdf()).json()["id"]
    assert api.get(f"{URL}/{scanned}").json()["file"]["embedding_status"] is None
    assert api.post(f"{URL}/{scanned}/embeddings").status_code == 409

    paper_id = post_pdf(api).json()["id"]
    assert api.post(f"{URL}/{paper_id}/embeddings", headers=ALAN).status_code == 404
    assert api.post(f"{URL}/{uuid.uuid7()}/embeddings").status_code == 404


# --- list ---------------------------------------------------------------------------


@pytest.mark.db
def test_list_is_empty_for_a_new_user(api: TestClient) -> None:
    assert api.get(URL).json() == {"items": [], "total": 0, "limit": 50, "offset": 0}


@pytest.mark.db
def test_list_returns_own_papers_newest_first_with_paging(api: TestClient) -> None:
    ids = [post_pdf(api, make_pdf(f"paper {i}"), name=f"p{i}.pdf").json()["id"] for i in range(3)]
    api.post(UPLOAD, files={"file": ("a.pdf", make_pdf("alan's"), "application/pdf")}, headers=ALAN)

    first = api.get(URL, params={"limit": 2}).json()
    second = api.get(URL, params={"limit": 2, "offset": 2}).json()

    assert first["total"] == 3  # Alan's paper isn't counted
    assert [p["id"] for p in first["items"] + second["items"]] == ids[::-1]
    # The list carries the same representation as GET /papers/{id}: file and processing state included.
    assert first["items"][0] == api.get(f"{URL}/{ids[2]}").json()
    assert first["items"][0]["file"]["processing_status"] == "completed"


@pytest.mark.db
def test_list_filters_by_workspace(api: TestClient) -> None:
    thesis = api.post("/api/v1/workspaces", json={"name": "Thesis"}).json()
    linked = post_pdf(api, make_pdf("linked"), workspace_id=thesis["id"]).json()
    post_pdf(api, make_pdf("not linked"))

    body = api.get(URL, params={"workspace_id": thesis["id"]}).json()

    assert body["total"] == 1
    assert [p["id"] for p in body["items"]] == [linked["id"]]
    assert body["items"][0]["workspace_ids"] == [thesis["id"]]


@pytest.mark.db
def test_list_filter_by_unknown_or_another_users_workspace_is_404(api: TestClient) -> None:
    alans = api.post("/api/v1/workspaces", json={"name": "Alan's"}, headers=ALAN).json()

    assert api.get(URL, params={"workspace_id": alans["id"]}).status_code == 404
    assert api.get(URL, params={"workspace_id": str(uuid.uuid4())}).status_code == 404


@pytest.mark.parametrize(
    "params", [{"limit": 0}, {"limit": 101}, {"offset": -1}, {"workspace_id": "not-a-uuid"}]
)
@pytest.mark.db
def test_list_rejects_bad_parameters(api: TestClient, params: dict) -> None:
    assert api.get(URL, params=params).status_code == 422


@pytest.mark.db
def test_list_query_count_does_not_grow_with_the_page(api: TestClient, db_session) -> None:
    """Eager loading (no N+1): a page of 1 and a page of 4 papers take the same 4 queries:
    count, papers, their workspaces, their files."""
    from sqlalchemy import event

    for i in range(4):
        post_pdf(api, make_pdf(f"n+1 {i}"), name=f"n{i}.pdf")
    engine = db_session.get_bind().engine
    statements: list[str] = []

    def record(conn, cursor, statement, *args) -> None:
        statements.append(statement)

    def paper_queries(params: dict) -> int:
        statements.clear()
        assert api.get(URL, params=params).status_code == 200
        # Ignore the development identity's user lookup; count the list's own queries.
        return sum("FROM users" not in s and "INTO users" not in s and s.startswith("SELECT") for s in statements)

    event.listen(engine, "before_cursor_execute", record)
    try:
        one, four = paper_queries({"limit": 1}), paper_queries({"limit": 4})
    finally:
        event.remove(engine, "before_cursor_execute", record)

    assert one == four == 4


# --- filter, search, sort (Session 2.7) ------------------------------------------------


def titles(response) -> list[str]:
    assert response.status_code == 200, response.text
    return [p["title"] for p in response.json()["items"]]


@pytest.mark.db
def test_filter_by_processing_status(api: TestClient) -> None:
    post_pdf(api, make_pdf("readable"), name="readable.pdf")
    post_pdf(api, make_scanned_pdf(), name="scanned.pdf")

    assert titles(api.get(URL, params={"status": "completed"})) == ["readable"]
    assert titles(api.get(URL, params={"status": "failed"})) == ["scanned"]
    body = api.get(URL, params={"status": "processing"}).json()
    assert body["items"] == [] and body["total"] == 0


@pytest.mark.db
def test_search_matches_every_word_across_metadata_case_insensitively(api: TestClient) -> None:
    a = post_pdf(api, make_pdf("a"), name="a.pdf").json()
    b = post_pdf(api, make_pdf("b"), name="b.pdf").json()
    api.patch(f"{URL}/{a['id']}", json={"title": "Attention Is All You Need", "authors": ["Ashish Vaswani", "Noam Shazeer"], "doi": "10.48550/arXiv.1706.03762"})
    api.patch(f"{URL}/{b['id']}", json={"title": "Deep Residual Learning", "abstract": "Deeper networks are harder to train.", "venue": "CVPR"})

    assert titles(api.get(URL, params={"q": "attention"})) == ["Attention Is All You Need"]
    assert titles(api.get(URL, params={"q": "VASWANI"})) == ["Attention Is All You Need"]  # authors, any case
    assert titles(api.get(URL, params={"q": "1706.03762"})) == ["Attention Is All You Need"]  # DOI
    assert titles(api.get(URL, params={"q": "harder cvpr"})) == ["Deep Residual Learning"]  # abstract AND venue
    assert titles(api.get(URL, params={"q": "attention residual"})) == []  # every word must match
    assert titles(api.get(URL, params={"q": "   "})) == ["Deep Residual Learning", "Attention Is All You Need"]  # blank = no search


@pytest.mark.db
def test_search_treats_like_wildcards_literally(api: TestClient) -> None:
    for name, title in (("x.pdf", "Top 50% of models"), ("y.pdf", "Snake_case names"), ("z.pdf", "Plain title")):
        paper = post_pdf(api, make_pdf(name), name=name).json()
        api.patch(f"{URL}/{paper['id']}", json={"title": title})

    assert titles(api.get(URL, params={"q": "50%"})) == ["Top 50% of models"]
    assert titles(api.get(URL, params={"q": "%"})) == ["Top 50% of models"]  # not "everything"
    assert titles(api.get(URL, params={"q": "e_c"})) == ["Snake_case names"]  # "_" isn't "any character"
    assert titles(api.get(URL, params={"q": "\\"})) == []


@pytest.mark.db
def test_sort_by_title_and_upload_date(api: TestClient) -> None:
    for name in ("banana.pdf", "Apple.pdf", "cherry.pdf"):  # uploaded in this order
        post_pdf(api, make_pdf(name), name=name)

    assert titles(api.get(URL)) == ["cherry", "Apple", "banana"]  # default: newest first
    assert titles(api.get(URL, params={"sort": "oldest"})) == ["banana", "Apple", "cherry"]
    assert titles(api.get(URL, params={"sort": "title"})) == ["Apple", "banana", "cherry"]  # case-insensitive
    assert titles(api.get(URL, params={"sort": "title_desc"})) == ["cherry", "banana", "Apple"]


@pytest.mark.db
def test_filters_combine_with_workspace_paging_and_stay_inside_the_users_library(api: TestClient) -> None:
    thesis = api.post("/api/v1/workspaces", json={"name": "Thesis"}).json()
    for i in range(3):
        post_pdf(api, make_pdf(f"graph {i}"), name=f"graph {i}.pdf", workspace_id=thesis["id"])
    post_pdf(api, make_pdf("graph outside"), name="graph outside.pdf")
    api.post(UPLOAD, files={"file": ("graph alan.pdf", make_pdf("graph alan"), "application/pdf")}, headers=ALAN)

    page = api.get(URL, params={"workspace_id": thesis["id"], "q": "graph", "sort": "title", "limit": 2}).json()
    rest = api.get(URL, params={"workspace_id": thesis["id"], "q": "graph", "sort": "title", "limit": 2, "offset": 2}).json()

    assert page["total"] == 3  # the filtered count, for paging; Alan's and the unlinked one excluded
    assert [p["title"] for p in page["items"] + rest["items"]] == ["graph 0", "graph 1", "graph 2"]
    assert titles(api.get(URL, params={"q": "alan"})) == []


@pytest.mark.parametrize(
    "params", [{"status": "done"}, {"sort": "size"}, {"sort": "title; DROP TABLE papers"}, {"q": "x" * 201}]
)
@pytest.mark.db
def test_invalid_filters_are_422(api: TestClient, params: dict) -> None:
    response = api.get(URL, params=params)
    assert response.status_code == 422
    assert isinstance(response.json()["detail"], list)


# --- edit -----------------------------------------------------------------------------


@pytest.mark.db
def test_patch_changes_sent_fields_and_marks_them_as_the_users(api: TestClient) -> None:
    paper = post_pdf(api, make_research_pdf(), name="paper.pdf").json()
    before = api.get(f"{URL}/{paper['id']}").json()

    response = api.patch(
        f"{URL}/{paper['id']}",
        json={"title": "  Corrected title  ", "authors": ["Ada Lovelace", " ", "Alan Turing"], "doi": "https://doi.org/10.1000/ABC.", "venue": None},
    )

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["title"] == "Corrected title"
    assert body["authors"] == ["Ada Lovelace", "Alan Turing"]
    assert body["doi"] == "10.1000/abc"  # normalized like extraction stores it
    assert body["abstract"] == before["abstract"]  # not sent: unchanged
    for field in ("title", "authors", "doi", "venue"):
        assert body["metadata_sources"][field] == "user"
    assert body["metadata_sources"].get("abstract") == before["metadata_sources"].get("abstract")


@pytest.mark.db
def test_reextraction_never_overwrites_a_users_edit(api: TestClient) -> None:
    paper = post_pdf(api, make_research_pdf(), name="paper.pdf").json()
    api.patch(f"{URL}/{paper['id']}", json={"title": "My own title", "abstract": None})

    assert api.post(f"{URL}/{paper['id']}/extraction").status_code == 202
    after = api.get(f"{URL}/{paper['id']}").json()

    assert after["file"]["processing_status"] == "completed"
    assert after["title"] == "My own title"
    assert after["abstract"] is None  # cleared by the user: extraction doesn't refill it
    assert after["file"]["extracted_metadata"]["abstract"] is not None  # still available as a suggestion


@pytest.mark.parametrize(
    "payload",
    [{"title": None}, {"title": "   "}, {"doi": "not a doi"}, {"arxiv_id": "17"}, {"url": "javascript:alert(1)"},
     {"publication_year": 3000}, {"authors": ["x"] * 101}, {"owner_id": str(uuid.uuid4())}, {"metadata_sources": {}}],
)
@pytest.mark.db
def test_patch_rejects_invalid_bodies(api: TestClient, payload: dict) -> None:
    paper = post_pdf(api).json()
    assert api.patch(f"{URL}/{paper['id']}", json=payload).status_code == 422
    assert api.get(f"{URL}/{paper['id']}").json()["title"] == paper["title"]


@pytest.mark.db
def test_patch_to_a_doi_another_paper_has_is_409(api: TestClient) -> None:
    first = post_pdf(api, make_pdf("one"), name="one.pdf").json()
    second = post_pdf(api, make_pdf("two"), name="two.pdf").json()
    assert api.patch(f"{URL}/{first['id']}", json={"doi": "10.1000/same"}).status_code == 200
    # Alan may have the same DOI in his own Library: uniqueness is per user.
    alans = api.post(UPLOAD, files={"file": ("a.pdf", make_pdf("alan"), "application/pdf")}, headers=ALAN).json()
    assert api.patch(f"{URL}/{alans['id']}", json={"doi": "10.1000/same"}, headers=ALAN).status_code == 200

    response = api.patch(f"{URL}/{second['id']}", json={"doi": "10.1000/SAME", "title": "Changed"})

    assert response.status_code == 409
    assert "DOI" in response.json()["detail"]
    assert api.get(f"{URL}/{second['id']}").json()["title"] == "two"  # nothing from the failed PATCH was kept


# --- delete ---------------------------------------------------------------------------


@pytest.mark.db
def test_delete_removes_the_paper_its_text_links_and_file(api: TestClient, storage: LocalFileStorage, db_session) -> None:
    from sqlalchemy import func, select

    from app.models import PaperPage, Workspace, workspace_papers

    thesis = api.post("/api/v1/workspaces", json={"name": "Thesis"}).json()
    keep = post_pdf(api, make_pdf("keep"), name="keep.pdf", workspace_id=thesis["id"]).json()
    gone = post_pdf(api, make_research_pdf(), name="gone.pdf", workspace_id=thesis["id"]).json()
    assert len(stored_files(storage)) == 2

    response = api.delete(f"{URL}/{gone['id']}")

    assert response.status_code == 204
    assert api.get(f"{URL}/{gone['id']}").status_code == 404
    assert api.delete(f"{URL}/{gone['id']}").status_code == 404  # already gone
    assert len(stored_files(storage)) == 1  # its PDF is deleted, the other paper's isn't
    assert db_session.scalar(select(func.count()).select_from(PaperPage)) > 0  # keep's pages remain
    links = db_session.execute(select(workspace_papers.c.paper_id)).scalars().all()
    assert [str(i) for i in links] == [keep["id"]]
    assert db_session.get(Workspace, uuid.UUID(thesis["id"])) is not None  # the workspace stays
    assert api.get(f"{URL}/{keep['id']}/text").status_code == 200


@pytest.mark.db
def test_another_users_paper_cannot_be_edited_deleted_or_linked(api: TestClient, storage: LocalFileStorage) -> None:
    alans_paper = api.post(UPLOAD, files={"file": ("a.pdf", make_pdf("alan"), "application/pdf")}, headers=ALAN).json()
    mine = api.post("/api/v1/workspaces", json={"name": "Mine"}).json()

    assert api.patch(f"{URL}/{alans_paper['id']}", json={"title": "Hijacked"}).status_code == 404
    assert api.delete(f"{URL}/{alans_paper['id']}").status_code == 404
    assert api.put(f"{URL}/{alans_paper['id']}/workspaces/{mine['id']}").status_code == 404
    assert api.get(f"{URL}/{alans_paper['id']}", headers=ALAN).json()["title"] == "a"
    assert len(stored_files(storage)) == 1


@pytest.mark.db
def test_a_file_that_cannot_be_deleted_does_not_block_deleting_the_paper(api: TestClient, storage: LocalFileStorage, monkeypatch) -> None:
    paper = post_pdf(api).json()

    def refuse(key: str) -> None:
        raise PermissionError("file in use")

    monkeypatch.setattr(storage, "delete", refuse)

    assert api.delete(f"{URL}/{paper['id']}").status_code == 204
    assert api.get(f"{URL}/{paper['id']}").status_code == 404
    assert len(stored_files(storage)) == 1  # orphaned (and logged) for the deferred sweep


# --- workspaces -----------------------------------------------------------------------


@pytest.mark.db
def test_add_and_remove_a_paper_from_workspaces_idempotently(api: TestClient) -> None:
    thesis = api.post("/api/v1/workspaces", json={"name": "Thesis"}).json()
    survey = api.post("/api/v1/workspaces", json={"name": "Survey"}).json()
    paper = post_pdf(api).json()
    path = f"{URL}/{paper['id']}/workspaces"

    assert api.put(f"{path}/{thesis['id']}").json()["workspace_ids"] == [thesis["id"]]
    assert api.put(f"{path}/{thesis['id']}").json()["workspace_ids"] == [thesis["id"]]  # again: no duplicate
    assert sorted(api.put(f"{path}/{survey['id']}").json()["workspace_ids"]) == sorted([thesis["id"], survey["id"]])

    removed = api.delete(f"{path}/{thesis['id']}")
    assert removed.status_code == 200
    assert removed.json()["workspace_ids"] == [survey["id"]]  # the other link is untouched
    assert api.delete(f"{path}/{thesis['id']}").status_code == 200  # again: fine
    assert api.get(URL, params={"workspace_id": thesis["id"]}).json()["total"] == 0
    assert api.get(URL, params={"workspace_id": survey["id"]}).json()["total"] == 1


@pytest.mark.db
def test_linking_to_an_unknown_or_another_users_workspace_is_404(api: TestClient) -> None:
    paper = post_pdf(api).json()
    alans = api.post("/api/v1/workspaces", json={"name": "Alan's"}, headers=ALAN).json()

    assert api.put(f"{URL}/{paper['id']}/workspaces/{alans['id']}").status_code == 404
    assert api.delete(f"{URL}/{paper['id']}/workspaces/{alans['id']}").status_code == 404
    assert api.put(f"{URL}/{paper['id']}/workspaces/{uuid.uuid4()}").status_code == 404
    assert api.get(f"{URL}/{paper['id']}").json()["workspace_ids"] == []


def test_a_pdf_kept_in_the_database_outlives_the_disk(db_client: TestClient, tmp_path: Path, db_session) -> None:
    storage = DatabaseFileStorage(tmp_path, lambda: nullcontext(db_session))
    app.dependency_overrides[get_storage] = lambda: storage
    pdf = make_research_pdf()
    paper = db_client.post("/api/v1/papers/upload", files={"file": ("paper.pdf", pdf, "application/pdf")}).json()
    for copy in tmp_path.rglob("*.pdf"):
        copy.unlink()  # what a restart does on a host without a disk

    response = db_client.get(f"/api/v1/papers/{paper['id']}/file", headers={"Range": "bytes=5-9"})
    assert (response.status_code, response.content) == (206, pdf[5:10])
    assert db_client.delete(f"/api/v1/papers/{paper['id']}").status_code == 204
    assert db_session.query(StoredFilePart).count() == 0
