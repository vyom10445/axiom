"""Link a Library paper to its OpenAlex work (Session 4.6, docs/ARCHITECTURE.md §6.18).

    link_paper(db, owner_id, paper_id, source)  → the stored PaperOpenAlexRecord

The paper's own identifiers are tried in order, one free lookup each, until one is found:

    openalex_id   set when the paper was saved from Research Discovery
    doi           its DOI
    arxiv_doi     arXiv's DataCite DOI, 10.48550/arxiv.<id> (how OpenAlex indexes preprints)

Matching is by identifier only, never by title: a title search could pick a different
work with a similar name, and every link the graph draws from the record would be wrong.
A paper with none of the three can't be linked (ConflictError). One that no identifier
finds is recorded as "not_found", so it isn't looked up again on every visit.
"""

import uuid
from datetime import UTC, datetime
from typing import Protocol

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import PaperOpenAlexRecord
from app.services import identifiers
from app.services import papers as paper_service
from app.services.errors import ConflictError
from app.services.openalex import WorkLinks


class WorkLinkSource(Protocol):
    """What linking needs from OpenAlex (services/openalex.OpenAlexClient; tests use a fake)."""

    def work_links(self, key: str) -> WorkLinks | None: ...


def lookup_keys(openalex_id: str | None, doi: str | None, arxiv_id: str | None) -> list[tuple[str, str]]:
    """(matched_by, OpenAlex lookup key) for each identifier a paper has, most specific first."""
    keys: list[tuple[str, str]] = []
    if openalex_id:
        keys.append(("openalex_id", openalex_id))
    if doi:
        keys.append(("doi", f"doi:{doi}"))
    if arxiv_id and (not doi or identifiers.arxiv_id_from_doi(doi) != arxiv_id):
        keys.append(("arxiv_doi", f"doi:10.48550/arxiv.{arxiv_id}"))
    return keys


def link_paper(
    db: Session, owner_id: uuid.UUID, paper_id: uuid.UUID, source: WorkLinkSource, *, now: datetime | None = None
) -> PaperOpenAlexRecord:
    """Look the paper up in OpenAlex and store what was found (replacing an earlier record).

    Raises NotFoundError (not the user's paper), ConflictError (no identifier to look it
    up by) or SourceError (OpenAlex failed; nothing is stored, an earlier record stays).
    """
    paper = paper_service.get_paper(db, owner_id, paper_id)
    keys = lookup_keys(paper.openalex_id, paper.doi, paper.arxiv_id)
    if not keys:
        raise ConflictError(
            "This paper has no DOI, arXiv id or OpenAlex id to look it up by. Add one in its Library record."
        )
    found: tuple[str, WorkLinks] | None = None
    for matched_by, key in keys:
        if (links := source.work_links(key)) is not None:
            found = (matched_by, links)
            break

    record = get_record(db, owner_id, paper_id) or PaperOpenAlexRecord(paper_id=paper.id, owner_id=owner_id)
    record.fetched_at = now or datetime.now(UTC)
    if found is None:
        record.status, record.work_id, record.matched_by, record.title = "not_found", None, None, None
        record.topics, record.keywords, record.referenced_works = [], [], []
    else:
        matched_by, links = found
        record.status, record.work_id, record.matched_by, record.title = "found", links.work_id, matched_by, links.title
        record.topics = list(links.topics)
        record.keywords = list(links.keywords)
        record.referenced_works = list(links.referenced_works)
    db.add(record)
    db.commit()
    return record


def get_record(db: Session, owner_id: uuid.UUID, paper_id: uuid.UUID) -> PaperOpenAlexRecord | None:
    return db.scalar(
        select(PaperOpenAlexRecord).where(PaperOpenAlexRecord.paper_id == paper_id, PaperOpenAlexRecord.owner_id == owner_id)
    )
