"""chunking: sizes, overlap, page spans, offsets, headings, running headers, edge cases.

Pure functions: no database. Real papers are checked by hand (docs/SESSION_LOG.md).
"""

import pytest

from app.services.chunking import CHUNKER_VERSION, Chunk, ChunkingConfig, chunk_pages, count_tokens

SMALL = ChunkingConfig(chunk_size=60, overlap=15, min_tokens=10)


def sentence(n: int, words: int = 9) -> str:
    """A distinct sentence of `words` words + a full stop (words + 1 tokens)."""
    return " ".join([f"Sentence{n}"] + ["word"] * (words - 1)) + "."


def paragraph(first: int, count: int) -> str:
    return " ".join(sentence(i) for i in range(first, first + count))


def source(pages: list[str], chunk: Chunk) -> str:
    """The chunk's span of the original pages, located only by its stored offsets."""
    if chunk.start_page == chunk.end_page:
        return pages[chunk.start_page - 1][chunk.start_offset : chunk.end_offset]
    parts = [pages[chunk.start_page - 1][chunk.start_offset :]]
    parts += pages[chunk.start_page : chunk.end_page - 1]
    parts.append(pages[chunk.end_page - 1][: chunk.end_offset])
    return "\n".join(parts)


def normalized(text: str) -> str:
    return " ".join(text.split())


# --- tokens ----------------------------------------------------------------------------


def test_tokens_are_words_and_punctuation() -> None:
    # Self-attention | isn't | new | ( | Vaswani | et | al | . | , | 2017 | ) | .
    assert count_tokens("Self-attention isn't new (Vaswani et al., 2017).") == 12
    assert count_tokens("") == 0
    assert count_tokens("   \n ") == 0


# --- sizes, overlap, offsets -------------------------------------------------------------


def test_chunks_respect_the_size_and_cover_the_text_in_order() -> None:
    pages = [paragraph(0, 20)]  # 20 sentences x 10 tokens = 200 tokens
    chunks = chunk_pages(pages, SMALL)

    assert len(chunks) > 3
    assert [c.index for c in chunks] == list(range(len(chunks)))
    assert all(c.token_count <= SMALL.chunk_size for c in chunks)
    # Every sentence appears, in order, and chunks start and end on sentence boundaries.
    joined = " ".join(c.text for c in chunks)
    positions = [joined.index(f"Sentence{i} ") for i in range(20)]
    assert positions == sorted(positions)
    assert all(c.text.startswith("Sentence") and c.text.endswith(".") for c in chunks)


def test_consecutive_chunks_overlap_by_whole_sentences() -> None:
    chunks = chunk_pages([paragraph(0, 20)], SMALL)
    for previous, current in zip(chunks, chunks[1:], strict=False):
        overlap = [s for s in current.text.split(". ") if s and s.rstrip(".") + "." in previous.text]
        repeated = " ".join(overlap)
        assert 0 < count_tokens(repeated) <= SMALL.overlap + 1
        assert current.start_offset < previous.end_offset  # the spans overlap in the source


def test_no_overlap_when_configured_off() -> None:
    chunks = chunk_pages([paragraph(0, 20)], ChunkingConfig(chunk_size=60, overlap=0, min_tokens=10))
    assert all(b.start_offset >= a.end_offset for a, b in zip(chunks, chunks[1:], strict=False))
    assert sum(c.token_count for c in chunks) == 200


def test_offsets_locate_each_chunk_in_the_original_pages() -> None:
    pages = [paragraph(0, 4), paragraph(4, 5), "", paragraph(9, 6)]
    chunks = chunk_pages(pages, SMALL)
    assert chunks
    for chunk in chunks:
        assert normalized(source(pages, chunk)) == chunk.text


def test_a_sentence_continuing_on_the_next_page_makes_a_chunk_spanning_both() -> None:
    pages = [paragraph(0, 3) + " This sentence starts on page one", "and ends on page two. " + paragraph(10, 2)]
    chunks = chunk_pages(pages, ChunkingConfig(chunk_size=200, overlap=0, min_tokens=10))

    assert len(chunks) == 1
    chunk = chunks[0]
    assert (chunk.start_page, chunk.end_page) == (1, 2)
    assert "starts on page one and ends on page two." in chunk.text
    assert normalized(source(pages, chunk)) == chunk.text


def test_an_overlong_sentence_is_split_into_token_windows() -> None:
    table = " ".join(f"cell{i}" for i in range(150))  # one "sentence" of 150 tokens, no full stop
    chunks = chunk_pages([table], SMALL)
    assert len(chunks) >= 3
    assert all(c.token_count <= SMALL.chunk_size for c in chunks)
    assert chunks[0].text.startswith("cell0 ") and chunks[-1].text.endswith("cell149")
    for chunk in chunks:
        assert normalized(source([table], chunk)) == chunk.text


def test_a_small_last_piece_joins_the_chunk_before_it() -> None:
    # 6 sentences = 60 tokens fills one chunk; a 4-token tail is below min_tokens.
    chunks = chunk_pages([paragraph(0, 6) + " Short tail here."], SMALL)
    assert chunks[-1].text.endswith("Short tail here.")
    assert all(c.token_count >= SMALL.min_tokens for c in chunks)


# --- sentences -----------------------------------------------------------------------------


def test_abbreviations_and_initials_do_not_end_sentences() -> None:
    text = (
        "As shown by Vaswani et al. in Fig. 2 the model works, e.g. on translation. "
        "G. E. Hinton reviewed it. " + paragraph(0, 2)
    )
    chunks = chunk_pages([text], ChunkingConfig(chunk_size=30, overlap=0, min_tokens=1))
    # The first sentence (21 tokens) is never cut at "al." / "Fig." / "e.g.".
    assert chunks[0].text.startswith("As shown by Vaswani et al. in Fig. 2 the model works, e.g. on translation.")


# --- structure: headings, running headers, empty pages ----------------------------------------


PAPER = [
    "A Study of Things\nAda Lovelace\nAbstract\n" + paragraph(0, 3) + "\n1\nIntroduction\n" + paragraph(10, 4) + "\n1",
    "Journal of Things | Vol 3\n" + paragraph(20, 3) + "\n2 Related Work\n" + paragraph(30, 3) + "\n2",
    "Journal of Things | Vol 3\n2.1 Older Work\n" + paragraph(40, 3) + "\nReferences\n[1] A. Author. A paper. 2020.\n3",
    "Journal of Things | Vol 3\n[2] B. Author. Another paper. 2021.\n1 Carroll SB (2001) Chance and necessity\n4",
]


def test_headings_set_sections_and_start_new_chunks() -> None:
    chunks = chunk_pages(PAPER, ChunkingConfig(chunk_size=200, overlap=20, min_tokens=10))
    sections = [c.section for c in chunks]
    assert sections == ["Abstract", "1 Introduction", "2 Related Work", "2.1 Older Work", "References"]
    by_section = {c.section: c for c in chunks}
    # The title block (7 tokens, below min_tokens) isn't a chunk of its own: it stays
    # with the Abstract, which most of that chunk is.
    assert by_section["Abstract"].text.startswith("A Study of Things Ada Lovelace Abstract Sentence0 ")
    # A section's chunk starts with its heading, and carries no overlap from the previous section.
    assert by_section["1 Introduction"].text.startswith("1 Introduction Sentence10 ")
    assert by_section["2 Related Work"].text.startswith("2 Related Work Sentence30 ")
    # The introduction continues across the page break into page 2.
    assert (by_section["1 Introduction"].start_page, by_section["1 Introduction"].end_page) == (1, 2)
    # A numbered line inside the references is an entry, not a heading.
    assert "1 Carroll SB (2001)" in by_section["References"].text


def test_running_headers_and_page_numbers_are_left_out_of_chunk_text() -> None:
    chunks = chunk_pages(PAPER, ChunkingConfig(chunk_size=200, overlap=0, min_tokens=10))
    text = " ".join(c.text for c in chunks)
    assert "Journal of Things" not in text
    assert "Sentence13 word word word word word word word word. Sentence20" in text  # no "1" page number between
    # The extracted pages themselves are untouched (chunking only reads them).
    assert PAPER[1].startswith("Journal of Things | Vol 3\n")


def test_a_line_repeated_in_the_body_is_kept() -> None:
    # Repeated, but not at a page edge: real content (e.g. a recurring phrase), kept.
    def page(i: int) -> str:
        lines = [sentence(i * 20 + n) for n in range(10)]
        lines.insert(5, "As noted above.")
        return "\n".join(lines)

    pages = [page(i) for i in range(4)]
    chunks = chunk_pages(pages, ChunkingConfig(chunk_size=400, overlap=0, min_tokens=10))
    assert " ".join(c.text for c in chunks).count("As noted above.") == 4


def test_table_rows_are_not_mistaken_for_headings() -> None:
    pages = ["1 Introduction\n" + paragraph(0, 3) + "\n23.75 Deep-Att + PosUnk [39]\n7.1 Model Size\n" + paragraph(5, 3)]
    chunks = chunk_pages(pages, ChunkingConfig(chunk_size=200, overlap=0, min_tokens=10))
    assert [c.section for c in chunks] == ["1 Introduction"]  # "7.1" after section 1 is out of sequence too


@pytest.mark.parametrize(
    "pages",
    [[], [""], ["", "  \n "], ["12\n", "13"], ["\u2022 \u2022 \u2022\n%%%\n1 2 3"]],
    ids=["no pages", "one empty page", "blank pages", "page numbers only", "symbols only"],
)
def test_nothing_meaningful_gives_no_chunks(pages: list[str]) -> None:
    assert chunk_pages(pages, SMALL) == []


def test_no_chunk_is_empty_or_meaningless_in_a_paper() -> None:
    chunks = chunk_pages(PAPER, SMALL)
    assert chunks
    assert all(c.text.strip() and c.token_count > 0 for c in chunks)
    assert all(sum(ch.isalpha() for ch in c.text) >= 6 for c in chunks)


def test_chunking_is_deterministic() -> None:
    assert chunk_pages(PAPER, SMALL) == chunk_pages(PAPER, SMALL)


# --- configuration ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    "kwargs",
    [
        {"chunk_size": 10},
        {"chunk_size": 100, "overlap": 50},
        {"chunk_size": 100, "overlap": -1},
        {"chunk_size": 100, "min_tokens": 100},
        {"chunk_size": 100, "min_tokens": 0},
    ],
)
def test_invalid_configs_are_rejected(kwargs: dict) -> None:
    with pytest.raises(ValueError):
        ChunkingConfig(**kwargs)


def test_describe_records_version_tokenizer_and_sizes() -> None:
    assert SMALL.describe() == {
        "version": CHUNKER_VERSION,
        "tokenizer": "regex-words-v1",
        "chunk_size": 60,
        "overlap": 15,
        "min_tokens": 10,
    }
