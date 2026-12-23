"""Research discovery: search external academic sources, save what you choose to the Library.

    search(db, discovery, owner_id, "openalex", SearchQuery("graph neural networks"))
        -> (SearchPage, {source_id: library paper id})
    save_paper(db, storage, discovery, owner_id, "arxiv", "1706.03762", include_pdf=True, ...)
        -> SaveResult(paper, pdf_status, pdf_detail)

Two sources, chosen in Session 4.1 (docs/ARCHITECTURE.md §6.16), each behind the
`ResearchSource` interface below, so this module never sees a URL or a response
format (services/openalex.py and services/arxiv.py are the only code that does):

    OpenAlex  ~480M works in every field, journals and conferences, with DOIs, venues
              and citation counts. A PDF link only when an open-access copy is known.
    arXiv     preprints (physics, maths, CS, statistics...), newest versions first,
              and always a PDF.

Both answer with the same record (`DiscoveredPaper`): what the source gave, nothing
filled in. A field the source doesn't have is None, never guessed.

What this module adds on top of the sources:

  * a cache (`TTLCache`), so paging back or repeating a search costs neither the
    OpenAlex budget nor arXiv's three-second spacing; and every record a search
    returned is kept, so saving it needs no second request;
  * single flight: identical searches that arrive together (two tabs, a double
    click, React's development StrictMode running every effect twice) wait for the
    first one and share its answer, instead of each asking the source;
  * "already in your Library": a result matches a paper with the same DOI, arXiv id
    or OpenAlex id (normalized the same way everywhere: services/identifiers.py);
  * saving: the record is taken from the server's own fetch (cache or a fresh lookup
    by id), **never from the client**, which could send anything, a fake title or a
    PDF URL pointing inside our network. Duplicates are refused by the Library's
    unique constraints on (owner_id, doi / arxiv_id / openalex_id).
  * a PDF only when the user asks for it, through services/pdf_download.py, then the
    same upload path as a file from the user's disk (papers.upload_pdf). If the link
    doesn't give a PDF, the paper is saved without one and the result says why.
"""

import logging
import threading
import time
import uuid
from collections import OrderedDict
from collections.abc import Callable, Iterable, Mapping
from dataclasses import dataclass, field
from typing import Literal, Protocol

from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.models import Paper
from app.services import papers
from app.services.errors import ConflictError, InvalidFileError, NotFoundError, UnsupportedFileTypeError
from app.services.pdf_download import DownloadError, download_pdf
from app.services.workspaces import get_workspace
from app.storage import LocalFileStorage

logger = logging.getLogger(__name__)

SourceName = Literal["openalex", "arxiv"]
SearchMode = Literal["topic", "title", "author", "keywords"]
SortOrder = Literal["relevance", "newest", "most_cited"]
PdfStatus = Literal["saved", "not_requested", "not_available", "failed"]

MAX_PER_PAGE = 50
# The deepest a search can page: a person reads tens of results, not thousands, and
# deep pages are the expensive ones for the sources. Refine the search instead.
MAX_RESULTS = 1000
MAX_QUERY_LENGTH = 300
MAX_AUTHORS = 100  # OpenAlex's own cut-off for author lists in search results
# The Library's column and edit limits (models/paper.py, schemas/papers.py).
MAX_TITLE, MAX_AUTHOR, MAX_ABSTRACT, MAX_VENUE, MAX_URL = 500, 200, 10_000, 300, 2048


@dataclass(frozen=True)
class SearchQuery:
    """What to search for. `mode` says where the words must appear:

    topic     anywhere the source searches (title, abstract, and full text where it has it), by relevance
    title     in the title
    author    in an author's name
    keywords  every word in the title or abstract
    """

    text: str
    mode: SearchMode = "topic"
    sort: SortOrder = "relevance"
    page: int = 1  # 1-based
    per_page: int = 20

    def __post_init__(self) -> None:
        # Programming errors: the API schema validates first (schemas/discovery.py).
        if not self.text.strip() or len(self.text) > MAX_QUERY_LENGTH:
            raise ValueError("query must be 1–300 characters")
        if not 1 <= self.per_page <= MAX_PER_PAGE or self.page < 1 or self.page * self.per_page > MAX_RESULTS:
            raise ValueError(f"page × per_page must stay within {MAX_RESULTS} results")


@dataclass(frozen=True)
class DiscoveredPaper:
    """One paper as a source describes it. None means "the source didn't say"."""

    source: SourceName
    source_id: str  # the source's own id: "W2626778328", "1706.03762"
    title: str
    authors: tuple[str, ...] = ()
    authors_truncated: bool = False  # the source listed only the first MAX_AUTHORS
    abstract: str | None = None
    publication_date: str | None = None  # ISO 8601 date (YYYY-MM-DD), as the source gives it
    publication_year: int | None = None
    venue: str | None = None  # journal, conference or (arXiv) the journal reference
    doi: str | None = None
    arxiv_id: str | None = None
    openalex_id: str | None = None
    url: str | None = None  # the paper's page at the source or publisher
    pdf_url: str | None = None  # a link the source says leads to a PDF (not checked until saved)
    open_access: bool | None = None
    cited_by_count: int | None = None
    kind: str | None = None  # the source's type: article, preprint, book-chapter...


@dataclass(frozen=True)
class SearchPage:
    results: tuple[DiscoveredPaper, ...]
    total: int  # how many works the source says match (it may only page through MAX_RESULTS)
    skipped: int = 0  # records left out because the source gave them no title


class ResearchSource(Protocol):
    """An external academic source. Implementations raise SourceError (services/errors.py)."""

    name: SourceName
    sorts: frozenset[SortOrder]  # the orders this source can sort by

    def search(self, query: SearchQuery) -> SearchPage: ...

    def get(self, source_id: str) -> DiscoveredPaper | None:
        """The record with this id, or None if the source has none."""
        ...


class TTLCache:
    """A small in-memory cache: entries expire after `seconds`; the oldest go first when full.

    Per process (each API worker has its own), lost on restart: it saves requests,
    it isn't a store. Thread-safe, because FastAPI runs sync routes in a thread pool.
    """

    def __init__(self, seconds: float, max_entries: int = 500, clock: Callable[[], float] = time.monotonic) -> None:
        self.seconds = seconds
        self.max_entries = max_entries
        self._clock = clock
        self._entries: OrderedDict[object, tuple[float, object]] = OrderedDict()
        self._lock = threading.Lock()

    def get(self, key: object) -> object | None:
        with self._lock:
            entry = self._entries.get(key)
            if entry is None:
                return None
            if entry[0] <= self._clock():
                del self._entries[key]
                return None
            return entry[1]

    def put(self, key: object, value: object) -> None:
        if self.seconds <= 0:
            return
        with self._lock:
            self._entries[key] = (self._clock() + self.seconds, value)
            self._entries.move_to_end(key)
            while len(self._entries) > self.max_entries:
                self._entries.popitem(last=False)

    def clear(self) -> None:
        with self._lock:
            self._entries.clear()


@dataclass
class Discovery:
    """The configured sources and their cache: one per process (api/deps.get_discovery)."""

    sources: Mapping[str, ResearchSource]
    cache: TTLCache = field(default_factory=lambda: TTLCache(600))
    # One lock per search being fetched right now (single flight); removed when it's done.
    _inflight: dict[object, threading.Lock] = field(default_factory=dict, init=False, repr=False)
    _inflight_guard: threading.Lock = field(default_factory=threading.Lock, init=False, repr=False)

    def source(self, name: str) -> ResearchSource:
        if name not in self.sources:
            raise ValueError(f"Unknown source: {name!r}")  # the API schema only allows known names
        return self.sources[name]

    def search(self, name: str, query: SearchQuery) -> tuple[SearchPage, bool]:
        """A page of results, and whether it came from the cache."""
        key = ("search", name, query)
        cached = self.cache.get(key)
        if isinstance(cached, SearchPage):
            return cached, True
        with self._inflight_guard:
            lock = self._inflight.setdefault(key, threading.Lock())
        with lock:  # a second identical search waits here for the first...
            cached = self.cache.get(key)  # ...and finds its answer
            if isinstance(cached, SearchPage):
                return cached, True
            try:
                page = self.source(name).search(query)
            finally:
                with self._inflight_guard:
                    self._inflight.pop(key, None)
            self.cache.put(key, page)
            for record in page.results:  # so saving one of them needs no second request
                self.cache.put(("record", name, record.source_id), record)
        return page, False

    def record(self, name: str, source_id: str) -> DiscoveredPaper:
        """The source's record with this id, from the cache or a fresh lookup. NotFoundError if none."""
        key = ("record", name, source_id)
        cached = self.cache.get(key)
        if isinstance(cached, DiscoveredPaper):
            return cached
        record = self.source(name).get(source_id)
        if record is None:
            raise NotFoundError(f"{SOURCE_TITLES.get(name, name)} has no paper with the id {source_id}.")
        self.cache.put(key, record)
        return record


SOURCE_TITLES = {"openalex": "OpenAlex", "arxiv": "arXiv"}


# --- searching -----------------------------------------------------------------------------


def search(
    db: Session, discovery: Discovery, owner_id: uuid.UUID, source: str, query: SearchQuery
) -> tuple[SearchPage, dict[str, uuid.UUID], bool]:
    """One page of results, which of them are already in the user's Library, and whether it was cached.

    Raises SourceError when the source can't answer, ValueError for a sort the source
    doesn't offer (the API schema checks that first).
    """
    if query.sort not in discovery.source(source).sorts:
        raise ValueError(f"{source} can't sort by {query.sort}")
    page, cached = discovery.search(source, query)
    return page, library_matches(db, owner_id, page.results), cached


def library_matches(db: Session, owner_id: uuid.UUID, records: Iterable[DiscoveredPaper]) -> dict[str, uuid.UUID]:
    """{source_id: paper id} for each record whose DOI, arXiv id or OpenAlex id is already in the Library.

    One query for the whole page. A record matches through any of its identifiers:
    an OpenAlex record carries the arXiv id of a preprint, so the same paper found
    in arXiv, OpenAlex or uploaded as a PDF (with its arXiv id detected) is one paper.
    """
    records = list(records)
    dois = {r.doi for r in records if r.doi}
    arxiv_ids = {r.arxiv_id for r in records if r.arxiv_id}
    openalex_ids = {r.openalex_id for r in records if r.openalex_id}
    conditions = []
    if dois:
        conditions.append(Paper.doi.in_(dois))
    if arxiv_ids:
        conditions.append(Paper.arxiv_id.in_(arxiv_ids))
    if openalex_ids:
        conditions.append(Paper.openalex_id.in_(openalex_ids))
    if not conditions:
        return {}
    rows = db.execute(
        select(Paper.id, Paper.doi, Paper.arxiv_id, Paper.openalex_id).where(Paper.owner_id == owner_id, or_(*conditions))
    ).all()
    by_id: dict[tuple[str, str], uuid.UUID] = {}
    for row in rows:
        for kind in ("doi", "arxiv_id", "openalex_id"):
            if value := getattr(row, kind):
                by_id.setdefault((kind, value), row.id)
    matches = {}
    for record in records:
        for kind in ("doi", "arxiv_id", "openalex_id"):
            value = getattr(record, kind)
            if value and (kind, value) in by_id:
                matches[record.source_id] = by_id[(kind, value)]
                break
    return matches


# --- saving --------------------------------------------------------------------------------


@dataclass(frozen=True)
class SaveResult:
    paper: Paper
    pdf_status: PdfStatus
    pdf_detail: str | None = None  # why there is no PDF, in words a user can act on


def save_paper(
    db: Session,
    storage: LocalFileStorage,
    discovery: Discovery,
    owner_id: uuid.UUID,
    source: str,
    source_id: str,
    *,
    include_pdf: bool,
    max_bytes: int,
    workspace_id: uuid.UUID | None = None,
    download: Callable[[str, int], object] | None = None,  # tests pass a fake; default: download_pdf
) -> SaveResult:
    """Save a discovered paper to the user's Library: its record, and its PDF if asked and available.

    Raises NotFoundError (no such record at the source, or an unknown workspace),
    ConflictError (already in the Library), SourceError (the source can't answer).
    A PDF that can't be fetched or isn't a PDF doesn't fail the save: the paper is
    saved without it, and `pdf_status` / `pdf_detail` say what happened.
    """
    record = discovery.record(source, source_id)
    if existing := library_matches(db, owner_id, [record]):
        title = db.scalar(select(Paper.title).where(Paper.id == existing[record.source_id]))
        raise ConflictError(f"This paper is already in your Library as {title!r}.")
    if workspace_id is not None:
        get_workspace(db, owner_id, workspace_id)  # before any download: a bad id costs nothing

    metadata = library_fields(record)
    if not include_pdf:
        return SaveResult(papers.create_paper(db, owner_id, metadata, metadata_source=source, workspace_id=workspace_id), "not_requested")
    if record.pdf_url is None:
        paper = papers.create_paper(db, owner_id, metadata, metadata_source=source, workspace_id=workspace_id)
        return SaveResult(paper, "not_available", f"{SOURCE_TITLES[source]} lists no PDF for this paper.")

    try:
        pdf = (download or download_pdf)(record.pdf_url, max_bytes)
    except DownloadError as error:
        logger.info("PDF for %s %s not downloaded: %s", source, source_id, error)
        paper = papers.create_paper(db, owner_id, metadata, metadata_source=source, workspace_id=workspace_id)
        return SaveResult(paper, "failed", f"Saved without the PDF: {error}")
    try:
        paper = papers.upload_pdf(
            db,
            storage,
            owner_id,
            source=pdf,  # type: ignore[arg-type]  # a file object (SpooledTemporaryFile)
            filename=f"{_file_stem(record)}.pdf",
            content_type="application/pdf",
            max_bytes=max_bytes,
            workspace_id=workspace_id,
            metadata=metadata,
            metadata_source=source,
        )
    except (UnsupportedFileTypeError, InvalidFileError) as error:
        # The same checks as a file from the user's disk: the bytes must be a PDF.
        paper = papers.create_paper(db, owner_id, metadata, metadata_source=source, workspace_id=workspace_id)
        return SaveResult(paper, "failed", f"Saved without the PDF: the link didn't give a usable PDF ({error.message})")
    finally:
        close = getattr(pdf, "close", None)
        if close is not None:
            close()
    return SaveResult(paper, "saved")


def library_fields(record: DiscoveredPaper) -> dict[str, object]:
    """The record as Library fields: only what the source gave, cut to the Library's limits."""
    year = record.publication_year if record.publication_year and 1000 <= record.publication_year <= 2100 else None
    url = record.url if record.url and record.url.startswith(("https://", "http://")) and len(record.url) <= MAX_URL else None
    return {
        "title": _cut(record.title, MAX_TITLE),
        "authors": [_cut(name, MAX_AUTHOR) for name in record.authors[:MAX_AUTHORS] if name.strip()],
        "abstract": _cut(record.abstract, MAX_ABSTRACT),
        "publication_year": year,
        "venue": _cut(record.venue, MAX_VENUE),
        "doi": record.doi,
        "arxiv_id": record.arxiv_id,
        "openalex_id": record.openalex_id,
        "url": url,
    }


def _cut(text: str | None, limit: int) -> str | None:
    """Whitespace collapsed, and cut at a word boundary if it's longer than the column allows."""
    if text is None:
        return None
    text = " ".join(text.split())
    if len(text) <= limit:
        return text or None
    return text[: limit - 1].rsplit(" ", 1)[0] + "…"


def _file_stem(record: DiscoveredPaper) -> str:
    """A filename for the stored PDF's record ("1706.03762", "W2626778328"); never a path."""
    stem = record.arxiv_id or record.openalex_id or record.source_id
    return stem.replace("/", "_")
