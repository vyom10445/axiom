"""PDF text and metadata extraction with PyMuPDF. Pure: a path in, a result out.

No database, no HTTP, no storage: `extract_pdf(path)` returns an `ExtractionResult`
or raises `ExtractionFailure(code, message)`. That keeps it testable on its own, and
movable into a separate worker process later without changes (see "isolation" in
docs/ARCHITECTURE.md §6.7).

What a PDF actually contains. A PDF is not a document with paragraphs and headings;
it is a list of pages, each a program that paints glyphs at coordinates. "Text" is
reconstructed by grouping glyphs into spans, lines and blocks, using their position
and font. Reading order follows the content stream (the order the producer painted
things), which for LaTeX papers is column by column. Things that look obvious to a
reader are only *inferred*:

    Title     the PDF's Info dictionary may have one, often empty or junk
              ("pone.0000217 1..8", "Microsoft Word - draft3.docx"). The largest
              horizontal font in the upper half of page 1 is usually the title.
    Authors   Info dictionary "Author" (rarely filled), or the lines between the
              title and "Abstract" (mixed with affiliations and emails).
    Abstract  the text after an "Abstract" heading, up to the introduction.
    DOI       a "10.xxxx/..." pattern next to "doi"; arXiv id from the "arXiv:" stamp.

So every detected field carries its `source` and a `confidence` (high, medium, low),
and the caller decides what to trust (services/paper_processing.py). Nothing here
calls an LLM; that comes later.

Untrusted input: MuPDF is C code parsing attacker-controlled bytes. We force the PDF
parser (filetype="pdf", so MuPDF never guesses XPS/EPUB/images), cap the page count,
and never render or run anything (PDF JavaScript is not executed by text extraction).
"""

import re
import statistics
import unicodedata
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any

import pymupdf

PIPELINE_VERSION = 1  # bump when extraction logic changes, so old results can be re-run
MAX_PAGES = 2000
TITLE_REGION = 0.5  # only the top half of page 1 can contain the title
ABSTRACT_MAX_CHARS = 5000
ABSTRACT_MIN_CHARS = 150
GARBLED_THRESHOLD = 0.05  # more than 5% U+FFFD replacement characters → warn

# Default text flags, minus "preserve ligatures" (so "ﬁ" becomes "fi"), plus
# dehyphenation (so "representa-\ntion" becomes "representation").
TEXT_FLAGS = (pymupdf.TEXTFLAGS_TEXT & ~pymupdf.TEXT_PRESERVE_LIGATURES) | pymupdf.TEXT_DEHYPHENATE
DICT_FLAGS = pymupdf.TEXTFLAGS_DICT & ~pymupdf.TEXT_PRESERVE_LIGATURES & ~pymupdf.TEXT_PRESERVE_IMAGES

HORIZONTAL = (1.0, 0.0)  # a line's writing direction; the arXiv side stamp is (0, -1)

ARXIV_ID = re.compile(r"\barXiv:\s*(\d{4}\.\d{4,5}|[a-z][a-z.\-]*/\d{7})(v\d+)?", re.IGNORECASE)
DOI = re.compile(r"\b(10\.\d{4,9}/[-._;()/:a-z0-9]+[a-z0-9])", re.IGNORECASE)
DOI_PREFIX = re.compile(r"(doi\s*:?|doi\.org/)\s*$", re.IGNORECASE)
ABSTRACT_HEADING = re.compile(r"^[ \t]*a\s?b\s?s\s?t\s?r\s?a\s?c\s?t[ \t]*[.:\u2014\u2013-]?[ \t]*(.*)$", re.IGNORECASE | re.MULTILINE)
ABSTRACT_END = re.compile(
    r"^[ \t]*(?:(?:\d+|[IVX]+)\.?[ \t]*)?(?:introduction|background)\b"
    r"|^[ \t]*(?:keywords?|key\s+words|index\s+terms|ccs\s+concepts|categories\s+and\s+subject)\b"
    # Footnotes, the arXiv stamp and copyright lines follow the abstract in the content
    # stream when the introduction starts on the next page (e.g. "Attention Is All You Need").
    r"|^[ \t]*[\u2217*\u2020\u2021\u00a7\u00b6]"
    r"|^[ \t]*arXiv:"
    r"|^[ \t]*(?:\u00a9|\(c\)|copyright\b)",
    re.IGNORECASE | re.MULTILINE,
)
KEYWORDS_LINE = re.compile(r"^[ \t]*(?:keywords?|key\s+words|index\s+terms)[ \t]*[:\u2014\u2013-][ \t]*(.+)$", re.IGNORECASE | re.MULTILINE)
JUNK_TITLE = re.compile(
    r"\.(?:docx?|tex|dvi|ps|pdf|indd|qxd|rtf)\b|^(?:microsoft word|untitled|title|paper|document|slide)\b|\d+\.\.\d+",
    re.IGNORECASE,
)
AFFILIATION_WORDS = re.compile(
    r"\b(?:universit\w*|institut\w*|college|school|department|dept|laborator\w*|lab|labs|research|"
    r"center|centre|inc|corp\w*|ltd|gmbh|academy|faculty|hospital|google|microsoft|facebook|meta|"
    r"amazon|ibm|nvidia|openai|deepmind|language|brain|ai)\b",
    re.IGNORECASE,
)
NAME_PARTICLES = frozenset({"van", "von", "de", "der", "den", "da", "di", "du", "del", "la", "le", "dos", "bin", "al"})
AUTHOR_MARKERS = re.compile(r"[\u2217*\u2020\u2021\u00a7\u00b6\u2016#\d,.]+$")


class ExtractionFailure(Exception):
    """Extraction can't produce text. `code` is stable and machine-readable;
    `message` is safe to show the user."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(f"{code}: {message}")
        self.code = code
        self.message = message


@dataclass(frozen=True)
class Detected:
    value: Any  # str, or list[str] for authors and keywords
    source: str  # "pdf_metadata" | "pdf_layout" | "pdf_text"
    confidence: str  # "high" | "medium" | "low"


@dataclass
class ExtractionResult:
    pages: list[str]
    title: Detected | None = None
    authors: Detected | None = None
    abstract: Detected | None = None
    doi: Detected | None = None
    arxiv_id: Detected | None = None
    keywords: Detected | None = None
    document: dict[str, Any] = field(default_factory=dict)  # technical facts (producer, page counts, …)
    warnings: list[str] = field(default_factory=list)

    def metadata_document(self) -> dict[str, Any]:
        """The JSON stored in paper_files.extracted_metadata."""
        fields = ("title", "authors", "abstract", "doi", "arxiv_id", "keywords")
        return {
            **{name: (asdict(value) if (value := getattr(self, name)) else None) for name in fields},
            "document": self.document,
            "warnings": self.warnings,
            "extractor": {"library": "pymupdf", "version": pymupdf.__version__, "pipeline_version": PIPELINE_VERSION},
        }


# --- entry point ----------------------------------------------------------------


def extract_pdf(path: Path) -> ExtractionResult:
    try:
        doc = pymupdf.open(path, filetype="pdf")
    except (pymupdf.FileDataError, RuntimeError, ValueError) as error:
        raise ExtractionFailure("unreadable", "The PDF is damaged or not a valid PDF and can't be read") from error
    with doc:
        if doc.needs_pass:
            raise ExtractionFailure("encrypted", "The PDF is password-protected; upload an unprotected copy")
        if doc.page_count == 0:
            # A truncated or broken file is "repaired" by MuPDF, often into zero pages.
            if doc.is_repaired:
                raise ExtractionFailure("unreadable", "The PDF is damaged (possibly incomplete) and has no readable pages")
            raise ExtractionFailure("empty_document", "The PDF has no pages")
        if doc.page_count > MAX_PAGES:
            raise ExtractionFailure("too_many_pages", f"The PDF has {doc.page_count} pages; the limit is {MAX_PAGES}")
        try:
            return _extract(doc)
        except ExtractionFailure:
            raise
        except RuntimeError as error:  # MuPDF signals broken page content as RuntimeError
            raise ExtractionFailure("unreadable", "Part of the PDF is damaged and couldn't be read") from error


def _extract(doc: pymupdf.Document) -> ExtractionResult:
    pages = [clean_text(page.get_text(flags=TEXT_FLAGS)) for page in doc]
    empty = [number for number, text in enumerate(pages, start=1) if not text.strip()]
    with_images = sum(1 for number in empty if doc[number - 1].get_images(full=False))

    if len(empty) == len(pages):
        if with_images:
            raise ExtractionFailure(
                "no_text_layer",
                "The PDF has no text layer (it looks scanned); text recognition (OCR) is not available yet",
            )
        raise ExtractionFailure("empty_document", "The PDF contains no text")

    result = ExtractionResult(pages=pages)
    meta = {key: (value or "").strip() for key, value in (doc.metadata or {}).items()}
    result.document = {
        "page_count": len(pages),
        "pages_without_text": len(empty),
        "pdf_format": meta.get("format") or None,
        "producer": meta.get("producer") or None,
        "creator": meta.get("creator") or None,
        "created": meta.get("creationDate") or None,
        # Opened without a password but encrypted (permissions-only): `is_encrypted` is
        # already False after MuPDF's automatic unlock; the Info entry still says so.
        "encryption": meta.get("encryption") or None,
        "repaired": bool(doc.is_repaired),
    }
    if doc.is_repaired:
        result.warnings.append("The PDF was damaged and has been repaired; some content may be missing")
    if empty:
        result.warnings.append(
            f"{len(empty)} of {len(pages)} pages have no extractable text (blank, or scanned images)"
        )
    all_text = "".join(pages)
    if all_text and all_text.count("\ufffd") / len(all_text) > GARBLED_THRESHOLD:
        result.warnings.append("Some text may be garbled: the PDF's fonts don't map all glyphs to characters")

    first_page_lines = _lines(doc[0])
    layout_title = _layout_title(first_page_lines, doc[0].rect.height)
    result.title = _choose_title(meta.get("title", ""), layout_title, result.warnings)
    front_text = "\n".join(pages[:2])
    result.abstract = _detect_abstract(front_text)
    result.authors = _detect_authors(meta.get("author", ""), first_page_lines, layout_title, front_text)
    result.doi = _detect_doi(meta, pages[0])
    result.arxiv_id = _detect_arxiv_id(meta, pages[0])
    result.keywords = _detect_keywords(meta.get("keywords", ""), front_text)
    return result


# --- text cleanup -----------------------------------------------------------------


def clean_text(text: str) -> str:
    """Make extracted text storable and comparable.

    PostgreSQL text can't contain NUL, and lone surrogates (from broken fonts) can't
    be encoded as UTF-8; both would make the INSERT fail. NFC normalization makes
    "é" one code point however the PDF composed it.
    """
    text = text.replace("\x00", "")
    text = text.encode("utf-8", "replace").decode("utf-8")  # lone surrogates → "?"
    text = unicodedata.normalize("NFC", text)
    return "\n".join(line.rstrip() for line in text.splitlines()).strip("\n")


def _squash(text: str) -> str:
    return " ".join(text.split())


def _comparable(text: str) -> str:
    return "".join(ch for ch in text.casefold() if ch.isalnum())


# --- layout of page 1 -------------------------------------------------------------


@dataclass(frozen=True)
class _Line:
    text: str
    size: float  # largest font size in the line
    top: float
    bottom: float
    horizontal: bool


def _lines(page: pymupdf.Page) -> list[_Line]:
    lines = []
    for block in page.get_text("dict", flags=DICT_FLAGS)["blocks"]:
        for line in block.get("lines", []):
            text = clean_text("".join(span["text"] for span in line["spans"])).strip()
            if text:
                lines.append(
                    _Line(
                        text=text,
                        size=round(max(span["size"] for span in line["spans"]), 1),
                        top=line["bbox"][1],
                        bottom=line["bbox"][3],
                        horizontal=tuple(round(c, 2) for c in line["dir"]) == HORIZONTAL,
                    )
                )
    return lines


def _layout_title(lines: list[_Line], page_height: float) -> tuple[str, float] | None:
    """The largest horizontal text in the top half of page 1, if it stands out.

    Returns (title, bottom y of the title), the y used to find the author block.
    Rotated lines are excluded: arXiv's side stamp is the biggest text on many first
    pages ("arXiv:1706.03762v7 [cs.CL] 2 Aug 2023", 20pt, vertical).
    """
    candidates = [line for line in lines if line.horizontal and line.top < page_height * TITLE_REGION]
    if not candidates:
        return None
    body_size = statistics.median(line.size for line in lines if line.horizontal)
    largest = max(line.size for line in candidates)
    if largest < body_size * 1.15:  # nothing stands out: no visual title
        return None
    title_lines = sorted((line for line in candidates if line.size >= largest - 0.5), key=lambda line: line.top)
    # Keep the first contiguous group only: a big journal masthead further down
    # (or a second large heading) isn't part of the title.
    group = [title_lines[0]]
    for line in title_lines[1:]:
        if line.top - group[-1].bottom > largest * 1.5:
            break
        group.append(line)
    title = _squash(" ".join(line.text for line in group))
    return (title, group[-1].bottom) if _plausible_title(title) else None


def _plausible_title(text: str) -> bool:
    letters = sum(ch.isalpha() for ch in text)
    return 8 <= len(text) <= 400 and len(text.split()) >= 2 and letters / len(text) >= 0.6 and not JUNK_TITLE.search(text)


def _choose_title(meta_title: str, layout: tuple[str, float] | None, warnings: list[str]) -> Detected | None:
    meta_title = _squash(meta_title)
    meta_ok = _plausible_title(meta_title)
    layout_title = layout[0] if layout else None
    if meta_ok and layout_title:
        a, b = _comparable(meta_title), _comparable(layout_title)
        if a == b or a in b or b in a:
            return Detected(meta_title, "pdf_metadata", "high")  # two independent signals agree
        warnings.append(f"The PDF's metadata title differs from the one on page 1: {meta_title!r}")
        return Detected(layout_title, "pdf_layout", "medium")
    if layout_title:
        return Detected(layout_title, "pdf_layout", "medium")
    if meta_ok:
        return Detected(meta_title, "pdf_metadata", "medium")
    return None


# --- abstract -------------------------------------------------------------------------


def _detect_abstract(front_text: str) -> Detected | None:
    heading = ABSTRACT_HEADING.search(front_text)
    if not heading:
        return None
    rest = front_text[heading.start(1):]
    end = ABSTRACT_END.search(rest)
    body = rest[: end.start()] if end else rest[:ABSTRACT_MAX_CHARS]
    lines = body.splitlines()
    while lines and re.fullmatch(r"\s*(\d+|[IVX]+)\.?\s*", lines[-1]):  # a lone "1" before "Introduction"
        lines.pop()
    abstract = _squash(" ".join(lines))
    if not (ABSTRACT_MIN_CHARS <= len(abstract) <= ABSTRACT_MAX_CHARS):
        return None  # too short to be one, or no end found: better nothing than a page of text
    return Detected(abstract, "pdf_text", "medium")


# --- authors --------------------------------------------------------------------------


def _detect_authors(
    meta_author: str, lines: list[_Line], layout_title: tuple[str, float] | None, front_text: str
) -> Detected | None:
    from_meta = _split_names(meta_author)
    if from_meta:
        return Detected(from_meta, "pdf_metadata", "medium")
    if layout_title is None:
        return None
    # Lines between the title and the abstract heading: names, but also affiliations,
    # emails and footnote marks. Filtered heuristically, so: low confidence.
    title_bottom = layout_title[1]
    abstract_top = next((line.top for line in lines if ABSTRACT_HEADING.match(line.text) and line.top > title_bottom), None)
    limit = abstract_top if abstract_top is not None else title_bottom + 200
    names: list[str] = []
    for line in lines:
        if not (line.horizontal and title_bottom < line.top < limit):
            continue
        if "@" in line.text or AFFILIATION_WORDS.search(line.text):
            continue
        for part in re.split(r",|\band\b|&|\s{3,}", line.text):
            name = AUTHOR_MARKERS.sub("", part.strip()).strip()
            if _looks_like_name(name) and name not in names:
                names.append(name)
    return Detected(names, "pdf_layout", "low") if names else None


def _split_names(raw: str) -> list[str]:
    """Names from an Info "Author" value, or [] if any part doesn't look like a name."""
    raw = raw.strip()
    if not raw:
        return []
    parts = raw.split(";") if ";" in raw else re.split(r",|\band\b|&", raw)
    names = [_squash(part) for part in parts if part.strip()]
    return names if names and all(_looks_like_name(name) for name in names) else []


def _looks_like_name(text: str) -> bool:
    words = text.split()
    if not 2 <= len(words) <= 5 or len(text) > 80:
        return False
    for word in words:
        if word.lower() in NAME_PARTICLES:
            continue
        if not (word[0].isupper() and all(ch.isalpha() or ch in ".-'\u2019" for ch in word)):
            return False
    return True


# --- identifiers and keywords ------------------------------------------------------------


def _detect_doi(meta: dict[str, str], first_page: str) -> Detected | None:
    for key in ("subject", "keywords", "title"):
        if match := DOI.search(meta.get(key, "")):
            return Detected(_normalize_doi(match.group(1)), "pdf_metadata", "high")
    for match in DOI.finditer(first_page):
        # Only a DOI labelled as the paper's own counts as high; a bare one on page 1
        # might belong to a cited work, so it's kept as a low-confidence candidate.
        labelled = bool(DOI_PREFIX.search(first_page[max(0, match.start() - 12) : match.start()]))
        return Detected(_normalize_doi(match.group(1)), "pdf_text", "high" if labelled else "low")
    return None


def _normalize_doi(doi: str) -> str:
    return doi.rstrip(".,;)").lower()  # DOIs are case-insensitive; stored lowercase (ARCHITECTURE §6.4)


def _detect_arxiv_id(meta: dict[str, str], first_page: str) -> Detected | None:
    for source, text in (("pdf_metadata", meta.get("subject", "") + " " + meta.get("keywords", "")), ("pdf_text", first_page)):
        if match := ARXIV_ID.search(text):
            return Detected(match.group(1).lower(), source, "high")  # version suffix dropped: one id for all versions
    return None


def _detect_keywords(meta_keywords: str, front_text: str) -> Detected | None:
    if DOI.search(meta_keywords) is None and len(words := [w.strip() for w in re.split(r"[;,]", meta_keywords) if w.strip()]) >= 2:
        return Detected(words, "pdf_metadata", "medium")
    if match := KEYWORDS_LINE.search(front_text):
        words = [w.strip(" .") for w in re.split(r"[;,\u00b7\u2022]", match.group(1)) if w.strip(" .")]
        if len(words) >= 2:
            return Detected(words, "pdf_text", "low")
    return None
