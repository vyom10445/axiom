"""Chunking: split a paper's extracted pages into passages for retrieval.

Pure, like pdf_extraction: page texts in, chunks out, no database. The caller
(services/paper_processing.py) stores the result in `paper_chunks`.

Why chunks. Retrieval (embeddings, later) compares a question with stored passages.
A whole paper is too big to embed as one vector (it would blur every topic into
one point) and too big to quote; a single sentence is too small to carry its
meaning. A chunk is a few hundred tokens of consecutive text: enough context to
stand on its own, small enough to be specific.

The pipeline:

    pages ──join──▶ one document string, with a table of where each page starts
          ──mask──▶ running headers / footers (repeated lines at page edges) → spaces
          ──find──▶ headings ("3.2 Attention", "References"): section boundaries
          ──split─▶ sentences (spans into the document; never across a heading)
          ──pack──▶ chunks: whole sentences up to `chunk_size` tokens; the next chunk
                    repeats the last ≤ `overlap` tokens of sentences (context across
                    the cut); a new section starts a new chunk
          ──map───▶ each chunk's start / end as (page, offset in that page's text)

Masking replaces characters with spaces instead of deleting them, so every
position in the working string is still a position in the original pages: offsets
stay exact without any bookkeeping. The extracted text itself is never changed.

Tokens. Sizes are counted in approximate tokens: words (letters/digits, with
inner hyphens or apostrophes) and single punctuation marks. Real embedding models
use subword tokenizers (one word is ~1.3 tokens on average for English). The model
isn't chosen yet (docs/ARCHITECTURE.md §8), so counting with some other model's
tokenizer would be false precision; when it is chosen, its tokenizer can replace
`count_tokens` and the stored chunks are rebuilt (app/commands/rechunk.py).
"""

import bisect
import re
from collections import Counter
from dataclasses import asdict, dataclass

CHUNKER_VERSION = 1  # bump when the algorithm changes, so stored chunks are rebuilt
TOKENIZER = "regex-words-v1"

TOKEN = re.compile(r"\w+(?:[-'\u2019]\w+)*|[^\w\s]")
# A word for the "is this chunk meaningful" check: at least two letters.
WORD = re.compile(r"[^\W\d_]{2,}")
MIN_WORDS = 3  # a chunk with fewer real words (page numbers, stray symbols) is dropped

# Running headers / footers: short lines in the first or last EDGE_LINES lines of a
# page that repeat (digits ignored) on at least half the pages, and at least 3.
# Short, because digits are ignored: two long body lines differing only in numbers
# must not count as "the same line".
EDGE_LINES = 4
MAX_RUNNING_LINE_WORDS = 12
REPEAT_MIN_PAGES = 3
REPEAT_MIN_SHARE = 0.5

# Headings. Numbered: "3.2 Attention" or "3.2" alone on a line followed by the title
# line. Section numbers are small (≤ 20 per part), which rejects table rows such as
# "23.75 Deep-Att" or "88.3 Petrov et al."; titles are short, start with a capital,
# contain no citation brackets, and don't end like a sentence or a list (. , :).
SECTION_NUMBER = re.compile(r"(?:[1-9]|1\d|20)(?:\.(?:[1-9]|1\d|20)){0,3}\.?")
HEADING_TITLE = re.compile(r"[A-Z][A-Za-z][A-Za-z0-9 .,:&/()'\u2019-]{0,70}(?<![.,:])")
NAMED_HEADINGS = frozenset(
    {
        "abstract", "introduction", "background", "related work", "method", "methods",
        "materials and methods", "methodology", "results", "discussion",
        "results and discussion", "conclusion", "conclusions", "acknowledgments",
        "acknowledgements", "acknowledgment", "acknowledgement", "references",
        "bibliography", "appendix", "supplementary material",
    }
)  # fmt: skip
MAX_HEADING_WORDS = 10

# Sentence ends: . ! ? (plus closing quotes/brackets), then whitespace, then
# something that can start a sentence. Abbreviations are checked separately.
SENTENCE_END = re.compile(r"[.!?][\"'\u2019\u201d)\]]*\s+(?=[\"'\u2018\u201c(\[]?[A-Z0-9])")
ABBREVIATIONS = frozenset(
    {
        "al", "e.g", "i.e", "fig", "figs", "eq", "eqs", "sec", "secs", "ref", "refs",
        "tab", "vs", "cf", "no", "nos", "approx", "resp", "dr", "mr", "ms", "prof",
        "st", "inc", "ltd", "jr", "vol", "pp", "ch", "et", "etc", "ca", "viz",
    }
)  # fmt: skip


@dataclass(frozen=True)
class ChunkingConfig:
    """How to chunk. Defaults come from settings (CHUNK_SIZE_TOKENS, ...)."""

    chunk_size: int = 300  # target maximum tokens per chunk
    overlap: int = 50  # tokens repeated from the end of the previous chunk
    min_tokens: int = 40  # smaller pieces are merged into a neighbour

    def __post_init__(self) -> None:
        if self.chunk_size < 20:
            raise ValueError("chunk_size must be at least 20 tokens")
        if not 0 <= self.overlap < self.chunk_size // 2:
            raise ValueError("overlap must be at least 0 and less than half of chunk_size")
        if not 1 <= self.min_tokens < self.chunk_size:
            raise ValueError("min_tokens must be at least 1 and less than chunk_size")

    def describe(self) -> dict:
        """What's stored on paper_files.chunking, to know later how chunks were made."""
        return {"version": CHUNKER_VERSION, "tokenizer": TOKENIZER, **asdict(self)}


@dataclass(frozen=True)
class Chunk:
    index: int  # 0-based position in the document
    text: str  # whitespace-normalized
    token_count: int
    start_page: int  # 1-based, like paper_pages.page_number
    start_offset: int  # character offset into that page's text
    end_page: int
    end_offset: int  # exclusive
    section: str | None  # the heading the chunk falls under, if one was found


def count_tokens(text: str) -> int:
    return len(TOKEN.findall(text))


# --- the document --------------------------------------------------------------------


class _Document:
    """The pages joined by '\\n', and where each page starts in that string."""

    def __init__(self, pages: list[str]) -> None:
        self.starts: list[int] = []
        position = 0
        for text in pages:
            self.starts.append(position)
            position += len(text) + 1  # + the joining newline
        self.text = "\n".join(pages)

    def locate(self, position: int) -> tuple[int, int]:
        """(1-based page, offset in that page) of a position in the joined string."""
        page_index = bisect.bisect_right(self.starts, position) - 1
        return page_index + 1, position - self.starts[page_index]


@dataclass
class _Span:
    """A piece of the document: [start, end) in the joined string."""

    start: int
    end: int
    tokens: int
    section: str | None
    heading: bool = False  # this span is a heading line (starts a section)
    carried: bool = False  # repeated from the previous chunk as overlap, not new content


def _lines(text: str, base: int) -> list[tuple[int, int, str]]:
    """(start, end, stripped content) of each line, positions offset by `base`."""
    lines = []
    position = 0
    for raw in text.split("\n"):
        lines.append((base + position, base + position + len(raw), raw.strip()))
        position += len(raw) + 1
    return lines


def _edge_key(line: str) -> str:
    return re.sub(r"\d+", "#", line)


def _mask_running_lines(doc: _Document, pages: list[str]) -> str:
    """Blank out running headers and footers (repeated lines at page edges)."""
    edges = []
    for page_index, page in enumerate(pages):
        lines = [line for line in _lines(page, doc.starts[page_index]) if line[2]]
        candidates = lines[:EDGE_LINES] + lines[-EDGE_LINES:] if len(lines) > 2 * EDGE_LINES else lines
        edges.append([line for line in candidates if _could_be_running(line, lines)])
    counts = Counter(key for page_edges in edges for key in {_edge_key(line[2]) for line in page_edges})
    threshold = max(REPEAT_MIN_PAGES, len(pages) * REPEAT_MIN_SHARE)
    repeated = {key for key, n in counts.items() if n >= threshold}

    # Build the masked string in one pass (rebuilding it per line would be quadratic).
    ranges = sorted((start, end) for page_edges in edges for start, end, content in page_edges if _edge_key(content) in repeated)
    parts, cursor = [], 0
    for start, end in ranges:
        parts += [doc.text[cursor:start], " " * (end - start)]
        cursor = end
    parts.append(doc.text[cursor:])
    return "".join(parts)


def _could_be_running(line: tuple[int, int, str], page_lines: list[tuple[int, int, str]]) -> bool:
    """Short, and not the number of a two-line heading ("1" followed by "Introduction")."""
    content = line[2]
    if len(content.split()) > MAX_RUNNING_LINE_WORDS:
        return False
    if SECTION_NUMBER.fullmatch(content):
        position = page_lines.index(line)
        following = page_lines[position + 1][2] if position + 1 < len(page_lines) else ""
        if _heading_title(following, numbered=True):
            return False
    return True


def _find_headings(text: str) -> list[tuple[int, int, str]]:
    """(start, end, title) of each heading line, in document order.

    Numbered headings must continue the numbering plausibly: later than the previous
    numbered heading, and its first number at most 2 higher (a skipped "1" can happen
    when a page-edge "1" is masked as a page number). That rejects table rows like
    "7.17 ResNet" after section 4.2. After "References", numbered lines are list
    entries ("3 Carroll SB (2001) ..."), so only named headings (Appendix) count.
    """
    lines = _lines(text, 0)
    headings = []
    previous: tuple[int, ...] = (0,)
    in_references = False
    i = 0
    while i < len(lines):
        start, end, content = lines[i]
        title = _heading_title(content)
        consumed = 0
        if title is None and SECTION_NUMBER.fullmatch(content) and i + 1 < len(lines):
            # "3.2" on its own line, the title on the next one.
            following = lines[i + 1][2]
            if _heading_title(following, numbered=True):
                title = f"{content.rstrip('.')} {following}"
                end, consumed = lines[i + 1][1], 1
        if title is not None:
            number = _section_number(title)
            if number is None:  # a named heading
                in_references = title.lower() in ("references", "bibliography")
                headings.append((start, end, title))
                i += consumed
            elif not in_references and number > previous and number[0] <= previous[0] + 2:
                previous = number
                headings.append((start, end, title))
                i += consumed
        i += 1
    return headings


def _section_number(title: str) -> tuple[int, ...] | None:
    first = title.split(" ", 1)[0].rstrip(".")
    return tuple(int(part) for part in first.split(".")) if SECTION_NUMBER.fullmatch(first) else None


def _heading_title(line: str, numbered: bool = False) -> str | None:
    if not line or len(line.split()) > MAX_HEADING_WORDS + 1:
        return None
    if line[0].isupper() and line.lower().rstrip(".:") in NAMED_HEADINGS:  # "Methods", "METHODS"; not "method"
        return line.rstrip(".:")
    if numbered:  # the title half of a two-line heading
        return line if HEADING_TITLE.fullmatch(line) else None
    number, _, rest = line.partition(" ")
    rest = rest.strip()
    if SECTION_NUMBER.fullmatch(number) and HEADING_TITLE.fullmatch(rest):
        return f"{number.rstrip('.')} {rest}"
    return None


def _token_spans(text: str, start: int, end: int) -> list[tuple[int, int]]:
    """(start, end) of each token in [start, end), as document positions."""
    return [(start + m.start(), start + m.end()) for m in TOKEN.finditer(text[start:end])]


def _sentences(text: str, start: int, end: int, section: str | None) -> list[_Span]:
    """Split [start, end) into sentence spans (leading/trailing whitespace trimmed)."""
    spans = []
    cursor = start
    for match in SENTENCE_END.finditer(text, start, end):
        if _is_abbreviation(text, cursor, match.start()):
            continue
        spans.append((cursor, match.start() + 1))
        cursor = match.end()
    spans.append((cursor, end))

    result = []
    for s, e in spans:
        piece = text[s:e]
        stripped_left = len(piece) - len(piece.lstrip())
        stripped_right = len(piece) - len(piece.rstrip())
        s, e = s + stripped_left, e - stripped_right
        tokens = count_tokens(text[s:e]) if e > s else 0
        if tokens:
            result.append(_Span(s, e, tokens, section))
    return result


def split_sentences(text: str) -> list[tuple[int, int]]:
    """Sentence spans (start, end) in `text`, with the same abbreviation-aware rules the
    chunker uses. Public so other text (e.g. LLM answers, services/citations.py) is
    split the same way."""
    return [(span.start, span.end) for span in _sentences(text, 0, len(text), None)]


def _is_abbreviation(text: str, sentence_start: int, dot: int) -> bool:
    """Is the '.' at `dot` the end of an abbreviation or an initial, not of a sentence?"""
    if text[dot] != ".":
        return False
    word = re.search(r"([A-Za-z.]+)$", text[max(sentence_start, dot - 24) : dot])  # only the last word matters
    if not word:
        return False
    token = word.group(1).lower()
    if token in ABBREVIATIONS:
        return True
    return len(token) == 1  # an initial: "G. E. Hinton"


def _split_long(text: str, span: _Span, size: int, overlap: int) -> list[_Span]:
    """A sentence longer than a chunk (a table, a reference list): windows of tokens."""
    tokens = _token_spans(text, span.start, span.end)
    step = size - overlap
    windows = []
    for first in range(0, len(tokens), step):
        window = tokens[first : first + size]
        windows.append(_Span(window[0][0], window[-1][1], len(window), span.section, span.heading and first == 0))
        if first + size >= len(tokens):
            break
    return windows


# --- packing -------------------------------------------------------------------------


def _segments(text: str) -> list[_Span]:
    """Headings and sentences in document order, each sentence tagged with its section."""
    units: list[_Span] = []
    section = None
    cursor = 0
    for start, end, title in [*_find_headings(text), (len(text), len(text), None)]:
        units.extend(_sentences(text, cursor, start, section))
        if title is None:
            break
        section = title
        units.append(_Span(start, end, count_tokens(text[start:end]), section, heading=True))
        cursor = end
    return units


def _pack(text: str, units: list[_Span], config: ChunkingConfig) -> list[list[_Span]]:
    """Group units into chunks of at most chunk_size tokens, with overlap."""
    groups: list[list[_Span]] = []
    current: list[_Span] = []
    size = 0

    def flush(carry_overlap: bool) -> None:
        nonlocal current, size
        if not current:
            return
        groups.append(current)
        carried = _overlap_tail(text, current, config.overlap) if carry_overlap else []
        current, size = carried, sum(u.tokens for u in carried)

    for unit in units:
        pieces = [unit] if unit.tokens <= config.chunk_size else _split_long(text, unit, config.chunk_size, config.overlap)
        for piece in pieces:
            # A heading starts a new chunk (no overlap from the previous section),
            # unless what's collected so far is too small to stand alone.
            if piece.heading and _new_tokens(current) >= config.min_tokens:
                flush(carry_overlap=False)
            if size + piece.tokens > config.chunk_size and _has_new_content(current):
                flush(carry_overlap=True)
                if size + piece.tokens > config.chunk_size:  # the overlap itself doesn't leave room
                    current, size = [], 0
            current.append(piece)
            size += piece.tokens
    if _has_new_content(current):
        groups.append(current)

    # A too-small last chunk joins the one before it, if that stays within chunk_size
    # (the size is a hard limit). If not, it stays: with its overlap it isn't tiny.
    if len(groups) > 1 and _new_tokens(groups[-1]) < config.min_tokens:
        tail = [u for u in groups[-1] if not u.carried]
        if sum(u.tokens for u in groups[-2]) + sum(u.tokens for u in tail) <= config.chunk_size:
            groups.pop()
            groups[-1].extend(tail)
    return groups


def _overlap_tail(text: str, group: list[_Span], overlap: int) -> list[_Span]:
    """The last whole sentences of `group` totalling ≤ overlap tokens; if even the last
    sentence is longer, its last `overlap` tokens."""
    if overlap == 0:
        return []
    tail: list[_Span] = []
    total = 0
    for unit in reversed(group):
        if total + unit.tokens > overlap:
            break
        tail.insert(0, unit)
        total += unit.tokens
    if not tail:
        last = group[-1]
        tokens = _token_spans(text, last.start, last.end)[-overlap:]
        tail = [_Span(tokens[0][0], tokens[-1][1], len(tokens), last.section)]
    return [_Span(u.start, u.end, u.tokens, u.section, carried=True) for u in tail]


def _has_new_content(group: list[_Span]) -> bool:
    return any(not u.carried for u in group)


def _new_tokens(group: list[_Span]) -> int:
    return sum(u.tokens for u in group if not u.carried)


def _main_section(group: list[_Span]) -> str | None:
    """The section most of the chunk's new text belongs to. A chunk usually lies in one
    section; it spans two when a fragment too small to stand alone (a title block before
    "Abstract") was kept with the next section, and then the larger part names it."""
    tokens: Counter[str | None] = Counter()
    for unit in group:
        if not unit.carried:
            tokens[unit.section] += unit.tokens
    return max(tokens, key=tokens.__getitem__) if tokens else group[0].section


# --- the entry point -------------------------------------------------------------------


def chunk_pages(pages: list[str], config: ChunkingConfig | None = None) -> list[Chunk]:
    """Chunk a document given as its pages' texts (page 1 first). Empty pages are fine."""
    config = config or ChunkingConfig()
    if not any(page.strip() for page in pages):
        return []
    doc = _Document(pages)
    text = _mask_running_lines(doc, pages)
    groups = _pack(text, _segments(text), config)

    chunks: list[Chunk] = []
    for group in groups:
        start, end = group[0].start, group[-1].end
        body = " ".join(text[start:end].split())
        if len(WORD.findall(body)) < MIN_WORDS:
            continue  # page numbers, stray symbols: nothing to retrieve
        start_page, start_offset = doc.locate(start)
        end_page, end_last = doc.locate(end - 1)
        section = _main_section(group)
        chunks.append(
            Chunk(
                index=len(chunks),
                text=body,
                token_count=count_tokens(body),
                start_page=start_page,
                start_offset=start_offset,
                end_page=end_page,
                end_offset=end_last + 1,
                section=section,
            )
        )
    return chunks
