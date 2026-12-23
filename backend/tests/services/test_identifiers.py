"""Identifier normalization: one stored form, whoever writes it (services/identifiers.py)."""

import pytest
from pydantic import ValidationError

from app.schemas.papers import PaperUpdate
from app.services import identifiers


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("10.1038/NATURE14539", "10.1038/nature14539"),
        ("https://doi.org/10.1038/nature14539", "10.1038/nature14539"),
        ("http://dx.doi.org/10.1038/nature14539.", "10.1038/nature14539"),
        ("doi: 10.48550/arXiv.1706.03762", "10.48550/arxiv.1706.03762"),
        ("not a doi", None),
        ("https://example.org/10.1038/x", None),
    ],
)
def test_doi(raw: str, expected: str | None) -> None:
    assert identifiers.normalize_doi(raw) == expected


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("1706.03762", "1706.03762"),
        ("arXiv:1706.03762v7", "1706.03762"),
        ("http://arxiv.org/abs/1706.03762v7", "1706.03762"),
        ("https://arxiv.org/pdf/1706.03762v2.pdf", "1706.03762"),
        ("https://export.arxiv.org/abs/hep-th/9901001v1", "hep-th/9901001"),
        ("1706", None),
        ("http://arxiv.org/api/errors#incorrect_id_format", None),
    ],
)
def test_arxiv_id(raw: str, expected: str | None) -> None:
    assert identifiers.normalize_arxiv_id(raw) == expected


def test_arxiv_id_from_arxivs_doi_and_openalex_ids() -> None:
    assert identifiers.arxiv_id_from_doi("10.48550/arxiv.1706.03762") == "1706.03762"
    assert identifiers.arxiv_id_from_doi("10.1038/nature14539") is None
    assert identifiers.normalize_openalex_id("https://openalex.org/W2626778328") == "W2626778328"
    assert identifiers.normalize_openalex_id("w12") == "W12"
    assert identifiers.normalize_openalex_id("A5103024730") is None  # an author id, not a work


@pytest.mark.parametrize(
    "raw",
    ["10.1038/NATURE14539", "https://doi.org/10.1038/x.y.", "doi:10.48550/arXiv.1706.03762", "nonsense", "10.1/x"],
)
def test_a_users_doi_edit_is_stored_like_a_discovered_one(raw: str) -> None:
    """PaperUpdate keeps its own copy of the rules (schemas import nothing from app): they must agree."""
    try:
        edited = PaperUpdate(doi=raw).doi
    except ValidationError:
        edited = None
    assert edited == identifiers.normalize_doi(raw)


@pytest.mark.parametrize(
    "raw",
    [
        "arXiv:1706.03762v7",
        "https://arxiv.org/abs/2301.01234",
        "https://arxiv.org/pdf/1706.03762v2.pdf",
        "https://export.arxiv.org/abs/1706.03762",
        "hep-th/9901001v2",
        "17.0",
        "x",
    ],
)
def test_a_users_arxiv_edit_is_stored_like_a_discovered_one(raw: str) -> None:
    try:
        edited = PaperUpdate(arxiv_id=raw).arxiv_id
    except ValidationError:
        edited = None
    assert edited == identifiers.normalize_arxiv_id(raw)
