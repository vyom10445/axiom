"""OpenAlex client (services/openalex.py): requests, parsing, limits. No network: MockTransport."""

import httpx2
import pytest
from pydantic import SecretStr

from app.services.discovery import SearchQuery
from app.services.errors import SourceError
from app.services.openalex import OpenAlexClient, abstract_from_index, parse_links, parse_work

# The shape OpenAlex really returns (trimmed from a live response, Session 4.1).
WORK = {
    "id": "https://openalex.org/W2626778328",
    "doi": "https://doi.org/10.48550/arxiv.1706.03762",
    "display_name": "Attention Is All You Need",
    "publication_year": 2017,
    "publication_date": "2017-06-12",
    "authorships": [
        {"author": {"display_name": "Ashish Vaswani"}, "raw_author_name": "Ashish Vaswani"},
        {"author": {"display_name": None}, "raw_author_name": "Noam  Shazeer"},
    ],
    "is_authors_truncated": False,
    "abstract_inverted_index": {"The": [0], "dominant": [1], "models": [3], "sequence": [2]},
    "ids": {"openalex": "https://openalex.org/W2626778328", "arxiv": "https://arxiv.org/abs/1706.03762"},
    "primary_location": {
        "landing_page_url": "https://proceedings.neurips.cc/paper/2017/hash/x-Abstract.html",
        "pdf_url": None,
        "source": {"display_name": "neural information processing systems"},
    },
    "best_oa_location": {"pdf_url": None},
    "open_access": {"is_oa": True},
    "type": "conference-paper",
    "cited_by_count": 137102,
}


def make_client(*responses, api_key: str | None = None):
    sent: list[httpx2.Request] = []
    queue = list(responses)

    def handler(request: httpx2.Request) -> httpx2.Response:
        sent.append(request)
        item = queue.pop(0)
        if isinstance(item, Exception):
            raise item
        return item

    slept: list[float] = []
    client = OpenAlexClient(
        api_key=SecretStr(api_key) if api_key else None, transport=httpx2.MockTransport(handler), sleep=slept.append
    )
    return client, sent, slept


def page(*works: dict, count: int = 2) -> httpx2.Response:
    return httpx2.Response(200, json={"meta": {"count": count}, "results": list(works)})


def test_a_work_keeps_exactly_what_openalex_said() -> None:
    paper = parse_work(WORK)
    assert paper is not None
    assert (paper.source, paper.source_id, paper.openalex_id) == ("openalex", "W2626778328", "W2626778328")
    assert paper.title == "Attention Is All You Need"
    assert paper.authors == ("Ashish Vaswani", "Noam Shazeer")  # raw name when display_name is missing
    assert paper.abstract == "The dominant sequence models"  # rebuilt in position order
    assert paper.doi == "10.48550/arxiv.1706.03762"
    assert paper.arxiv_id == "1706.03762"  # from arXiv's DOI: the same paper as the arXiv record
    assert paper.venue == "neural information processing systems"
    assert paper.url.startswith("https://proceedings.neurips.cc/")
    # No PDF link from OpenAlex, but an arXiv preprint always has one.
    assert paper.pdf_url == "https://arxiv.org/pdf/1706.03762"
    assert (paper.publication_date, paper.publication_year, paper.cited_by_count, paper.kind) == (
        "2017-06-12",
        2017,
        137102,
        "conference-paper",
    )


def test_missing_metadata_stays_missing() -> None:
    paper = parse_work({"id": "https://openalex.org/W1", "display_name": "Only a title", "doi": None, "authorships": None})
    assert paper is not None
    assert paper.authors == ()
    assert paper.abstract is None  # OpenAlex leaves out many publishers' abstracts
    assert (paper.doi, paper.arxiv_id, paper.pdf_url, paper.venue, paper.publication_year) == (None, None, None, None, None)
    assert paper.url == "https://openalex.org/W1"  # its OpenAlex page: the only page there is
    assert paper.open_access is None and paper.cited_by_count is None
    # Without an id or a title there is nothing to save.
    assert parse_work({"id": "https://openalex.org/W2", "display_name": "  "}) is None
    assert parse_work({"display_name": "No id"}) is None


def test_unsafe_or_odd_links_are_dropped() -> None:
    work = WORK | {
        "primary_location": {"landing_page_url": "javascript:alert(1)", "pdf_url": "ftp://x/y.pdf"},
        "best_oa_location": {"pdf_url": "https://repo.example.org/paper.pdf"},
        "doi": "https://doi.org/10.1000/xyz",
        "ids": {},
    }
    paper = parse_work(work)
    assert paper.url == "https://doi.org/10.1000/xyz"
    assert paper.pdf_url == "https://repo.example.org/paper.pdf"
    assert paper.arxiv_id is None


def test_abstract_index_edge_cases() -> None:
    assert abstract_from_index(None) is None
    assert abstract_from_index({}) is None
    assert abstract_from_index({"a": [1], "b": [0], "bad": "x", "neg": [-1]}) == "b a"


@pytest.mark.parametrize(
    ("mode", "sort", "expected"),
    [
        ("topic", "relevance", {"search": "graph neural networks"}),
        ("title", "relevance", {"filter": "title.search:graph neural networks", "sort": "relevance_score:desc"}),
        ("author", "newest", {"filter": "raw_author_name.search:graph neural networks", "sort": "publication_date:desc"}),
        ("keywords", "most_cited", {"filter": "title_and_abstract.search:graph neural networks", "sort": "cited_by_count:desc"}),
    ],
)
def test_each_mode_and_sort_becomes_the_right_request(mode: str, sort: str, expected: dict) -> None:
    client, sent, _ = make_client(page(WORK, count=1))
    result = client.search(SearchQuery("  graph   neural networks ", mode=mode, sort=sort, page=3, per_page=10))
    params = dict(sent[0].url.params)
    assert sent[0].url.path == "/works"
    assert {key: params[key] for key in expected} == expected
    assert (params["page"], params["per_page"]) == ("3", "10")
    assert "api_key" not in params
    assert result.total == 1 and result.results[0].source_id == "W2626778328"


def test_filter_text_cant_add_filters() -> None:
    client, sent, _ = make_client(page())
    client.search(SearchQuery("smith, john|title.search:x", mode="author"))
    assert sent[0].url.params["filter"] == "raw_author_name.search:smith  john title.search:x"


def test_the_key_is_sent_only_when_configured() -> None:
    client, sent, _ = make_client(page(), api_key="k-123")
    client.search(SearchQuery("x"))
    assert sent[0].url.params["api_key"] == "k-123"


def test_records_without_titles_are_counted_not_shown() -> None:
    client, _, _ = make_client(page(WORK, {"id": "https://openalex.org/W9", "display_name": None}, count=40))
    result = client.search(SearchQuery("x"))
    assert (len(result.results), result.skipped, result.total) == (1, 1, 40)


def test_daily_budget_exhausted() -> None:
    headers = {"X-RateLimit-Remaining-USD": "0", "X-RateLimit-Reset": "7200"}
    client, sent, _ = make_client(httpx2.Response(429, headers=headers, json={"error": "budget"}))
    with pytest.raises(SourceError) as caught:
        client.search(SearchQuery("x"))
    assert caught.value.code == "quota_exhausted"
    assert caught.value.retry_after == 7200
    assert "midnight UTC (in about 2 h)" in caught.value.message
    assert len(sent) == 1  # never retried: it can't pass until tomorrow


def test_a_short_rate_limit_is_retried_once() -> None:
    client, sent, slept = make_client(httpx2.Response(429, headers={"Retry-After": "1"}), page(WORK, count=1))
    assert client.search(SearchQuery("x")).total == 1
    assert len(sent) == 2 and slept == [1.0]


def test_outages_are_retried_once_then_reported() -> None:
    client, sent, _ = make_client(httpx2.Response(503), httpx2.Response(502))
    with pytest.raises(SourceError) as caught:
        client.search(SearchQuery("x"))
    assert caught.value.code == "unavailable" and len(sent) == 2

    client, sent, _ = make_client(httpx2.ReadTimeout("slow"), httpx2.ReadTimeout("slow"))
    with pytest.raises(SourceError) as caught:
        client.search(SearchQuery("x"))
    assert caught.value.code == "timeout" and len(sent) == 2


@pytest.mark.parametrize(
    ("response", "code"),
    [
        (httpx2.Response(200, text="<html>proxy</html>"), "bad_response"),
        (httpx2.Response(200, json=["not", "an", "object"]), "bad_response"),
        (httpx2.Response(200, json={"meta": {}, "results": "nope"}), "bad_response"),
        (httpx2.Response(400, json={"error": "Invalid query"}), "bad_response"),
        (httpx2.Response(403, json={"error": "bad key k-123"}), "unavailable"),
    ],
)
def test_unusable_answers(response: httpx2.Response, code: str) -> None:
    client, _, _ = make_client(response, api_key="k-123")
    with pytest.raises(SourceError) as caught:
        client.search(SearchQuery("x"))
    assert caught.value.code == code
    assert "k-123" not in caught.value.message  # the key is never echoed


def test_lookup_by_id() -> None:
    client, sent, _ = make_client(httpx2.Response(200, json=WORK), httpx2.Response(404, json={"error": "not found"}))
    assert client.get("https://openalex.org/W2626778328").title == "Attention Is All You Need"
    assert sent[0].url.path == "/works/W2626778328"
    assert client.get("W404") is None
    assert client.get("../../etc") is None  # not an id: no request at all
    assert len(sent) == 2


# --- Research Graph links (Session 4.6) ----------------------------------------------------

# The shape of a live lookup (select=id,display_name,topics,keywords,referenced_works), trimmed.
LINKS = {
    "id": "https://openalex.org/W2626778328",
    "display_name": "Attention Is All You Need",
    "topics": [
        {
            "id": "https://openalex.org/T10181", "display_name": "Natural Language Processing Techniques", "score": 0.7822,
            "subfield": {"display_name": "Artificial Intelligence"}, "field": {"display_name": "Computer Science"},
        },
        {"id": "https://openalex.org/T10028", "display_name": "Topic Modeling", "score": 0.1945},
        {"id": "https://openalex.org/T1", "display_name": None, "score": 0.5},  # malformed: skipped
    ],
    "keywords": [
        {"id": "https://openalex.org/keywords/attention-mechanism", "display_name": "attention mechanism", "score": 0.887},
        {"id": "https://openalex.org/keywords/x", "display_name": "no score"},
    ],
    "referenced_works": ["https://openalex.org/W1525783482", "https://openalex.org/W1525783482", "not an id", 7],
}  # fmt: skip


def test_links_keep_exactly_what_openalex_said() -> None:
    links = parse_links(LINKS)
    assert links is not None and links.work_id == "W2626778328" and links.title == "Attention Is All You Need"
    assert links.topics == (
        {"id": "T10181", "name": "Natural Language Processing Techniques", "score": 0.7822,
         "subfield": "Artificial Intelligence", "field": "Computer Science"},
        {"id": "T10028", "name": "Topic Modeling", "score": 0.1945, "subfield": None, "field": None},
    )  # fmt: skip
    assert links.keywords == ({"id": "attention-mechanism", "name": "attention mechanism", "score": 0.887},)
    assert links.referenced_works == ("W1525783482",)  # deduplicated, junk dropped
    assert parse_links({"display_name": "no id"}) is None


def test_work_links_looks_up_by_id_or_doi_and_asks_only_for_link_fields() -> None:
    client, sent, _ = make_client(httpx2.Response(200, json=LINKS), httpx2.Response(404, json={}))
    assert client.work_links("doi:10.1000/a?b#c") is not None
    assert client.work_links("W1") is None  # not in OpenAlex: None, not an error
    assert sent[0].url.raw_path.startswith(b"/works/doi:10.1000/a%3Fb%23c?")  # a DOI's "?" and "#" can't end the path
    assert sent[0].url.params["select"] == "id,display_name,topics,keywords,referenced_works"
    assert sent[1].url.path == "/works/W1"
