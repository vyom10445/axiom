"""Test doubles shared across test modules."""

import hashlib
import json
import math

from sqlalchemy.exc import SQLAlchemyError

from app.models.paper_chunk import EMBEDDING_DIMENSION
from app.services.embeddings import EmbeddingError


class BrokenSession:
    """Stands in for a Session whose database connection fails."""

    def execute(self, *args: object, **kwargs: object) -> None:
        raise SQLAlchemyError("connection refused (simulated)")


def make_pdf(text: str = "Axiom test paper", padding: int = 0) -> bytes:
    """A small, valid one-page PDF showing `text`.

    Different text gives different bytes (and so a different SHA-256), which is
    how tests make distinct uploads. `padding` appends a comment block to reach a
    given size (PDF comments start with "%" and are ignored by readers).
    """
    safe = text.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
    stream = f"BT /F1 18 Tf 72 720 Td ({safe}) Tj ET".encode()
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R"
        b" /Resources << /Font << /F1 5 0 R >> >> >>",
        b"<< /Length " + str(len(stream)).encode() + b" >>\nstream\n" + stream + b"\nendstream",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ]
    out = bytearray(b"%PDF-1.7\n")
    offsets = []
    for number, body in enumerate(objects, start=1):
        offsets.append(len(out))
        out += f"{number} 0 obj\n".encode() + body + b"\nendobj\n"
    xref_at = len(out)
    out += f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n".encode()
    out += b"".join(f"{offset:010d} 00000 n \n".encode() for offset in offsets)
    out += f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref_at}\n%%EOF\n".encode()
    if padding:
        out += b"%" + b"x" * (padding - 2) + b"\n"
    return bytes(out)


# --- research-paper-shaped PDFs (Session 2.5), built with PyMuPDF ---------------------

LOREM = (
    "We study the problem in depth and propose a method that improves on prior work. "
    "Experiments on three benchmarks show consistent gains, and an ablation explains why. "
)
ABSTRACT = (
    "Large collections of research papers are hard to navigate. We present a system that "
    "extracts text and metadata from PDF files and organizes them for later analysis. "
    "Our evaluation on a diverse set of documents shows that simple layout signals recover "
    "titles and abstracts reliably, while author detection remains difficult."
)


def _wrap(text: str, width: int) -> list[str]:
    import textwrap

    return textwrap.wrap(text, width)


def make_research_pdf(
    title: str = "Organizing Research Papers with Layout Signals",
    authors: tuple[str, ...] = ("Ada Lovelace", "Alan Turing"),
    abstract: str | None = ABSTRACT,
    *,
    metadata: dict[str, str] | None = None,
    arxiv_stamp: str | None = None,
    extra_first_page_lines: tuple[str, ...] = (),
    body_pages: int = 1,
    references: tuple[str, ...] = (),
) -> bytes:
    """A small paper: big title, author line, affiliation, "Abstract", "1 Introduction", body,
    and, given `references`, a last page with a "References" heading and those entries."""
    import pymupdf

    doc = pymupdf.open()
    page = doc.new_page()  # A4 portrait
    y = 80.0
    for line in _wrap(title, 45):
        page.insert_text((72, y), line, fontsize=20)
        y += 26
    y += 8
    page.insert_text((72, y), ", ".join(authors), fontsize=11)
    page.insert_text((72, y + 14), "Department of Computing, Example University", fontsize=10)
    y += 44
    for line in extra_first_page_lines:
        page.insert_text((72, y), line, fontsize=10)
        y += 14
    if abstract is not None:
        page.insert_text((72, y), "Abstract", fontsize=11)
        y += 16
        for line in _wrap(abstract, 90):
            page.insert_text((72, y), line, fontsize=10)
            y += 13
        y += 14
    page.insert_text((72, y), "1 Introduction", fontsize=11)
    y += 16
    for line in _wrap(LOREM * 6, 90):
        page.insert_text((72, y), line, fontsize=10)
        y += 13
    if arxiv_stamp:
        page.insert_text((30, 600), arxiv_stamp, fontsize=20, rotate=90)  # vertical, like arXiv's
    for number in range(2, body_pages + 1):
        extra = doc.new_page()
        for i, line in enumerate(_wrap(f"Page {number}. " + LOREM * 8, 90)):
            extra.insert_text((72, 80 + 13 * i), line, fontsize=10)
    if references:
        last = doc.new_page()
        last.insert_text((72, 80), "References", fontsize=11)
        y = 100.0
        for entry in references:
            for line in _wrap(entry, 90):
                last.insert_text((72, y), line, fontsize=10)
                y += 13
            y += 4
    if metadata:
        doc.set_metadata(metadata)
    return doc.tobytes()


def make_scanned_pdf(pages: int = 1, text_pages_first: bytes | None = None) -> bytes:
    """Image-only pages (like a scan): no text layer. Optionally after the pages of another PDF."""
    import pymupdf

    doc = pymupdf.open("pdf", text_pages_first) if text_pages_first else pymupdf.open()
    pixmap = pymupdf.Pixmap(pymupdf.csRGB, pymupdf.IRect(0, 0, 60, 80), False)
    pixmap.set_rect(pixmap.irect, (200, 200, 190))
    for _ in range(pages):
        page = doc.new_page()
        page.insert_image(page.rect, pixmap=pixmap)
    return doc.tobytes()


def make_blank_pdf(pages: int = 2) -> bytes:
    import pymupdf

    doc = pymupdf.open()
    for _ in range(pages):
        doc.new_page()
    return doc.tobytes()


def make_encrypted_pdf(user_password: str | None = "secret") -> bytes:
    """AES-256 encrypted. With user_password=None it opens without one (permissions only)."""
    import pymupdf

    doc = pymupdf.open("pdf", make_research_pdf())
    return doc.tobytes(
        encryption=pymupdf.PDF_ENCRYPT_AES_256,
        owner_pw="owner",
        user_pw=user_password or "",
        permissions=pymupdf.PDF_PERM_PRINT,
    )


class FakeEmbedder:
    """A deterministic stand-in for the real model: same text, same unit vector.

    Fast and offline (no torch, no download). The numbers mean nothing semantically;
    tests check plumbing (storage, status, retries), not meaning. `calls` records the
    texts of each embed() call, to prove what was (and wasn't) embedded.
    """

    def __init__(self, model_id: str = "fake-embedder@test", fail_after: int | None = None) -> None:
        self.model_id = model_id
        self.dimension = EMBEDDING_DIMENSION
        self.fail_after = fail_after  # raise on the call after this many successful ones
        self.calls: list[list[str]] = []
        self.queries: list[str] = []  # embed_query() texts

    def embed(self, texts: list[str]) -> list[list[float]]:
        if self.fail_after is not None and len(self.calls) >= self.fail_after:
            raise EmbeddingError("model_unavailable", "The embedding model couldn't be loaded (simulated)")
        self.calls.append(list(texts))
        return [fake_vector(text) for text in texts]

    def embed_query(self, text: str) -> list[float]:
        # No instruction prefix: a query equal to a chunk's text then scores exactly 1.0,
        # which lets retrieval tests know the right answer.
        if self.fail_after is not None and len(self.calls) >= self.fail_after:
            raise EmbeddingError("model_unavailable", "The embedding model couldn't be loaded (simulated)")
        self.queries.append(text)
        return fake_vector(text)

    @property
    def embedded_texts(self) -> list[str]:
        return [text for call in self.calls for text in call]


def fake_vector(text: str) -> list[float]:
    """A unit vector derived from the text's SHA-256 (deterministic, not semantic)."""
    values = []
    counter = 0
    while len(values) < EMBEDDING_DIMENSION:
        digest = hashlib.sha256(f"{counter}:{text}".encode()).digest()
        values.extend((byte - 127.5) / 127.5 for byte in digest)
        counter += 1
    values = values[:EMBEDDING_DIMENSION]
    norm = math.sqrt(sum(v * v for v in values))
    return [v / norm for v in values]


class FakeLLM:
    """A stand-in LLMClient: no network, no quota. Returns `reply`, or raises `error`;
    records every call's arguments."""

    provider = "fake"

    def __init__(self, reply: str = "A fake answer.", *, model: str = "fake-llm", configured: bool = True, error=None, truncated: bool = False) -> None:
        self.reply = reply
        # Replies for successive calls (a multi-step workflow), used before `reply`. An
        # Exception in the list is raised for that call instead.
        self.replies: list = []
        self.truncated = truncated  # simulate an answer cut off at the output limit
        self.model = model
        self.configured = configured
        self.error = error
        self.calls: list[dict] = []

    def generate(self, prompt, *, system=None, context=(), temperature=None, max_output_tokens=None, response_schema=None):
        from app.services.llm import LLMResponse

        self.calls.append({"prompt": prompt, "system": system, "context": list(context), "response_schema": response_schema})
        if self.error is not None:
            raise self.error
        reply = self.replies.pop(0) if self.replies else self.reply
        if isinstance(reply, Exception):
            raise reply
        return LLMResponse(
            text=reply, model=self.model, finish_reason="MAX_TOKENS" if self.truncated else "STOP", truncated=self.truncated,
            input_tokens=len(prompt.split()), output_tokens=len(reply.split()), latency_ms=1,
        )  # fmt: skip


class FakeSource:
    """A research source (services/discovery.ResearchSource) that never calls the network.

    Set `.records` (what search returns and get looks up), `.links` (what work_links
    returns, by key), `.total`, or `.error` (a SourceError to raise). `.searches` /
    `.lookups` / `.link_lookups` record every call.
    """

    def __init__(self, name: str = "openalex", sorts: frozenset[str] = frozenset({"relevance", "newest", "most_cited"})) -> None:
        self.name = name
        self.sorts = sorts
        self.records: list = []
        self.total: int | None = None
        self.skipped = 0
        self.error: Exception | None = None
        self.searches: list = []
        self.lookups: list[str] = []
        self.links: dict = {}  # work_links(key) answers: {"doi:10.…": WorkLinks}
        self.link_lookups: list[str] = []

    def search(self, query):
        from app.services.discovery import SearchPage

        self.searches.append(query)
        if self.error is not None:
            raise self.error
        start = (query.page - 1) * query.per_page
        page = self.records[start : start + query.per_page]
        total = self.total if self.total is not None else len(self.records)
        return SearchPage(results=tuple(page), total=total, skipped=self.skipped)

    def get(self, source_id: str):
        self.lookups.append(source_id)
        if self.error is not None:
            raise self.error
        return next((r for r in self.records if r.source_id == source_id), None)

    def work_links(self, key: str):
        self.link_lookups.append(key)
        if self.error is not None:
            raise self.error
        return self.links.get(key)


def work_links(work_id: str = "W100", *, topics=(), keywords=(), references=(), title: str | None = "A work"):
    """WorkLinks for FakeSource.links: topics as (id, name, score), keywords as (id, name, score)."""
    from app.services.openalex import WorkLinks

    return WorkLinks(
        work_id=work_id, title=title,
        topics=tuple({"id": i, "name": n, "score": s, "subfield": "Artificial Intelligence", "field": "Computer Science"} for i, n, s in topics),
        keywords=tuple({"id": i, "name": n, "score": s} for i, n, s in keywords),
        referenced_works=tuple(references),
    )  # fmt: skip


def discovered(source: str = "openalex", source_id: str = "W100", title: str = "A discovered paper", **fields):
    """A DiscoveredPaper with sensible ids for its source; override any field."""
    from app.services.discovery import DiscoveredPaper

    ids = {"openalex_id": source_id} if source == "openalex" else {"arxiv_id": source_id}
    return DiscoveredPaper(source=source, source_id=source_id, title=title, **(ids | fields))


# --- stored analyses: FakeLLM replies for paper_analysis (comparison and gap tests) ---------

ANALYSIS = {"top_k_per_aspect": 3, "min_similarity": -1.0, "max_context_chars": 40_000}  # analyze_paper's settings in tests


def analysis_json(**sections) -> str:
    """A ModelAnalysis reply: the given sections, every other one empty."""
    from app.services.paper_analysis import ASPECTS

    return json.dumps({a.key: sections.get(a.key, {"items": [], "not_found": None}) for a in ASPECTS})


def found(*items) -> dict:
    return {"items": list(items), "not_found": None}


def item(text, sources=(1, 2), basis="stated", label=None) -> dict:
    """Cites passages 1–2: the title chunk and the abstract (where it falls depends on the title's length)."""
    return {"text": text, "label": label, "sources": list(sources), "basis": basis}
