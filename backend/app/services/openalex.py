"""OpenAlex (https://openalex.org): an open catalogue of ~480M scholarly works, every field.

The only code that knows OpenAlex's API. It turns a SearchQuery into a request to
GET https://api.openalex.org/works and each work into a DiscoveredPaper
(services/discovery.py), keeping only what OpenAlex actually said.

    mode      request
    topic     search=<text>                        title, abstract and full text, by relevance
    title     filter=title.search:<text>
    author    filter=raw_author_name.search:<text>  the names as printed on papers
    keywords  filter=title_and_abstract.search:<text>

    sort      relevance (default) · newest: publication_date:desc · most_cited: cited_by_count:desc
    paging    page, per_page (OpenAlex allows 200 a page; we ask for at most 50)

Shapes worth knowing:
  * The abstract comes as an *inverted index*, {"word": [positions]}, rebuilt here into
    text. OpenAlex leaves it out for many publishers (licensing): then it's None.
  * Ids are URLs ("https://openalex.org/W2626778328", "https://doi.org/10...."): stored
    as the bare, normalized id (services/identifiers.py).
  * An arXiv preprint shows up with arXiv's DOI (10.48550/arxiv.<id>) or in `ids` /
    its locations: that becomes `arxiv_id`, so it matches the same paper from arXiv.
  * `best_oa_location.pdf_url` is OpenAlex's best guess at a free PDF. It's often
    missing, and sometimes a web page rather than a file: saving checks the bytes.

Research Graph links (Session 4.6): `work_links(key)` looks up one work, by its OpenAlex id
("W2626778328") or a DOI ("doi:10.48550/arxiv.1706.03762"), and returns only its topics,
keywords and referenced works (WorkLinks). Topics and keywords are assigned by OpenAlex's
own classifier, with scores; referenced works are OpenAlex ids from its citation index.

Limits (2026): a usage-based daily budget, free. Without a key, every client on this
IP address shares $0.10 a day (a search costs $0.001: ~100 searches); a free key
(OPENALEX_API_KEY, from openalex.org/settings/api) gets its own $1. Looking up one work
by id is free. Over the budget or the per-second rate: 429. The budget resets at
midnight UTC; X-RateLimit-Reset says in how many seconds.
"""

import logging
import time
from dataclasses import dataclass
from typing import Any
from urllib.parse import quote

import httpx2
from pydantic import SecretStr

from app.services import identifiers
from app.services.discovery import MAX_AUTHORS, DiscoveredPaper, SearchPage, SearchQuery, SortOrder
from app.services.errors import SourceError

logger = logging.getLogger(__name__)

BASE_URL = "https://api.openalex.org"
USER_AGENT = "Axiom/0.1 (research paper library)"
# Only the fields we read: smaller responses, faster to parse.
FIELDS = (
    "id,doi,display_name,publication_year,publication_date,authorships,is_authors_truncated,"
    "abstract_inverted_index,ids,primary_location,best_oa_location,locations,open_access,type,cited_by_count"
)
FILTER_BY_MODE = {"title": "title.search", "author": "raw_author_name.search", "keywords": "title_and_abstract.search"}
SORT_PARAM = {"newest": "publication_date:desc", "most_cited": "cited_by_count:desc"}
LINK_FIELDS = "id,display_name,topics,keywords,referenced_works"
MAX_RESPONSE_BYTES = 8 * 1024 * 1024
MAX_ABSTRACT_WORDS = 5000
RETRY_DELAY = 1.0


@dataclass(frozen=True)
class WorkLinks:
    """What the Research Graph reads from one OpenAlex work (services/paper_openalex.py)."""

    work_id: str  # "W2626778328"
    title: str | None
    topics: tuple[dict[str, Any], ...]  # {"id": "T10181", "name", "score", "subfield", "field"}
    keywords: tuple[dict[str, Any], ...]  # {"id": "attention-mechanism", "name", "score"}
    referenced_works: tuple[str, ...]  # OpenAlex work ids, as OpenAlex lists them


class OpenAlexClient:
    name = "openalex"
    sorts: frozenset[SortOrder] = frozenset({"relevance", "newest", "most_cited"})

    def __init__(
        self,
        *,
        api_key: SecretStr | None = None,
        timeout_seconds: float = 20.0,
        transport: httpx2.BaseTransport | None = None,  # tests pass a MockTransport
        sleep=time.sleep,
    ) -> None:
        self._api_key = api_key
        self._sleep = sleep
        self._http = httpx2.Client(
            base_url=BASE_URL,
            transport=transport,
            timeout=httpx2.Timeout(timeout_seconds, connect=10.0),
            headers={"User-Agent": USER_AGENT, "Accept": "application/json"},
        )

    def search(self, query: SearchQuery) -> SearchPage:
        params: dict[str, str | int] = {"select": FIELDS, "page": query.page, "per_page": query.per_page}
        text = " ".join(query.text.split())
        if query.mode == "topic":
            params["search"] = text
        else:
            # In a filter, "," separates filters and "|" means OR: either would change the query.
            params["filter"] = f"{FILTER_BY_MODE[query.mode]}:{text.replace(',', ' ').replace('|', ' ')}"
        if query.sort in SORT_PARAM:
            params["sort"] = SORT_PARAM[query.sort]
        elif query.mode != "topic":
            params["sort"] = "relevance_score:desc"  # a filter search is otherwise unordered
        body = self._get("/works", params)
        meta = body.get("meta") if isinstance(body.get("meta"), dict) else {}
        works = body.get("results")
        if not isinstance(works, list):
            raise SourceError("bad_response", "OpenAlex sent a response Axiom couldn't read.")
        results = [paper for work in works if isinstance(work, dict) and (paper := parse_work(work)) is not None]
        total = meta.get("count") if isinstance(meta.get("count"), int) else len(results)
        return SearchPage(results=tuple(results), total=total, skipped=len(works) - len(results))

    def get(self, source_id: str) -> DiscoveredPaper | None:
        work_id = identifiers.normalize_openalex_id(source_id)
        if work_id is None:
            return None
        body = self._get(f"/works/{work_id}", {"select": FIELDS}, missing_ok=True)
        return parse_work(body) if body else None

    def work_links(self, key: str) -> WorkLinks | None:
        """One work's topics, keywords and references, by "W…" or "doi:…"; None if OpenAlex hasn't it.

        A lookup by id costs nothing from the daily budget (unlike a search).
        """
        # A DOI may contain characters with a meaning in a URL ("?", "#", "%"): escape them.
        body = self._get(f"/works/{quote(key, safe=':/')}", {"select": LINK_FIELDS}, missing_ok=True)
        return parse_links(body) if body else None

    # --- HTTP ---------------------------------------------------------------------------

    def _get(self, path: str, params: dict[str, str | int], *, missing_ok: bool = False) -> dict[str, Any]:
        if self._api_key is not None:
            # OpenAlex's documented way to send the key: a query parameter. Never logged.
            params = {**params, "api_key": self._api_key.get_secret_value()}
        for attempt in range(2):  # one retry, for what may pass: an outage blip, a timeout, a per-second limit
            try:
                response = self._http.get(path, params=params)
            except httpx2.TimeoutException as error:
                if attempt == 0:
                    self._sleep(RETRY_DELAY)
                    continue
                raise SourceError("timeout", "OpenAlex didn't answer in time. Try again.") from error
            except httpx2.TransportError as error:
                if attempt == 0:
                    self._sleep(RETRY_DELAY)
                    continue
                raise SourceError("unavailable", "OpenAlex couldn't be reached. Check the connection and try again.") from error

            if response.status_code == 200:
                if len(response.content) > MAX_RESPONSE_BYTES:
                    raise SourceError("bad_response", "OpenAlex sent a response too large to read.")
                try:
                    body = response.json()
                except ValueError as error:
                    raise SourceError("bad_response", "OpenAlex sent a response Axiom couldn't read.") from error
                if not isinstance(body, dict):
                    raise SourceError("bad_response", "OpenAlex sent a response Axiom couldn't read.")
                return body
            if response.status_code == 404 and missing_ok:
                return {}
            error = classify(response)
            short_wait = error.code == "rate_limited" and (error.retry_after or 0) <= 2
            if attempt == 0 and (response.status_code >= 500 or short_wait):
                self._sleep(max(RETRY_DELAY, error.retry_after or 0))
                continue
            raise error
        raise AssertionError("unreachable")


def classify(response: httpx2.Response) -> SourceError:
    """An OpenAlex error response as a SourceError (never its raw body, which may echo the key)."""
    status = response.status_code
    if status == 429:
        remaining = _float(response.headers.get("x-ratelimit-remaining-usd"))
        reset = _float(response.headers.get("x-ratelimit-reset"))
        if remaining is not None and remaining <= 0:
            hours = f" (in about {max(1, round(reset / 3600))} h)" if reset else ""
            return SourceError(
                "quota_exhausted",
                f"OpenAlex's free daily budget for this server is used up. It resets at midnight UTC{hours}. "
                "A free OpenAlex API key gives a larger budget, or search arXiv meanwhile.",
                retry_after=reset,
            )
        retry_after = _float(response.headers.get("retry-after")) or 1.0
        return SourceError("rate_limited", "OpenAlex is limiting requests. Wait a moment and try again.", retry_after=retry_after)
    if status in (401, 403):
        return SourceError("unavailable", "OpenAlex refused the request. Check OPENALEX_API_KEY in the server's settings.")
    if status == 400:
        return SourceError("bad_response", "OpenAlex couldn't run this search. Try different words.")
    if status >= 500:
        return SourceError("unavailable", "OpenAlex is unavailable right now. Try again shortly.")
    return SourceError("bad_response", f"OpenAlex answered with an unexpected status ({status}).")


def _float(value: str | None) -> float | None:
    try:
        return float(value) if value is not None else None
    except ValueError:
        return None


# --- parsing ------------------------------------------------------------------------------


def parse_work(work: dict[str, Any]) -> DiscoveredPaper | None:
    """A work as a DiscoveredPaper, or None if it has no usable id or title."""
    openalex_id = identifiers.normalize_openalex_id(_str(work.get("id")) or "")
    title = " ".join((_str(work.get("display_name")) or "").split())
    if openalex_id is None or not title:
        return None

    doi = identifiers.normalize_doi(_str(work.get("doi")) or "")
    arxiv_id = _arxiv_id(work, doi)
    authorships = work.get("authorships") if isinstance(work.get("authorships"), list) else []
    authors = []
    for authorship in authorships:
        if not isinstance(authorship, dict):
            continue
        author = authorship.get("author") if isinstance(authorship.get("author"), dict) else {}
        name = _str(author.get("display_name")) or _str(authorship.get("raw_author_name"))
        if name and name.strip():
            authors.append(" ".join(name.split()))

    primary = _dict(work.get("primary_location"))
    best_oa = _dict(work.get("best_oa_location"))
    source = _dict(primary.get("source"))
    open_access = _dict(work.get("open_access"))
    pdf_url = _web_url(best_oa.get("pdf_url")) or _web_url(primary.get("pdf_url"))
    if pdf_url is None and arxiv_id:
        pdf_url = f"https://arxiv.org/pdf/{arxiv_id}"  # arXiv serves every paper's PDF at this address
    year = work.get("publication_year")
    cited = work.get("cited_by_count")

    return DiscoveredPaper(
        source="openalex",
        source_id=openalex_id,
        title=title,
        authors=tuple(authors[:MAX_AUTHORS]),
        authors_truncated=bool(work.get("is_authors_truncated")) or len(authors) > MAX_AUTHORS,
        abstract=abstract_from_index(work.get("abstract_inverted_index")),
        publication_date=_iso_date(work.get("publication_date")),
        publication_year=year if isinstance(year, int) else None,
        venue=_str(source.get("display_name")),
        doi=doi,
        arxiv_id=arxiv_id,
        openalex_id=openalex_id,
        url=_web_url(primary.get("landing_page_url")) or (f"https://doi.org/{doi}" if doi else f"https://openalex.org/{openalex_id}"),
        pdf_url=pdf_url,
        open_access=open_access.get("is_oa") if isinstance(open_access.get("is_oa"), bool) else None,
        cited_by_count=cited if isinstance(cited, int) else None,
        kind=_str(work.get("type")),
    )


def parse_links(work: dict[str, Any]) -> WorkLinks | None:
    """A work's graph links, or None without a usable id. Malformed entries are skipped."""
    work_id = identifiers.normalize_openalex_id(_str(work.get("id")) or "")
    if work_id is None:
        return None
    topics = []
    for topic in work.get("topics") or []:
        if not isinstance(topic, dict):
            continue
        topic_id = (_str(topic.get("id")) or "").rsplit("/", 1)[-1]
        name = _str(topic.get("display_name"))
        score = topic.get("score")
        if topic_id and name and isinstance(score, int | float):
            topics.append({
                "id": topic_id, "name": " ".join(name.split()), "score": round(float(score), 4),
                "subfield": _str(_dict(topic.get("subfield")).get("display_name")),
                "field": _str(_dict(topic.get("field")).get("display_name")),
            })
    keywords = []
    for keyword in work.get("keywords") or []:
        if not isinstance(keyword, dict):
            continue
        keyword_id = (_str(keyword.get("id")) or "").rsplit("/", 1)[-1]
        name = _str(keyword.get("display_name"))
        score = keyword.get("score")
        if keyword_id and name and isinstance(score, int | float):
            keywords.append({"id": keyword_id, "name": " ".join(name.split()), "score": round(float(score), 4)})
    references = []
    for reference in work.get("referenced_works") or []:
        if isinstance(reference, str) and (ref_id := identifiers.normalize_openalex_id(reference)) and ref_id not in references:
            references.append(ref_id)
    title = " ".join((_str(work.get("display_name")) or "").split()) or None
    return WorkLinks(work_id=work_id, title=title, topics=tuple(topics), keywords=tuple(keywords), referenced_works=tuple(references))


def abstract_from_index(index: object) -> str | None:
    """Rebuild text from OpenAlex's inverted index: {"Deep": [0], "learning": [1, 7]} → "Deep learning ..."."""
    if not isinstance(index, dict) or not index:
        return None
    words: dict[int, str] = {}
    for word, positions in index.items():
        if not isinstance(word, str) or not isinstance(positions, list):
            continue
        for position in positions:
            if isinstance(position, int) and 0 <= position < MAX_ABSTRACT_WORDS:
                words[position] = word
    text = " ".join(words[position] for position in sorted(words))
    return " ".join(text.split()) or None


def _arxiv_id(work: dict[str, Any], doi: str | None) -> str | None:
    if doi and (from_doi := identifiers.arxiv_id_from_doi(doi)):
        return from_doi
    ids = _dict(work.get("ids"))
    if (value := _str(ids.get("arxiv"))) and (arxiv_id := identifiers.normalize_arxiv_id(value)):
        return arxiv_id
    for location in work.get("locations") or []:
        if not isinstance(location, dict):
            continue
        for key in ("landing_page_url", "pdf_url"):
            url = _str(location.get(key)) or ""
            if "arxiv.org/" in url and (arxiv_id := identifiers.normalize_arxiv_id(url)):
                return arxiv_id
    return None


def _str(value: object) -> str | None:
    return value if isinstance(value, str) and value.strip() else None


def _dict(value: object) -> dict[str, Any]:
    return value if isinstance(value, dict) else {}


def _web_url(value: object) -> str | None:
    url = _str(value)
    return url if url and url.startswith(("https://", "http://")) and len(url) <= 2048 else None


def _iso_date(value: object) -> str | None:
    date = _str(value)
    return date[:10] if date and len(date) >= 4 and date[:4].isdigit() else None
