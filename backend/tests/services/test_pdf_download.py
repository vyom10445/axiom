"""The guarded PDF download (services/pdf_download.py): SSRF checks, redirects, size, signature. No network."""

import httpx2
import pytest

from app.services.pdf_download import DownloadError, check_url, download_pdf
from tests.fakes import make_pdf

PUBLIC = {"repo.example.org": ["93.184.216.34"], "cdn.example.org": ["2606:2800:220:1::1"]}


def resolver(host: str, port: int) -> list[str]:
    return {
        **PUBLIC,
        "localhost": ["127.0.0.1"],
        "internal.example.org": ["10.0.0.7"],
        "mixed.example.org": ["93.184.216.34", "192.168.1.1"],  # one private answer is enough to refuse
    }.get(host, [])


@pytest.mark.parametrize(
    ("url", "reason"),
    [
        ("file:///etc/passwd", "isn't a web link"),
        ("ftp://repo.example.org/x.pdf", "isn't a web link"),
        ("https://user:pw@repo.example.org/x.pdf", "user name or password"),
        ("https://repo.example.org:8443/x.pdf", "unusual port"),
        ("http://localhost/x.pdf", "private or local"),
        ("http://127.0.0.1/x.pdf", "private or local"),
        ("http://169.254.169.254/latest/meta-data/", "private or local"),  # cloud metadata service
        ("http://[::1]/x.pdf", "private or local"),
        ("http://100.64.0.1/x.pdf", "private or local"),  # carrier-grade NAT
        ("http://internal.example.org/x.pdf", "private or local"),
        ("http://mixed.example.org/x.pdf", "private or local"),
        ("https://nowhere.example.org/x.pdf", "couldn't be found"),
    ],
)
def test_unsafe_links_are_refused_before_any_request(url: str, reason: str) -> None:
    def ip_literal_aware(host: str, port: int) -> list[str]:
        return [host] if host[0].isdigit() or ":" in host else resolver(host, port)

    with pytest.raises(DownloadError, match=reason):
        check_url(url, ip_literal_aware)


def test_public_links_pass() -> None:
    check_url("https://repo.example.org/paper.pdf", resolver)
    check_url("http://cdn.example.org:80/paper.pdf", resolver)


def make_transport(*responses: httpx2.Response):
    sent: list[str] = []
    queue = list(responses)

    def handler(request: httpx2.Request) -> httpx2.Response:
        sent.append(str(request.url))
        return queue.pop(0)

    return httpx2.MockTransport(handler), sent


def test_a_pdf_is_downloaded_into_a_file() -> None:
    pdf = make_pdf("Downloaded")
    transport, sent = make_transport(httpx2.Response(200, content=pdf, headers={"content-type": "application/pdf"}))
    with download_pdf("https://repo.example.org/p.pdf", 10_000_000, resolver=resolver, transport=transport) as file:
        assert file.read() == pdf
    assert sent == ["https://repo.example.org/p.pdf"]


def test_each_redirect_is_checked() -> None:
    pdf = make_pdf("Moved")
    transport, sent = make_transport(
        httpx2.Response(302, headers={"location": "/files/p.pdf"}),
        httpx2.Response(301, headers={"location": "https://cdn.example.org/p.pdf"}),
        httpx2.Response(200, content=pdf),
    )
    with download_pdf("https://repo.example.org/p", 10_000_000, resolver=resolver, transport=transport) as file:
        assert file.read() == pdf
    assert sent == ["https://repo.example.org/p", "https://repo.example.org/files/p.pdf", "https://cdn.example.org/p.pdf"]

    # A public link that redirects inside the network is refused at the redirect.
    transport, sent = make_transport(httpx2.Response(302, headers={"location": "http://internal.example.org/admin"}))
    with pytest.raises(DownloadError, match="private or local"):
        download_pdf("https://repo.example.org/p", 10_000_000, resolver=resolver, transport=transport)
    assert sent == ["https://repo.example.org/p"]


def test_redirect_loops_end() -> None:
    transport, sent = make_transport(*[httpx2.Response(302, headers={"location": "/again"}) for _ in range(6)])
    with pytest.raises(DownloadError, match="too many times"):
        download_pdf("https://repo.example.org/p", 1000, resolver=resolver, transport=transport)
    assert len(sent) == 6


@pytest.mark.parametrize(
    ("response", "reason"),
    [
        (httpx2.Response(200, content=b"<html>Landing page</html>", headers={"content-type": "text/html; charset=utf-8"}), "web page"),
        (httpx2.Response(200, content=b"<html>Landing page</html>", headers={"content-type": "application/pdf"}), "doesn't lead to a PDF"),
        (httpx2.Response(200, content=b""), "empty file"),
        (httpx2.Response(200, content=b"%PDF-1.7" + b"x" * 2000), "larger than"),
        (httpx2.Response(200, content=b"%PDF-1.7", headers={"content-length": "999999"}), "larger than"),
        (httpx2.Response(403), "refused access"),
        (httpx2.Response(404), "no file"),
        (httpx2.Response(500), "an error \\(500\\)"),
    ],
)
def test_what_isnt_a_usable_pdf(response: httpx2.Response, reason: str) -> None:
    transport, _ = make_transport(response)
    with pytest.raises(DownloadError, match=reason):
        download_pdf("https://repo.example.org/p.pdf", 1000, resolver=resolver, transport=transport)


def test_network_failures() -> None:
    def slow(request: httpx2.Request) -> httpx2.Response:
        raise httpx2.ReadTimeout("slow", request=request)

    with pytest.raises(DownloadError, match="in time"):
        download_pdf("https://repo.example.org/p.pdf", 1000, resolver=resolver, transport=httpx2.MockTransport(slow))


@pytest.mark.parametrize("url", ["http://127.0.0.1/x", "http://0.0.0.0/x", "http://[::1]/x", "http://10.1.2.3/x", "http://[::ffff:127.0.0.1]/x"])
def test_the_real_resolver_refuses_local_address_literals(url: str) -> None:
    with pytest.raises(DownloadError, match="private or local"):
        check_url(url)  # IP literals resolve without DNS: no network needed


def test_a_non_pdf_stops_at_its_first_bytes() -> None:
    """A large web page served as application/pdf is refused at once, not read up to the size limit."""
    chunks_read = []

    def stream():
        yield b"<!DOCTYPE html><html>"
        for _ in range(100):
            chunks_read.append(1)
            yield b"x" * 1000

    transport, _ = make_transport(httpx2.Response(200, content=stream(), headers={"content-type": "application/pdf"}))
    with pytest.raises(DownloadError, match="doesn't lead to a PDF"):
        download_pdf("https://repo.example.org/p.pdf", 50_000, resolver=resolver, transport=transport)
    assert len(chunks_read) <= 1
