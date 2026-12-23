"""Discovery service (services/discovery.py): the cache, Library matches, saving with and
without a PDF, duplicates, provenance. Sources are FakeSources; PDFs come from a fake download."""

import io
import time
import uuid
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path

import pytest
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import Paper
from app.services import discovery, paper_processing
from app.services import papers as paper_service
from app.services import users as user_service
from app.services.chunking import ChunkingConfig
from app.services.discovery import Discovery, SearchQuery, TTLCache
from app.services.errors import ConflictError, NotFoundError, SourceError
from app.services.pdf_download import DownloadError
from app.storage import LocalFileStorage
from tests.fakes import FakeSource, discovered, make_pdf, make_research_pdf

MAX_BYTES = 10 * 1024 * 1024


@pytest.fixture
def storage(tmp_path: Path) -> LocalFileStorage:
    return LocalFileStorage(tmp_path / "storage")


@pytest.fixture
def owner_id(db_session: Session) -> uuid.UUID:
    return user_service.ensure_user(db_session, "ada@example.org", "ada").id


@pytest.fixture
def sources() -> Discovery:
    return Discovery(sources={"openalex": FakeSource("openalex"), "arxiv": FakeSource("arxiv", frozenset({"relevance", "newest"}))})


def openalex(sources: Discovery) -> FakeSource:
    return sources.sources["openalex"]  # type: ignore[return-value]


def arxiv(sources: Discovery) -> FakeSource:
    return sources.sources["arxiv"]  # type: ignore[return-value]


def downloads(content: bytes | Exception):
    calls: list[str] = []

    def fake(url: str, max_bytes: int):
        calls.append(url)
        if isinstance(content, Exception):
            raise content
        return io.BytesIO(content)

    return fake, calls


ATTENTION = discovered(
    "openalex",
    "W2626778328",
    "Attention Is All You Need",
    authors=("Ashish Vaswani", "Noam Shazeer"),
    abstract="The dominant sequence transduction models are based on recurrent networks.",
    publication_date="2017-06-12",
    publication_year=2017,
    venue="Neural Information Processing Systems",
    doi="10.48550/arxiv.1706.03762",
    arxiv_id="1706.03762",
    url="https://proceedings.neurips.cc/x",
    pdf_url="https://arxiv.org/pdf/1706.03762",
)


# --- the cache ---------------------------------------------------------------------------------


def test_the_same_search_is_served_from_the_cache() -> None:
    clock = [0.0]
    source = FakeSource()
    source.records = [ATTENTION]
    sources = Discovery(sources={"openalex": source}, cache=TTLCache(600, clock=lambda: clock[0]))
    first, cached_first = sources.search("openalex", SearchQuery("attention"))
    second, cached_second = sources.search("openalex", SearchQuery("attention"))
    assert (cached_first, cached_second) == (False, True) and first is second
    assert len(source.searches) == 1
    sources.search("openalex", SearchQuery("attention", page=2))  # another page is another request
    assert len(source.searches) == 2
    # A record the search returned needs no lookup to be saved...
    assert sources.record("openalex", "W2626778328") is ATTENTION and source.lookups == []
    clock[0] = 601  # ...until the cache expires
    sources.search("openalex", SearchQuery("attention"))
    assert len(source.searches) == 3


def test_identical_searches_at_the_same_time_ask_the_source_once() -> None:
    """Two tabs, a double click, or React StrictMode's doubled effect in development."""
    import threading

    started, release = threading.Event(), threading.Event()

    class SlowSource(FakeSource):
        def search(self, query):
            started.set()
            release.wait(5)
            return super().search(query)

    source = SlowSource()
    source.records = [ATTENTION]
    sources = Discovery(sources={"openalex": source})
    answers: list[tuple] = []
    first = threading.Thread(target=lambda: answers.append(sources.search("openalex", SearchQuery("attention"))))
    first.start()
    started.wait(5)
    second = threading.Thread(target=lambda: answers.append(sources.search("openalex", SearchQuery("attention"))))
    second.start()
    time.sleep(0.2)  # the second search is now waiting, while the first is still at the source
    release.set()
    first.join(5)
    second.join(5)
    assert len(source.searches) == 1
    assert sorted(cached for _, cached in answers) == [False, True]
    assert sources._inflight == {}  # nothing left behind


def test_the_cache_drops_its_oldest_entries_when_full() -> None:
    cache = TTLCache(600, max_entries=2)
    cache.put("a", 1)
    cache.put("b", 2)
    cache.put("c", 3)
    assert (cache.get("a"), cache.get("b"), cache.get("c")) == (None, 2, 3)
    off = TTLCache(0)
    off.put("a", 1)
    assert off.get("a") is None  # DISCOVERY_CACHE_SECONDS=0 turns it off


def test_failures_are_not_cached(sources: Discovery) -> None:
    openalex(sources).error = SourceError("unavailable", "down")
    with pytest.raises(SourceError):
        sources.search("openalex", SearchQuery("x"))
    openalex(sources).error = None
    assert sources.search("openalex", SearchQuery("x"))[1] is False


def test_an_unknown_record_is_a_404(sources: Discovery) -> None:
    with pytest.raises(NotFoundError, match="OpenAlex has no paper with the id W9"):
        sources.record("openalex", "W9")
    assert openalex(sources).lookups == ["W9"]


# --- the Library -----------------------------------------------------------------------------------


@pytest.mark.db
def test_results_already_in_the_library_are_marked(db_session: Session, owner_id: uuid.UUID, sources: Discovery) -> None:
    by_doi = paper_service.create_paper(db_session, owner_id, {"title": "By DOI", "doi": "10.1000/a"}, metadata_source="user")
    by_arxiv = paper_service.create_paper(db_session, owner_id, {"title": "By arXiv", "arxiv_id": "2101.00001"}, metadata_source="user")
    other_user = user_service.ensure_user(db_session, "grace@example.org", "grace").id
    paper_service.create_paper(db_session, other_user, {"title": "Someone else's", "openalex_id": "W3"}, metadata_source="openalex")
    openalex(sources).records = [
        discovered(source_id="W1", doi="10.1000/a"),
        discovered(source_id="W2", arxiv_id="2101.00001"),  # an OpenAlex record of an arXiv paper
        discovered(source_id="W3"),  # in another user's Library only
        discovered(source_id="W4"),
    ]
    page, matches, _ = discovery.search(db_session, sources, owner_id, "openalex", SearchQuery("x"))
    assert len(page.results) == 4
    assert matches == {"W1": by_doi.id, "W2": by_arxiv.id}


@pytest.mark.db
def test_a_sort_the_source_lacks_is_refused(db_session: Session, owner_id: uuid.UUID, sources: Discovery) -> None:
    with pytest.raises(ValueError, match="arxiv can't sort by most_cited"):
        discovery.search(db_session, sources, owner_id, "arxiv", SearchQuery("x", sort="most_cited"))
    assert arxiv(sources).searches == []


# --- saving ------------------------------------------------------------------------------------------


@pytest.mark.db
def test_saving_a_record_keeps_only_what_the_source_gave(
    db_session: Session, storage: LocalFileStorage, owner_id: uuid.UUID, sources: Discovery
) -> None:
    sparse = discovered(source_id="W5", title="  A   sparse   record ", publication_year=3000)
    openalex(sources).records = [ATTENTION, sparse]
    fake, calls = downloads(make_pdf())

    result = discovery.save_paper(db_session, storage, sources, owner_id, "openalex", "W2626778328", include_pdf=False, max_bytes=MAX_BYTES, download=fake)
    paper = result.paper
    assert (result.pdf_status, result.pdf_detail, paper.file) == ("not_requested", None, None)
    assert calls == []  # never downloaded without being asked
    assert (paper.title, paper.authors, paper.publication_year, paper.venue) == (
        "Attention Is All You Need",
        ["Ashish Vaswani", "Noam Shazeer"],
        2017,
        "Neural Information Processing Systems",
    )
    assert (paper.doi, paper.arxiv_id, paper.openalex_id, paper.url) == (
        "10.48550/arxiv.1706.03762",
        "1706.03762",
        "W2626778328",
        "https://proceedings.neurips.cc/x",
    )
    assert paper.metadata_sources == {f: "openalex" for f in ("title", "authors", "abstract", "publication_year", "venue", "doi", "arxiv_id", "url")}

    sparse_paper = discovery.save_paper(db_session, storage, sources, owner_id, "openalex", "W5", include_pdf=False, max_bytes=MAX_BYTES).paper
    assert sparse_paper.title == "A sparse record"
    assert (sparse_paper.authors, sparse_paper.abstract, sparse_paper.publication_year, sparse_paper.doi) == ([], None, None, None)
    assert sparse_paper.metadata_sources == {"title": "openalex"}  # an impossible year isn't stored, nor claimed


@pytest.mark.db
def test_long_values_are_cut_to_the_librarys_limits(db_session: Session, storage: LocalFileStorage, owner_id: uuid.UUID, sources: Discovery) -> None:
    long = discovered(source_id="W6", title="word " * 200, authors=tuple(f"Author {i}" for i in range(150)), venue="v" * 400)
    openalex(sources).records = [long]
    paper = discovery.save_paper(db_session, storage, sources, owner_id, "openalex", "W6", include_pdf=False, max_bytes=MAX_BYTES).paper
    assert len(paper.title) <= 500 and paper.title.endswith("…")
    assert len(paper.authors) == 100
    assert len(paper.venue) <= 300


@pytest.mark.db
def test_the_same_paper_is_never_saved_twice(db_session: Session, storage: LocalFileStorage, owner_id: uuid.UUID, sources: Discovery) -> None:
    openalex(sources).records = [ATTENTION]
    arxiv(sources).records = [discovered("arxiv", "1706.03762", "Attention Is All You Need")]
    discovery.save_paper(db_session, storage, sources, owner_id, "openalex", "W2626778328", include_pdf=False, max_bytes=MAX_BYTES)
    with pytest.raises(ConflictError, match="already in your Library as 'Attention Is All You Need'"):
        discovery.save_paper(db_session, storage, sources, owner_id, "openalex", "W2626778328", include_pdf=False, max_bytes=MAX_BYTES)
    # The arXiv record of the same paper matches through its arXiv id.
    fake, calls = downloads(make_pdf())
    with pytest.raises(ConflictError):
        discovery.save_paper(db_session, storage, sources, owner_id, "arxiv", "1706.03762", include_pdf=True, max_bytes=MAX_BYTES, download=fake)
    assert calls == []  # refused before downloading anything
    assert db_session.scalar(select(func.count()).select_from(Paper).where(Paper.owner_id == owner_id)) == 1


@pytest.mark.db
def test_the_unique_constraints_decide_a_race(db_session: Session, owner_id: uuid.UUID) -> None:
    """Two saves at once both pass the pre-check: the constraint refuses the second."""
    paper_service.create_paper(db_session, owner_id, {"title": "First", "openalex_id": "W7"}, metadata_source="openalex")
    with pytest.raises(ConflictError, match="OpenAlex ID"):
        paper_service.create_paper(db_session, owner_id, {"title": "Second", "openalex_id": "W7"}, metadata_source="openalex")


@pytest.mark.db
def test_saving_with_the_pdf_uses_the_upload_path(
    db_session: Session, storage: LocalFileStorage, owner_id: uuid.UUID, sources: Discovery
) -> None:
    arxiv(sources).records = [
        discovered(
            "arxiv",
            "2101.00001",
            "The Title arXiv Gave",
            authors=("Grace Hopper",),
            abstract="The abstract arXiv gave.",
            pdf_url="https://arxiv.org/pdf/2101.00001",
        )
    ]
    # The PDF's own first page names other authors, another title and abstract.
    fake, calls = downloads(make_research_pdf(title="A Different Title On The Page", authors=("Ada Lovelace", "Alan Turing")))
    result = discovery.save_paper(db_session, storage, sources, owner_id, "arxiv", "2101.00001", include_pdf=True, max_bytes=MAX_BYTES, download=fake)
    assert result.pdf_status == "saved" and calls == ["https://arxiv.org/pdf/2101.00001"]
    paper = result.paper
    assert paper.file is not None
    assert paper.file.original_filename == "2101.00001.pdf"
    assert storage.path_of(paper.file.storage_key).read_bytes()[:5] == b"%PDF-"

    @contextmanager
    def scope() -> Iterator[Session]:
        yield db_session

    paper_processing.run_extraction(scope, storage, paper.file.id, ChunkingConfig())
    db_session.refresh(paper)
    assert paper.file.processing_status == "completed"
    # Extraction ran, but never replaced what the source said.
    assert (paper.title, paper.authors, paper.abstract) == ("The Title arXiv Gave", ["Grace Hopper"], "The abstract arXiv gave.")
    assert paper.metadata_sources["title"] == "arxiv"


@pytest.mark.db
@pytest.mark.parametrize(
    ("record", "download", "status", "detail"),
    [
        (discovered(source_id="W8"), make_pdf(), "not_available", "OpenAlex lists no PDF for this paper."),
        (
            discovered(source_id="W8", pdf_url="https://repo.example.org/p.pdf"),
            DownloadError("the link leads to a web page, not a PDF file"),
            "failed",
            "Saved without the PDF: the link leads to a web page, not a PDF file",
        ),
        (
            discovered(source_id="W8", pdf_url="https://repo.example.org/p.pdf"),
            b"<html>a landing page</html>",
            "failed",
            "Saved without the PDF: the link didn't give a usable PDF",
        ),
    ],
)
def test_without_a_usable_pdf_the_paper_is_still_saved(
    db_session: Session, storage: LocalFileStorage, owner_id: uuid.UUID, sources: Discovery, record, download, status: str, detail: str
) -> None:
    openalex(sources).records = [record]
    fake, _ = downloads(download)
    result = discovery.save_paper(db_session, storage, sources, owner_id, "openalex", "W8", include_pdf=True, max_bytes=MAX_BYTES, download=fake)
    assert result.pdf_status == status
    assert result.pdf_detail.startswith(detail)
    assert result.paper.file is None and result.paper.openalex_id == "W8"
    assert list((storage.root).rglob("*.pdf")) == []  # nothing left behind


@pytest.mark.db
def test_an_unknown_workspace_is_refused_before_downloading(
    db_session: Session, storage: LocalFileStorage, owner_id: uuid.UUID, sources: Discovery
) -> None:
    openalex(sources).records = [ATTENTION]
    fake, calls = downloads(make_pdf())
    with pytest.raises(NotFoundError):
        discovery.save_paper(
            db_session, storage, sources, owner_id, "openalex", "W2626778328", include_pdf=True, max_bytes=MAX_BYTES, workspace_id=uuid.uuid4(), download=fake
        )
    assert calls == []
