"""arXiv client (services/arxiv.py): query building, Atom parsing, the 3-second rule. No network."""

import httpx2
import pytest

from app.services.arxiv import ArxivClient, build_query
from app.services.discovery import SearchQuery
from app.services.errors import SourceError

ENTRY = """
  <entry>
    <id>http://arxiv.org/abs/1706.03762v7</id>
    <title>Attention Is All
      You Need</title>
    <summary>  The dominant sequence transduction models
      are based on complex recurrent networks.</summary>
    <published>2017-06-12T17:57:34Z</published>
    <author><name>Ashish Vaswani</name></author>
    <author><name>Noam Shazeer</name></author>
    <link href="https://arxiv.org/abs/1706.03762v7" rel="alternate" type="text/html"/>
    <link href="https://arxiv.org/pdf/1706.03762v7" rel="related" type="application/pdf" title="pdf"/>
    {extra}
  </entry>"""


def feed(*entries: str, total: int = 1) -> str:
    return f"""<?xml version='1.0' encoding='UTF-8'?>
<feed xmlns:opensearch="http://a9.com/-/spec/opensearch/1.1/" xmlns:arxiv="http://arxiv.org/schemas/atom" xmlns="http://www.w3.org/2005/Atom">
  <opensearch:totalResults>{total}</opensearch:totalResults>
  {"".join(entries)}
</feed>"""


def entry(extra: str = "") -> str:
    return ENTRY.replace("{extra}", extra)


class Clock:
    def __init__(self) -> None:
        self.now = 100.0
        self.slept: list[float] = []

    def __call__(self) -> float:
        return self.now

    def sleep(self, seconds: float) -> None:
        self.slept.append(round(seconds, 3))
        self.now += seconds


def make_client(*responses: httpx2.Response | str, clock: Clock | None = None):
    sent: list[httpx2.Request] = []
    queue = list(responses)
    clock = clock or Clock()

    def handler(request: httpx2.Request) -> httpx2.Response:
        sent.append(request)
        item = queue.pop(0)
        return httpx2.Response(200, text=item) if isinstance(item, str) else item

    return ArxivClient(transport=httpx2.MockTransport(handler), clock=clock, sleep=clock.sleep), sent, clock


def test_an_entry_becomes_a_record() -> None:
    client, sent, _ = make_client(feed(entry('<arxiv:doi>10.5555/X.1</arxiv:doi><arxiv:journal_ref>NeurIPS 2017</arxiv:journal_ref>'), total=36))
    result = client.search(SearchQuery("attention is all you need", mode="title"))
    assert result.total == 36
    paper = result.results[0]
    assert (paper.source, paper.source_id, paper.arxiv_id) == ("arxiv", "1706.03762", "1706.03762")  # version dropped
    assert paper.title == "Attention Is All You Need"  # arXiv's line breaks collapsed
    assert paper.abstract == "The dominant sequence transduction models are based on complex recurrent networks."
    assert paper.authors == ("Ashish Vaswani", "Noam Shazeer")
    assert (paper.publication_date, paper.publication_year) == ("2017-06-12", 2017)
    assert (paper.doi, paper.venue) == ("10.5555/x.1", "NeurIPS 2017")
    assert (paper.url, paper.pdf_url) == ("https://arxiv.org/abs/1706.03762", "https://arxiv.org/pdf/1706.03762")
    assert paper.cited_by_count is None and paper.openalex_id is None  # arXiv doesn't say
    params = sent[0].url.params
    # The exact phrase, or every word but "is" (which arXiv doesn't index in titles: measured, 0 results).
    assert params["search_query"] == 'ti:"attention is all you need" OR (ti:attention AND ti:all AND ti:you AND ti:need)'
    assert (params["start"], params["max_results"], params["sortBy"]) == ("0", "20", "relevance")


def test_without_a_doi_or_journal_they_stay_empty() -> None:
    client, _, _ = make_client(feed(entry()))
    paper = client.search(SearchQuery("x")).results[0]
    assert paper.doi is None and paper.venue is None


@pytest.mark.parametrize(
    ("text", "mode", "expected"),
    [
        ("graph networks", "topic", "all:graph AND all:networks"),
        ("Vaswani", "author", "au:vaswani"),
        ("dropout regularization", "keywords", "(ti:dropout OR abs:dropout) AND (ti:regularization OR abs:regularization)"),
        ('cats" OR ti:(dogs) ANDNOT au:x', "topic", "all:cats AND all:ti AND all:dogs AND all:andnot AND all:au AND all:x"),
        ('a "quoted" title', "title", 'ti:"a quoted title" OR (ti:quoted AND ti:title)'),
        ("Schrödinger équation", "title", 'ti:"schrödinger équation" OR (ti:schrödinger AND ti:équation)'),
        ("transformers", "title", "ti:transformers"),
        ("the of", "topic", "all:the AND all:of"),  # only common words: keep them rather than search for nothing
    ],
)
def test_a_users_words_never_become_query_syntax(text: str, mode: str, expected: str) -> None:
    assert build_query(text, mode) == expected


def test_paging_and_newest_first() -> None:
    client, sent, _ = make_client(feed(total=0))
    client.search(SearchQuery("x", sort="newest", page=3, per_page=25))
    params = sent[0].url.params
    assert (params["start"], params["max_results"], params["sortBy"], params["sortOrder"]) == ("50", "25", "submittedDate", "descending")


def test_requests_are_spaced_three_seconds_apart() -> None:
    clock = Clock()
    client, sent, _ = make_client(feed(), feed(), feed(), clock=clock)
    client.search(SearchQuery("a"))
    clock.now += 1.0  # the next search, one second later, waits two more
    client.search(SearchQuery("b"))
    clock.now += 10.0  # well after: no wait
    client.search(SearchQuery("c"))
    assert clock.slept == [2.0]
    assert len(sent) == 3


def test_an_error_entry_is_a_refused_query() -> None:
    error = """<entry><id>http://arxiv.org/api/errors#incorrect_id_format</id><title>Error</title>
      <summary>incorrect id format</summary></entry>"""
    client, _, _ = make_client(feed(error))
    with pytest.raises(SourceError) as caught:
        client.search(SearchQuery("x"))
    assert caught.value.code == "bad_response"


@pytest.mark.parametrize(
    ("response", "code"),
    [
        (httpx2.Response(429, text="Rate exceeded."), "rate_limited"),
        (httpx2.Response(503, text="Rate exceeded."), "rate_limited"),
        (httpx2.Response(503, text="Service Unavailable"), "unavailable"),
        (httpx2.Response(200, text="<html>not xml"), "bad_response"),
        (httpx2.Response(200, text="<rss/>"), "bad_response"),
    ],
)
def test_failures(response: httpx2.Response, code: str) -> None:
    client, _, _ = make_client(response)
    with pytest.raises(SourceError) as caught:
        client.search(SearchQuery("x"))
    assert caught.value.code == code


def test_entity_expansion_is_refused() -> None:
    bomb = """<?xml version="1.0"?><!DOCTYPE lolz [<!ENTITY lol "lol"><!ENTITY lol2 "&lol;&lol;&lol;&lol;&lol;&lol;&lol;&lol;&lol;&lol;">
    <!ENTITY lol3 "&lol2;&lol2;&lol2;&lol2;&lol2;&lol2;&lol2;&lol2;&lol2;&lol2;"><!ENTITY lol4 "&lol3;&lol3;&lol3;&lol3;&lol3;&lol3;&lol3;&lol3;&lol3;&lol3;">
    <!ENTITY lol5 "&lol4;&lol4;&lol4;&lol4;&lol4;&lol4;&lol4;&lol4;&lol4;&lol4;"><!ENTITY lol6 "&lol5;&lol5;&lol5;&lol5;&lol5;&lol5;&lol5;&lol5;&lol5;&lol5;">
    <!ENTITY lol7 "&lol6;&lol6;&lol6;&lol6;&lol6;&lol6;&lol6;&lol6;&lol6;&lol6;"><!ENTITY lol8 "&lol7;&lol7;&lol7;&lol7;&lol7;&lol7;&lol7;&lol7;&lol7;&lol7;">
    <!ENTITY lol9 "&lol8;&lol8;&lol8;&lol8;&lol8;&lol8;&lol8;&lol8;&lol8;&lol8;">]>
    <feed xmlns="http://www.w3.org/2005/Atom"><title>&lol9;</title></feed>"""
    client, _, _ = make_client(bomb)
    with pytest.raises(SourceError) as caught:
        client.search(SearchQuery("x"))
    assert caught.value.code == "bad_response"  # expat stops the expansion; nothing blows up


def test_lookup_by_id() -> None:
    unknown = """<entry><id>http://arxiv.org/api/errors#incorrect_id_format_for_9999.99999</id><title>Error</title></entry>"""
    client, sent, _ = make_client(feed(entry()), feed(unknown))
    assert client.get("arXiv:1706.03762v3").title == "Attention Is All You Need"
    assert sent[0].url.params["id_list"] == "1706.03762"
    assert client.get("9999.99999") is None
    assert client.get("not-an-id") is None  # no request
    assert len(sent) == 2
