"""arXiv (https://arxiv.org): open preprints in physics, maths, CS, statistics and more.

The only code that knows arXiv's API: GET https://export.arxiv.org/api/query, which
answers in Atom XML (a feed of <entry> elements). Each entry becomes a DiscoveredPaper
(services/discovery.py).

    mode      search_query (each word must match: AND)
    topic     all:word         every field arXiv indexes (title, abstract, authors, comments...)
    title     ti:"the words" OR (ti:word AND ...)   the exact phrase ranks first
    author    au:word          arXiv matches surnames and initials: "vaswani", "a vaswani"
    keywords  (ti:word OR abs:word)

Common words ("is", "the", "of": Lucene's English stopwords) are left out of the
required words: arXiv doesn't index them in titles, so requiring one matches nothing
(measured: ti:attention AND ti:is AND ti:need → 0 results). A quoted phrase keeps them.

    sort      relevance (default) · newest: submittedDate, descending. No citation counts.
    paging    start (0-based offset), max_results

The words are reduced to letters, digits and . - ' before they're put in the query:
arXiv's query language has operators (AND, OR, ANDNOT), field prefixes, quotes and
parentheses, and a user's text must never become any of them.

Usage terms (https://info.arxiv.org/help/api/tou.html): at most one request every
three seconds, on one connection. `ArxivClient` enforces that for the whole process:
a request waits for its turn (at most ~3 s). arXiv may still answer 429/503 "Rate
exceeded" when it's busy; that's a SourceError, never retried in a loop.

XML from outside is parsed with the standard library's ElementTree. Its expat parser
doesn't fetch external entities and (since expat 2.4.1, bundled with Python 3.14)
refuses entity-expansion bombs; the body is also capped at MAX_RESPONSE_BYTES first.

Every arXiv paper has a PDF at https://arxiv.org/pdf/<id> (the latest version), and
arXiv registers the DOI 10.48550/arXiv.<id> for it; `doi` here is only the DOI the
authors gave for the published version (<arxiv:doi>), when they gave one.
"""

import logging
import re
import threading
import time
from collections.abc import Callable
from xml.etree import ElementTree

import httpx2

from app.services import identifiers
from app.services.discovery import DiscoveredPaper, SearchPage, SearchQuery, SortOrder
from app.services.errors import SourceError

logger = logging.getLogger(__name__)

API_URL = "https://export.arxiv.org/api/query"
USER_AGENT = "Axiom/0.1 (research paper library)"
SPACING_SECONDS = 3.0
MAX_TERMS = 20
MAX_RESPONSE_BYTES = 8 * 1024 * 1024
NS = {"atom": "http://www.w3.org/2005/Atom", "opensearch": "http://a9.com/-/spec/opensearch/1.1/", "arxiv": "http://arxiv.org/schemas/atom"}
TERM = re.compile(r"[\w][\w.'\-]*")  # \w is Unicode: "Schrödinger", "Erdős" stay whole
FIELD_BY_MODE = {"topic": "all", "title": "ti", "author": "au"}
# Lucene's default English stopwords, which arXiv's search leaves out of its title index.
STOPWORDS = frozenset(
    "a an and are as at be but by for if in into is it no not of on or such that the their then there these they this to was will with".split()
)


class ArxivClient:
    name = "arxiv"
    sorts: frozenset[SortOrder] = frozenset({"relevance", "newest"})

    def __init__(
        self,
        *,
        timeout_seconds: float = 20.0,
        transport: httpx2.BaseTransport | None = None,  # tests pass a MockTransport
        clock: Callable[[], float] = time.monotonic,
        sleep: Callable[[float], None] = time.sleep,
        spacing_seconds: float = SPACING_SECONDS,
    ) -> None:
        self._clock = clock
        self._sleep = sleep
        self._spacing = spacing_seconds
        self._turn = threading.Lock()  # one request at a time, for the whole process
        self._last_request: float | None = None
        self._http = httpx2.Client(
            transport=transport,
            timeout=httpx2.Timeout(timeout_seconds, connect=10.0),
            headers={"User-Agent": USER_AGENT},
        )

    def search(self, query: SearchQuery) -> SearchPage:
        params = {
            "search_query": build_query(query.text, query.mode),
            "start": (query.page - 1) * query.per_page,
            "max_results": query.per_page,
        }
        if query.sort == "newest":
            params |= {"sortBy": "submittedDate", "sortOrder": "descending"}
        else:
            params |= {"sortBy": "relevance", "sortOrder": "descending"}
        feed = self._fetch(params)
        entries = feed.findall("atom:entry", NS)
        _raise_if_error(entries)
        results = [paper for entry in entries if (paper := parse_entry(entry)) is not None]
        total_text = feed.findtext("opensearch:totalResults", default="", namespaces=NS).strip()
        total = int(total_text) if total_text.isdigit() else len(results)
        return SearchPage(results=tuple(results), total=total, skipped=len(entries) - len(results))

    def get(self, source_id: str) -> DiscoveredPaper | None:
        arxiv_id = identifiers.normalize_arxiv_id(source_id)
        if arxiv_id is None:
            return None
        feed = self._fetch({"id_list": arxiv_id, "max_results": 1})
        for entry in feed.findall("atom:entry", NS):
            if _is_error(entry):
                return None  # arXiv reports an unknown id as an "error" entry
            paper = parse_entry(entry)
            if paper is not None and paper.arxiv_id == arxiv_id:
                return paper
        return None

    # --- HTTP ---------------------------------------------------------------------------

    def _fetch(self, params: dict[str, str | int]) -> ElementTree.Element:
        with self._turn:
            if self._last_request is not None:
                wait = self._last_request + self._spacing - self._clock()
                if wait > 0:
                    self._sleep(wait)
            try:
                response = self._http.get(API_URL, params=params)
            except httpx2.TimeoutException as error:
                raise SourceError("timeout", "arXiv didn't answer in time. Try again.") from error
            except httpx2.TransportError as error:
                raise SourceError("unavailable", "arXiv couldn't be reached. Check the connection and try again.") from error
            finally:
                self._last_request = self._clock()

        if response.status_code == 429 or (response.status_code == 503 and b"rate exceeded" in response.content.lower()):
            raise SourceError("rate_limited", "arXiv is limiting requests. Wait a few seconds and try again.", retry_after=SPACING_SECONDS)
        if response.status_code >= 500:
            raise SourceError("unavailable", "arXiv is unavailable right now. Try again shortly.")
        if response.status_code == 400:
            raise SourceError("bad_response", "arXiv couldn't run this search. Try different words.")
        if response.status_code != 200:
            raise SourceError("bad_response", f"arXiv answered with an unexpected status ({response.status_code}).")
        if len(response.content) > MAX_RESPONSE_BYTES:
            raise SourceError("bad_response", "arXiv sent a response too large to read.")
        try:
            root = ElementTree.fromstring(response.content)
        except ElementTree.ParseError as error:
            raise SourceError("bad_response", "arXiv sent a response Axiom couldn't read.") from error
        if root.tag != f"{{{NS['atom']}}}feed":
            raise SourceError("bad_response", "arXiv sent a response Axiom couldn't read.")
        return root


def build_query(text: str, mode: str) -> str:
    """A user's words as an arXiv search_query: each word, in the mode's field, all required."""
    words = [term.lower() for term in TERM.findall(text)][:MAX_TERMS]
    if not words:
        raise ValueError("no searchable words")  # the API schema requires a letter or digit
    terms = [word for word in words if word not in STOPWORDS] or words
    if mode == "keywords":
        return " AND ".join(f"(ti:{term} OR abs:{term})" for term in terms)
    required = " AND ".join(f"{FIELD_BY_MODE[mode]}:{term}" for term in terms)
    if mode == "title" and len(words) > 1:
        # The words contain no quotes (TERM), so the phrase can't be broken out of.
        return f'ti:"{" ".join(words)}" OR ({required})'
    return required


def _is_error(entry: ElementTree.Element) -> bool:
    return "/api/errors" in entry.findtext("atom:id", default="", namespaces=NS)


def _raise_if_error(entries: list[ElementTree.Element]) -> None:
    for entry in entries:
        if _is_error(entry):
            logger.info("arXiv refused a query: %s", _text(entry, "atom:summary"))
            raise SourceError("bad_response", "arXiv couldn't run this search. Try different words.")


def parse_entry(entry: ElementTree.Element) -> DiscoveredPaper | None:
    """An Atom entry as a DiscoveredPaper, or None if it has no arXiv id or title."""
    arxiv_id = identifiers.normalize_arxiv_id(_text(entry, "atom:id") or "")
    title = _text(entry, "atom:title")
    if arxiv_id is None or not title:
        return None
    authors = tuple(name for author in entry.findall("atom:author", NS) if (name := _text(author, "atom:name")))
    published = _text(entry, "atom:published") or ""
    date = published[:10] if re.match(r"^\d{4}-\d{2}-\d{2}", published) else None
    doi_text = _text(entry, "arxiv:doi")
    return DiscoveredPaper(
        source="arxiv",
        source_id=arxiv_id,
        title=title,
        authors=authors,
        abstract=_text(entry, "atom:summary"),
        publication_date=date,  # the first version's submission date
        publication_year=int(date[:4]) if date else None,
        venue=_text(entry, "arxiv:journal_ref"),  # the authors' reference to the published version, if any
        doi=identifiers.normalize_doi(doi_text) if doi_text else None,
        arxiv_id=arxiv_id,
        url=f"https://arxiv.org/abs/{arxiv_id}",
        pdf_url=f"https://arxiv.org/pdf/{arxiv_id}",
        open_access=True,
        kind="preprint",
    )


def _text(element: ElementTree.Element, path: str) -> str | None:
    """The element's text with whitespace collapsed (arXiv wraps titles and abstracts), or None."""
    value = element.findtext(path, default="", namespaces=NS)
    value = " ".join(value.split())
    return value or None
