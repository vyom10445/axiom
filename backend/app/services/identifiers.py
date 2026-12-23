"""External identifiers of papers, normalized one way everywhere.

    normalize_doi("https://doi.org/10.1038/NATURE14539")  -> "10.1038/nature14539"
    normalize_arxiv_id("arXiv:1706.03762v7")              -> "1706.03762"
    arxiv_id_from_doi("10.48550/arxiv.1706.03762")        -> "1706.03762"

The Library's duplicate checks are unique constraints on (owner_id, doi) and
(owner_id, arxiv_id) (models/paper.py). They only work if every writer stores the
same form: a user's edit (schemas/papers.PaperUpdate, which keeps its own copy of
these rules because schemas import nothing from app; tests/services/test_identifiers.py
checks that both agree), PDF extraction, and discovery imports.

  * A DOI is case-insensitive: stored lowercase, without "https://doi.org/" or "doi:".
  * An arXiv id is stored without "arXiv:", a URL prefix or a version ("v7"): one id
    for all versions of the paper.
  * arXiv registers a DataCite DOI for every paper, 10.48550/arXiv.<id>, which is how
    OpenAlex often reports arXiv papers: it gives the arXiv id too.
"""

import re

DOI_PATTERN = re.compile(r"^10\.\d{4,9}/\S+$")
DOI_PREFIXES = re.compile(r"^(https?://(dx\.)?doi\.org/|doi:\s*)", re.IGNORECASE)
# New-style (2301.01234) and old-style (hep-th/9901001) arXiv identifiers.
ARXIV_PATTERN = re.compile(r"^(\d{4}\.\d{4,5}|[a-z][a-z.\-]*/\d{7})$")
ARXIV_PREFIXES = re.compile(r"^(https?://(export\.)?arxiv\.org/(abs|pdf)/|arxiv:\s*)", re.IGNORECASE)
ARXIV_DOI = re.compile(r"^10\.48550/arxiv\.(.+)$", re.IGNORECASE)
OPENALEX_WORK = re.compile(r"^(?:https://openalex\.org/)?(W\d{1,12})$", re.IGNORECASE)


def normalize_doi(value: str) -> str | None:
    """The stored form of a DOI, or None if `value` isn't one."""
    doi = DOI_PREFIXES.sub("", value.strip()).rstrip(".").lower()
    return doi if DOI_PATTERN.match(doi) else None


def normalize_arxiv_id(value: str) -> str | None:
    """The stored form of an arXiv id (no prefix, no version), or None if `value` isn't one."""
    arxiv_id = re.sub(r"(\.pdf)?$", "", ARXIV_PREFIXES.sub("", value.strip()), flags=re.IGNORECASE)
    arxiv_id = re.sub(r"v\d+$", "", arxiv_id).lower()
    return arxiv_id if ARXIV_PATTERN.match(arxiv_id) else None


def arxiv_id_from_doi(doi: str) -> str | None:
    """arXiv's DataCite DOI (10.48550/arXiv.<id>) → the arXiv id."""
    match = ARXIV_DOI.match(doi)
    return normalize_arxiv_id(match.group(1)) if match else None


def normalize_openalex_id(value: str) -> str | None:
    """ "https://openalex.org/W2626778328" or "W2626778328" → "W2626778328"."""
    match = OPENALEX_WORK.match(value.strip())
    return match.group(1).upper() if match else None
