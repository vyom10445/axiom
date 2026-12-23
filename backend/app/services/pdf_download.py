"""Download a PDF from a link a research source gave, safely: download_pdf(url, max_bytes) -> file.

This is the only code in Axiom that fetches a URL taken from outside data. The link
comes from OpenAlex or arXiv (never from the browser: services/discovery.py looks the
record up itself), but OpenAlex links point at thousands of repositories and
publishers, and any of them could redirect anywhere. So the link is untrusted, and
the download is guarded against **server-side request forgery** (SSRF): someone making
our server fetch a URL it can reach and they can't, such as http://localhost:5432,
a router admin page, or a cloud metadata service (169.254.169.254).

Checked before every request, including each redirect (at most MAX_REDIRECTS):

    1. the scheme is http or https, the port is the default (80 / 443), no user:password@
    2. the host name resolves only to public addresses: no loopback, private (10/8,
       192.168/16, 172.16/12), link-local, carrier-grade NAT, multicast or reserved ones
       (ipaddress's `is_global`)
    3. the response is 200, not an HTML page, and its declared size is within max_bytes
    4. the body is counted while it streams, and stops at max_bytes; it must start with
       "%PDF-" (papers.upload_pdf checks the bytes again, like any upload)

Known residual risk: the address is checked by resolving the name ourselves, then the
HTTP client resolves it again to connect. A hostile DNS server could answer differently
the second time ("DNS rebinding"). Closing that needs connecting to the checked address
directly; deferred (docs/ARCHITECTURE.md §6.16), acceptable for a development-only app
with no authentication in front of it anyway.
"""

import ipaddress
import socket
import tempfile
from collections.abc import Callable
from typing import IO
from urllib.parse import urljoin, urlsplit

import httpx2

MAX_REDIRECTS = 5
TIMEOUT_SECONDS = 30.0
SPOOL_IN_MEMORY = 8 * 1024 * 1024  # bodies up to 8 MiB stay in memory; larger ones go to a temp file
USER_AGENT = "Axiom/0.1 (research paper library; PDF fetched on a user's request)"
PDF_SIGNATURE = b"%PDF-"


class DownloadError(Exception):
    """The PDF couldn't be downloaded. The message is safe to show and says why, in plain words."""


Resolver = Callable[[str, int], list[str]]


def resolve(host: str, port: int) -> list[str]:
    """Every address the name resolves to (IPv4 and IPv6)."""
    try:
        infos = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    except (socket.gaierror, UnicodeError) as error:
        raise DownloadError(f"the PDF's server ({host}) couldn't be found") from error
    return [info[4][0] for info in infos]


def check_url(url: str, resolver: Resolver = resolve) -> None:
    """Raise DownloadError unless `url` is a plain web link to a public address."""
    parts = urlsplit(url)
    if parts.scheme not in ("http", "https"):
        raise DownloadError("the PDF link isn't a web link")
    if parts.username is not None or parts.password is not None:
        raise DownloadError("the PDF link carries a user name or password")
    try:
        port = parts.port
    except ValueError as error:
        raise DownloadError("the PDF link is malformed") from error
    default = 443 if parts.scheme == "https" else 80
    if port not in (None, default):
        raise DownloadError("the PDF link uses an unusual port")
    host = parts.hostname
    if not host:
        raise DownloadError("the PDF link has no server name")
    addresses = resolver(host, port or default)
    if not addresses:
        raise DownloadError(f"the PDF's server ({host}) couldn't be found")
    for address in addresses:
        ip = ipaddress.ip_address(address.split("%", 1)[0])  # "fe80::1%eth0": drop the zone
        if not ip.is_global or ip.is_multicast:
            raise DownloadError("the PDF link points to a private or local network address")


def download_pdf(
    url: str,
    max_bytes: int,
    *,
    resolver: Resolver = resolve,
    transport: httpx2.BaseTransport | None = None,  # tests pass a MockTransport
    timeout_seconds: float = TIMEOUT_SECONDS,
) -> IO[bytes]:
    """The PDF behind `url`, in a temporary file positioned at its start (the caller closes it)."""
    with httpx2.Client(
        transport=transport,
        follow_redirects=False,  # each redirect is checked before it's followed
        timeout=httpx2.Timeout(timeout_seconds, connect=10.0),
        headers={"User-Agent": USER_AGENT, "Accept": "application/pdf"},
    ) as client:
        for _ in range(MAX_REDIRECTS + 1):
            check_url(url, resolver)
            try:
                with client.stream("GET", url) as response:
                    if response.is_redirect:
                        location = response.headers.get("location")
                        if not location:
                            raise DownloadError("the PDF's server sent a redirect without a target")
                        url = urljoin(url, location)
                        continue
                    return _read_pdf(response, max_bytes)
            except httpx2.TimeoutException as error:
                raise DownloadError("the PDF's server didn't answer in time") from error
            except httpx2.HTTPError as error:
                raise DownloadError("the PDF's server couldn't be reached") from error
    raise DownloadError("the PDF link redirected too many times")


def _read_pdf(response: httpx2.Response, max_bytes: int) -> IO[bytes]:
    if response.status_code in (401, 403):
        raise DownloadError("the PDF's server refused access (it may need a subscription or a browser)")
    if response.status_code == 404:
        raise DownloadError("the PDF's server has no file at that link")
    if response.status_code != 200:
        raise DownloadError(f"the PDF's server answered with an error ({response.status_code})")
    content_type = response.headers.get("content-type", "").split(";", 1)[0].strip().lower()
    if content_type in ("text/html", "application/xhtml+xml"):
        raise DownloadError("the link leads to a web page, not a PDF file")
    declared = response.headers.get("content-length")
    if declared and declared.isdigit() and int(declared) > max_bytes:
        raise DownloadError(f"the PDF is larger than {max_bytes // (1024 * 1024)} MB")

    file = tempfile.SpooledTemporaryFile(max_size=SPOOL_IN_MEMORY)
    try:
        size = 0
        head = b""
        for chunk in response.iter_bytes():
            size += len(chunk)
            if size > max_bytes:
                raise DownloadError(f"the PDF is larger than {max_bytes // (1024 * 1024)} MB")
            if len(head) < len(PDF_SIGNATURE):
                head += chunk[: len(PDF_SIGNATURE)]
                if len(head) >= len(PDF_SIGNATURE) and not head.startswith(PDF_SIGNATURE):
                    raise DownloadError("the link doesn't lead to a PDF file")
            file.write(chunk)
        if size == 0:
            raise DownloadError("the PDF's server sent an empty file")
        if not head.startswith(PDF_SIGNATURE):
            raise DownloadError("the link doesn't lead to a PDF file")
        file.seek(0)
        return file
    except BaseException:
        file.close()
        raise
