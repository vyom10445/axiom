"""Evidence attribution: tie each claim of an answer to the passages it cites, and
check what can be checked mechanically.

    attribute(answer, passages) -> Attribution(blocks=[Block(claims=[Claim, …]), …], summary)

How an answer becomes claims:
  * blocks: one per line of the answer: a list item ("- …", "1. …"), a heading (a
    short line ending in ":" or a "#"/bold-only line), or a paragraph;
  * claims: each block split into sentences (the chunker's own splitter, so "et al."
    and "e.g." don't end a sentence). A claim is the unit a citation belongs to.

Each claim gets:
  * citations: the [n] markers inside it that refer to supplied passages;
  * status:
        cited         it carries at least one valid citation (the model attributed it)
        uncited       a factual-looking sentence with no citation: unsupported as written
        insufficient  it says the paper doesn't contain the information
        no_claim      a heading or lead-in ("The results are:"): nothing to support
  * evidence checks, for cited claims, against the text of the passages it cites:
        unmatched_numbers  numbers (≥ 10, or with a decimal point or %) in the claim that
                           appear in none of its cited passages, e.g. a misread table value
        unmatched_quotes   quoted text ("…", ≥ 3 words) that isn't verbatim in its cited
                           passages: a fabricated quotation

What "cited" does NOT mean: that the passage supports the sentence. The model chose
the citation; the checks above only catch some kinds of mismatch (numbers, quotes).
A claim with no unmatched numbers can still be wrong. Clients must say "cited", never
"verified" (docs/ARCHITECTURE.md §6.13).
"""

import re
from dataclasses import dataclass, field
from typing import Literal

from app.services.chunking import split_sentences

# [2], [1, 3], [2-4], [Passage 2]: the same forms paper_qa.check_grounding accepts.
CITATION = re.compile(r"\[(?:(?:passage|context|source)\s*)?(\d+(?:\s*[,–-]\s*\d+)*)\]", re.IGNORECASE)
INSUFFICIENT = re.compile(
    r"(does not|doesn't|do not|don't) (contain|provide|include|mention|give|state|specify|report) "
    r"(enough|sufficient|any)? ?(information|details|evidence|data)?|not enough information|"
    r"insufficient (information|evidence)|(is|are) not (mentioned|stated|reported|specified|provided)",
    re.IGNORECASE,
)
LIST_ITEM = re.compile(r"^(?P<indent>\s*)(?:[*\-•+]|(?P<number>\d{1,2})[.)])\s+(?P<text>.*)$")
HEADING_MARK = re.compile(r"^#{1,6}\s+")
BOLD_ONLY = re.compile(r"^\*\*[^*]+\*\*:?$")
# A number worth checking: has a decimal point or a %, or is ≥ 10. Small integers are
# skipped: "two sub-layers" in a passage would never match a claim's "2".
NUMBER = re.compile(r"(?<![\w.])(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?(\s?%)?(?![\w])")
QUOTE = re.compile(r"[\"\u201c]([^\"\u201c\u201d]{12,300})[\"\u201d]")

ClaimStatus = Literal["cited", "uncited", "insufficient", "no_claim"]
BlockType = Literal["paragraph", "list_item", "heading"]


@dataclass(frozen=True)
class Claim:
    text: str  # the sentence as written, citation markers removed (light markdown kept: **bold**)
    citations: list[int]  # valid passage numbers it cites, in order
    status: ClaimStatus
    unmatched_numbers: list[str] = field(default_factory=list)
    unmatched_quotes: list[str] = field(default_factory=list)
    invalid_citations: list[int] = field(default_factory=list)  # [n] it cites that weren't supplied


@dataclass(frozen=True)
class Block:
    type: BlockType
    depth: int  # list nesting, 0 = top level
    number: int | None  # the list item's number, for "1." lists
    claims: list[Claim]


@dataclass(frozen=True)
class Summary:
    claims: int  # claims that assert something (cited + uncited)
    cited: int
    uncited: int
    insufficient: int
    with_unmatched_evidence: int  # cited claims with an unmatched number or quote


@dataclass(frozen=True)
class Attribution:
    blocks: list[Block]
    summary: Summary


def attribute(answer: str, passages: list[str]) -> Attribution:
    """`passages[i]` is the text of passage number i + 1, as sent to the model."""
    blocks: list[Block] = []
    for line in answer.splitlines():
        if not line.strip():
            continue
        block_type, depth, number, text = _block(line)
        claims = [c for c in (_claim(sentence, block_type, passages) for sentence in _sentences(text)) if c is not None]
        if claims:
            blocks.append(Block(type=block_type, depth=depth, number=number, claims=claims))

    all_claims = [c for b in blocks for c in b.claims]
    cited = [c for c in all_claims if c.status == "cited"]
    return Attribution(
        blocks=blocks,
        summary=Summary(
            claims=sum(c.status in ("cited", "uncited") for c in all_claims),
            cited=len(cited),
            uncited=sum(c.status == "uncited" for c in all_claims),
            insufficient=sum(c.status == "insufficient" for c in all_claims),
            with_unmatched_evidence=sum(bool(c.unmatched_numbers or c.unmatched_quotes) for c in cited),
        ),
    )


def page_label(start_page: int, end_page: int) -> str:
    """How a source's location is written everywhere: "p. 4" or "pp. 4–5" (PDF pages,
    1-based, as the Reader numbers them; not the page numbers printed in the paper)."""
    return f"p. {start_page}" if start_page == end_page else f"pp. {start_page}–{end_page}"


def _block(line: str) -> tuple[BlockType, int, int | None, str]:
    if match := LIST_ITEM.match(line):
        depth = min(len(match.group("indent").expandtabs(4)) // 2, 3)
        number = int(match.group("number")) if match.group("number") else None
        return "list_item", depth, number, match.group("text")
    stripped = line.strip()
    if HEADING_MARK.match(stripped):
        return "heading", 0, None, HEADING_MARK.sub("", stripped)
    if BOLD_ONLY.match(stripped):
        return "heading", 0, None, stripped
    return "paragraph", 0, None, stripped


def _sentences(text: str) -> list[str]:
    return [text[start:end] for start, end in split_sentences(text)] or [text]


def _claim(sentence: str, block_type: BlockType, passages: list[str]) -> Claim | None:
    numbers: list[int] = []
    for match in CITATION.finditer(sentence):
        for n in expand_citations(match.group(1)):
            if n not in numbers:
                numbers.append(n)
    text = _tidy(CITATION.sub("", sentence))
    if not re.search(r"\w", text):
        return None  # only citation markers or punctuation
    valid = [n for n in numbers if 1 <= n <= len(passages)]
    invalid = [n for n in numbers if not 1 <= n <= len(passages)]

    if INSUFFICIENT.search(text) and not valid:
        status: ClaimStatus = "insufficient"
    elif valid:
        status = "cited"
    elif block_type == "heading" or _is_lead_in(text):
        status = "no_claim"
    else:
        status = "uncited"

    if status != "cited":
        return Claim(text=text, citations=[], status=status, invalid_citations=invalid)
    numbers, quotes = check_evidence(text, [passages[n - 1] for n in valid])
    return Claim(
        text=text,
        citations=valid,
        status=status,
        unmatched_numbers=numbers,
        unmatched_quotes=quotes,
        invalid_citations=invalid,
    )


def check_evidence(text: str, cited_passages: list[str]) -> tuple[list[str], list[str]]:
    """(numbers, quotations) in `text` that appear in none of `cited_passages`.
    Used for answer claims here and for analysis items (services/paper_analysis.py)."""
    evidence = _normalize(" ".join(cited_passages))
    return (
        [n for n in _numbers(text) if not _number_in(n, evidence)],
        [q for q in _quotes(text) if _normalize(q) not in evidence],
    )


def _is_lead_in(text: str) -> bool:
    """ "The encoder is structured as follows:" or "**Encoder:**": introduces, asserts nothing."""
    plain = text.replace("*", "").strip()
    return plain.endswith(":") and len(plain.split()) <= 14


def _tidy(text: str) -> str:
    text = re.sub(r"\s+([.,;:!?])", r"\1", text)  # "gradients [2]." → "gradients."
    return re.sub(r"\s{2,}", " ", text).strip()


def _normalize(text: str) -> str:
    """For comparing quotes and numbers: one kind of quote and dash, no markdown,
    collapsed whitespace, lower case, and hyphens between letters dropped, on both sides,
    so PDF line-break hyphenation ("position- wise") matches "position-wise"."""
    text = text.translate(str.maketrans({"\u2018": "'", "\u2019": "'", "\u201c": '"', "\u201d": '"', "\u2013": "-", "\u2014": "-", "\u2212": "-"}))
    text = text.replace("*", "")
    text = re.sub(r"([^\W\d])-\s*([^\W\d])", r"\1\2", text)  # letters only: "3-4" stays a range
    return re.sub(r"\s+", " ", text).strip().lower()


def _numbers(text: str) -> list[str]:
    found: list[str] = []
    for match in NUMBER.finditer(text.replace("*", "")):
        whole, decimals, percent = match.group(1), match.group(2), match.group(3)
        value = whole.replace(",", "") + (f".{decimals}" if decimals else "")
        if decimals is None and percent is None and int(whole.replace(",", "")) < 10:
            continue  # small integers: too ambiguous to check (see NUMBER)
        if value not in found:
            found.append(value)
    return found


def _number_in(value: str, evidence: str) -> bool:
    """Is the number in the passages, written with or without thousands separators?"""
    variants = {value}
    if "." not in value and len(value) > 3:
        variants.add(f"{int(value):,}")  # 100000 → 100,000
    return any(re.search(rf"(?<![\d.]){re.escape(v)}(?![\d]|\.\d)", evidence) for v in variants)


def _quotes(text: str) -> list[str]:
    return [q.strip() for q in QUOTE.findall(text) if len(q.split()) >= 3]


def expand_citations(group: str) -> list[int]:
    """'1, 3' → [1, 3]; '2-4' → [2, 3, 4] (capped, so '[1-9999]' can't explode)."""
    numbers: list[int] = []
    for part in re.split(r"\s*,\s*", group):
        if bounds := re.fullmatch(r"(\d+)\s*[–-]\s*(\d+)", part):
            low, high = int(bounds.group(1)), int(bounds.group(2))
            numbers.extend(range(low, min(high, low + 50) + 1) if low <= high else [low, high])
        else:
            numbers.append(int(part))
    return numbers
