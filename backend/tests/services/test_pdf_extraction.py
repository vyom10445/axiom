"""pdf_extraction: text, detected metadata with honest confidence, and every failure mode."""

from pathlib import Path

import pytest

from app.services import pdf_extraction
from app.services.pdf_extraction import ExtractionFailure, clean_text, extract_pdf
from tests.fakes import (
    make_blank_pdf,
    make_encrypted_pdf,
    make_pdf,
    make_research_pdf,
    make_scanned_pdf,
)

TITLE = "Organizing Research Papers with Layout Signals"


@pytest.fixture
def write(tmp_path: Path):
    def _write(data: bytes, name: str = "paper.pdf") -> Path:
        path = tmp_path / name
        path.write_bytes(data)
        return path

    return _write


def failure_code(path: Path) -> str:
    with pytest.raises(ExtractionFailure) as caught:
        extract_pdf(path)
    return caught.value.code


# --- text ------------------------------------------------------------------------------


def test_extracts_text_page_by_page(write) -> None:
    result = extract_pdf(write(make_research_pdf(body_pages=3)))

    assert len(result.pages) == 3
    assert result.pages[0].startswith("Organizing Research Papers with Layout")  # the title wraps
    assert result.pages[1].startswith("Page 2.") and result.pages[2].startswith("Page 3.")
    assert result.document["page_count"] == 3 and result.document["pages_without_text"] == 0
    assert result.warnings == []


def test_clean_text_removes_what_postgres_cannot_store() -> None:
    # NUL is not allowed in PostgreSQL text; a lone surrogate can't be encoded as UTF-8.
    assert clean_text("a\x00b\ud800c  \n\n") == "ab?c"
    assert clean_text("e\u0301") == "\u00e9"  # NFC: one code point


# --- metadata detection ------------------------------------------------------------------


def test_title_from_layout_is_medium_confidence(write) -> None:
    result = extract_pdf(write(make_research_pdf()))
    assert (result.title.value, result.title.source, result.title.confidence) == (TITLE, "pdf_layout", "medium")


def test_multi_line_titles_are_joined(write) -> None:
    long_title = "A Very Long Title That Certainly Needs More Than One Line to Be Printed in Full"
    assert extract_pdf(write(make_research_pdf(title=long_title))).title.value == long_title


def test_metadata_and_layout_agreeing_is_high_confidence(write) -> None:
    result = extract_pdf(write(make_research_pdf(metadata={"title": TITLE})))
    assert (result.title.source, result.title.confidence) == ("pdf_metadata", "high")


@pytest.mark.parametrize("junk", ["Microsoft Word - draft3.docx", "pone.0000217 1..8", "untitled", "x"])
def test_junk_metadata_titles_are_ignored(write, junk: str) -> None:
    result = extract_pdf(write(make_research_pdf(metadata={"title": junk})))
    assert result.title.value == TITLE and result.title.source == "pdf_layout"


def test_conflicting_metadata_title_is_reported_not_trusted(write) -> None:
    result = extract_pdf(write(make_research_pdf(metadata={"title": "An Entirely Different Working Title"})))
    assert result.title.source == "pdf_layout" and result.title.confidence == "medium"
    assert any("metadata title differs" in warning for warning in result.warnings)


def test_no_visually_distinct_title_means_none(write) -> None:
    # make_pdf: a single line of text, nothing stands out from the body.
    assert extract_pdf(write(make_pdf("just some words on a page"))).title is None


def test_abstract_stops_at_the_introduction(write) -> None:
    abstract = extract_pdf(write(make_research_pdf())).abstract
    assert abstract.value.startswith("Large collections of research papers")
    assert abstract.value.endswith("author detection remains difficult.")
    assert "Introduction" not in abstract.value and abstract.confidence == "medium"


def test_abstract_stops_at_footnotes(write) -> None:
    # Like "Attention Is All You Need": footnotes follow the abstract when the
    # introduction starts on the next page.
    data = make_research_pdf(abstract=None, extra_first_page_lines=(
        "Abstract",
        *[pdf_extraction._squash(line) for line in __import__("textwrap").wrap(
            "Short abstract text that is long enough to count as an abstract for the detector, "
            "and it keeps going for a while to pass the minimum length check of the extractor.", 90)],
        # ASCII "*": the test PDF's base-14 Helvetica can't encode \u2217 or \u2020 (real
        # papers use those; "Attention Is All You Need" is checked in the smoke test).
        "*Work performed while at Example Lab.",
        "31st Conference on Something, Somewhere.",
    ))
    abstract = extract_pdf(write(data)).abstract
    assert abstract.value.endswith("minimum length check of the extractor.")


def test_no_abstract_heading_means_none(write) -> None:
    assert extract_pdf(write(make_research_pdf(abstract=None))).abstract is None


def test_authors_from_metadata_are_medium(write) -> None:
    result = extract_pdf(write(make_research_pdf(metadata={"author": "Ada Lovelace ; Charles Babbage"})))
    assert (result.authors.value, result.authors.confidence) == (["Ada Lovelace", "Charles Babbage"], "medium")


def test_authors_from_layout_are_only_low_confidence(write) -> None:
    result = extract_pdf(write(make_research_pdf(authors=("Grace Hopper", "Edsger W. Dijkstra"))))
    assert result.authors.value == ["Grace Hopper", "Edsger W. Dijkstra"]  # the affiliation line is excluded
    assert (result.authors.source, result.authors.confidence) == ("pdf_layout", "low")


def test_implausible_metadata_authors_fall_back_to_layout(write) -> None:
    result = extract_pdf(write(make_research_pdf(metadata={"author": "admin"})))
    assert result.authors.source == "pdf_layout"


def test_arxiv_id_from_the_rotated_stamp(write) -> None:
    result = extract_pdf(write(make_research_pdf(arxiv_stamp="arXiv:2401.01234v3 [cs.DL] 3 Jan 2024")))
    assert (result.arxiv_id.value, result.arxiv_id.confidence) == ("2401.01234", "high")
    assert result.title.value == TITLE  # the 20pt vertical stamp isn't mistaken for the title


def test_a_labelled_doi_is_high_and_a_bare_one_low(write) -> None:
    labelled = extract_pdf(write(make_research_pdf(extra_first_page_lines=("doi:10.1234/Example.5678.",))))
    bare = extract_pdf(write(make_research_pdf(extra_first_page_lines=("See 10.5555/cited.work for details",))))

    assert (labelled.doi.value, labelled.doi.confidence) == ("10.1234/example.5678", "high")  # normalized
    assert (bare.doi.value, bare.doi.confidence) == ("10.5555/cited.work", "low")


def test_keywords(write) -> None:
    result = extract_pdf(write(make_research_pdf(extra_first_page_lines=("Keywords: PDF parsing; metadata; layout",))))
    assert result.keywords.value == ["PDF parsing", "metadata", "layout"]


def test_metadata_document_shape(write) -> None:
    document = extract_pdf(write(make_research_pdf())).metadata_document()
    assert set(document) == {"title", "authors", "abstract", "doi", "arxiv_id", "keywords", "document", "warnings", "extractor"}
    assert document["doi"] is None  # not detected is null, never a guess
    assert document["extractor"]["library"] == "pymupdf"


# --- failures ----------------------------------------------------------------------------


def test_scanned_pdf_is_no_text_layer(write) -> None:
    assert failure_code(write(make_scanned_pdf(pages=2))) == "no_text_layer"


def test_partly_scanned_pdf_completes_with_a_warning(write) -> None:
    result = extract_pdf(write(make_scanned_pdf(pages=1, text_pages_first=make_research_pdf())))
    assert result.document["pages_without_text"] == 1
    assert result.warnings == ["1 of 2 pages have no extractable text (blank, or scanned images)"]


def test_blank_pdf_is_empty_document(write) -> None:
    assert failure_code(write(make_blank_pdf())) == "empty_document"


def test_password_protected_pdf_is_encrypted(write) -> None:
    assert failure_code(write(make_encrypted_pdf("secret"))) == "encrypted"


def test_permissions_only_encryption_is_readable_and_recorded(write) -> None:
    result = extract_pdf(write(make_encrypted_pdf(user_password=None)))
    assert result.title.value == TITLE
    assert "AES" in result.document["encryption"]


@pytest.mark.parametrize(
    "data",
    [b"%PDF-1.7\n" + bytes(range(256)) * 50, make_research_pdf()[:400]],
    ids=["garbage-after-header", "truncated"],
)
def test_damaged_pdfs_are_unreadable(write, data: bytes) -> None:
    assert failure_code(write(data)) == "unreadable"


def test_page_limit(write, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(pdf_extraction, "MAX_PAGES", 2)
    assert failure_code(write(make_research_pdf(body_pages=3))) == "too_many_pages"


def test_failure_messages_are_safe_to_show(write) -> None:
    with pytest.raises(ExtractionFailure) as caught:
        extract_pdf(write(b"%PDF-1.7\nnot really"))
    assert "Traceback" not in caught.value.message and str(write.__name__) not in caught.value.message
