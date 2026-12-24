"""The Research Graph: papers and what connects them (Session 4.6, docs/ARCHITECTURE.md §6.18).

    get_graph(db, owner_id, workspace_id=None)  → Graph
    build_graph(papers)                         → Graph   (pure: what the tests exercise)

The graph isn't stored. It's derived on each request from records Axiom already keeps,
so it can't drift from them, and every edge carries the evidence it was drawn from:

    node          edge from a paper         drawn from
    author        wrote (author → paper)    papers.authors (matched by name, see author_key)
    method        uses / compares           analysis labels: contributions, methodology,
                                            models and techniques (stated or inferred items)
    dataset       dataset                   analysis labels: datasets
    metric        metric                    analysis labels: evaluation metrics
    topic         topic                     OpenAlex topics (its classifier, with scores)
    concept       concept                   OpenAlex keywords (its classifier, with scores)
    paper         cites (citing → cited)    OpenAlex referenced works (exact ids), or the
                                            citing PDF's reference list naming the cited
                                            paper's arXiv id, DOI or full title

What it never does: invent an edge without a record behind it, link two papers directly
because they look alike (papers sharing a topic meet at the topic's node, so n papers
on one topic are n edges, not n²), or cite a work by a fuzzy title. Unsupported
analysis items are left out, like everywhere else.
"""

import re
import unicodedata
import uuid
from collections.abc import Sequence
from dataclasses import dataclass, field
from typing import Any, Literal

from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.models import Paper, PaperOpenAlexRecord, workspace_papers
from app.services.citations import page_label
from app.services.paper_openalex import lookup_keys
from app.services.workspaces import get_workspace

NodeKind = Literal["paper", "author", "method", "dataset", "metric", "topic", "concept"]
EdgeKind = Literal["wrote", "uses", "compares", "dataset", "metric", "topic", "concept", "cites"]

# A graph of more papers than this is cut to the most recently added (the response says so).
GRAPH_MAX_PAPERS = 500
# OpenAlex gives up to three topics, the first being the work's primary topic. The others
# are kept only at this score or above: lower ones are often noise ("Speech Recognition
# and Synthesis" at 0.005 for "Attention Is All You Need").
TOPIC_MIN_SCORE = 0.5
# A title shorter than this is too generic to find in a reference list by itself
# ("Layer normalization" could be part of another title): only its ids are searched.
TITLE_MIN_WORDS = 4

# Which analysis aspects name which kind of thing (their labels; services/paper_analysis.ASPECTS).
ENTITY_ASPECTS: dict[str, Literal["method", "dataset", "metric"]] = {
    "contributions": "method",
    "methodology": "method",
    "models_and_techniques": "method",
    "datasets": "dataset",
    "evaluation_metrics": "metric",
}
# An item that only names something as a point of comparison ("ByteNet is a model
# compared against the Transformer") makes a "compares" edge, not "uses".
BASELINE = re.compile(r"\b(compared (against|with|to)|baselines?|outperform\w*|in comparison)\b", re.IGNORECASE)
# Chunks of a reference list, by the section heading chunking detected (PostgreSQL regex: \y is a word boundary).
REFERENCE_SECTION = r"^\s*(\d+\.?\s*)?(references|bibliography|works cited|literature cited)\y"
# What may stand right before and after a title in a reference entry.
TITLE_BEFORE = set('.,:;"“”‘’\'([')
TITLE_AFTER = set('.,;"“”‘’\'?!)]')


@dataclass(frozen=True)
class ReferenceChunk:
    text: str
    start_page: int
    end_page: int


@dataclass(frozen=True)
class PaperSource:
    """One paper and the records the graph reads about it (loaded by get_graph)."""

    id: uuid.UUID
    title: str
    authors: Sequence[str] = ()
    publication_year: int | None = None
    venue: str | None = None
    doi: str | None = None
    arxiv_id: str | None = None
    openalex_id: str | None = None
    metadata_sources: dict[str, str] = field(default_factory=dict)
    has_text: bool = False
    analysis: Sequence[dict[str, Any]] | None = None  # the stored analysis's sections
    passage_pages: dict[int, str] = field(default_factory=dict)  # analysis passage number → "p. 4"
    openalex: dict[str, Any] | None = None  # the paper_openalex_records row, as a dict
    references: Sequence[ReferenceChunk] = ()  # chunks of its PDF's reference list


@dataclass
class Node:
    id: str
    kind: NodeKind
    label: str
    paper_id: uuid.UUID | None = None
    names: list[str] = field(default_factory=list)  # every spelling it was found under
    paper: dict[str, Any] | None = None  # details of a paper node
    topic: dict[str, Any] | None = None  # subfield and field of a topic node
    papers: int = 0  # how many papers it's linked to


@dataclass
class Edge:
    id: str
    kind: EdgeKind
    source: str
    target: str
    evidence: list[dict[str, Any]] = field(default_factory=list)


@dataclass
class Graph:
    nodes: list[Node]
    edges: list[Edge]
    papers_in_scope: int
    truncated: bool
    workspace: tuple[uuid.UUID, str] | None = None


# --- building -----------------------------------------------------------------------------


def build_graph(papers: Sequence[PaperSource]) -> Graph:
    """The graph of these papers. Pure: no database, no network."""
    nodes: dict[str, Node] = {}
    edges: dict[str, Edge] = {}

    def node(node_id: str, kind: NodeKind, label: str) -> Node:
        if node_id not in nodes:
            nodes[node_id] = Node(id=node_id, kind=kind, label=label)
        found = nodes[node_id]
        if label not in found.names:
            found.names.append(label)
        return found

    def edge(kind: EdgeKind, source: str, target: str, evidence: dict[str, Any]) -> None:
        edge_id = f"{kind}:{source}>{target}"
        found = edges.setdefault(edge_id, Edge(id=edge_id, kind=kind, source=source, target=target))
        if evidence not in found.evidence:
            found.evidence.append(evidence)

    for paper in papers:
        paper_node = node(paper_node_id(paper.id), "paper", paper.title)
        paper_node.paper_id = paper.id
        paper_node.paper = _paper_detail(paper)

    for paper in papers:
        target = paper_node_id(paper.id)
        for position, name in enumerate(paper.authors):
            key = author_key(name)
            if not key:
                continue
            node(f"author:{key}", "author", " ".join(name.split()))
            edge("wrote", f"author:{key}", target, {
                "source": "metadata", "name": name, "position": position + 1,
                "origin": paper.metadata_sources.get("authors"),
            })
        for kind, key, label, evidence in _entities(paper):
            node(f"{kind}:{key}", kind, label)
            for item in evidence:
                edge(_entity_edge_kind(kind, evidence), target, f"{kind}:{key}", item)
        record = paper.openalex
        if record and record.get("status") == "found":
            for index, topic in enumerate(record.get("topics") or []):
                if index > 0 and topic["score"] < TOPIC_MIN_SCORE:
                    continue
                topic_node = node(f"topic:{topic['id']}", "topic", topic["name"])
                topic_node.topic = {"subfield": topic.get("subfield"), "field": topic.get("field")}
                edge("topic", target, topic_node.id, {"source": "openalex", "score": topic["score"], "primary": index == 0})
            for keyword in record.get("keywords") or []:
                node(f"concept:{keyword['id']}", "concept", keyword["name"])
                edge("concept", target, f"concept:{keyword['id']}", {"source": "openalex", "score": keyword["score"]})

    for citing, cited, evidence in _citations(papers):
        edge("cites", paper_node_id(citing), paper_node_id(cited), evidence)

    # How many papers each node is linked to: a node linked to one paper says nothing about
    # connections, and the interface hides those by default.
    linked: dict[str, set[str]] = {node_id: set() for node_id in nodes}
    for found in edges.values():
        for end, other in ((found.source, found.target), (found.target, found.source)):
            if nodes[other].kind == "paper":
                linked[end].add(other)
    for node_id, found in nodes.items():
        found.papers = len(linked[node_id])

    order = {kind: index for index, kind in enumerate(("paper", "topic", "concept", "method", "dataset", "metric", "author"))}
    return Graph(
        nodes=sorted(nodes.values(), key=lambda n: (order[n.kind], -n.papers, n.label.casefold())),
        edges=sorted(edges.values(), key=lambda e: e.id),
        papers_in_scope=len(papers),
        truncated=False,
    )


def paper_node_id(paper_id: uuid.UUID) -> str:
    return f"paper:{paper_id}"


def author_key(name: str) -> str:
    """Authors are matched by name: accents, case, dots and spacing don't count.

    "Łukasz Kaiser" and "Lukasz Kaiser" are one node; "A. Vaswani" and "Ashish Vaswani"
    are two (initials can't be expanded safely), and two people with one name are one.
    """
    folded = "".join(c for c in unicodedata.normalize("NFKD", name.replace("ł", "l").replace("Ł", "L")) if not unicodedata.combining(c))
    return " ".join(re.sub(r"[^\w\s-]", " ", folded.casefold()).split())


def entity_key(label: str) -> str:
    """Analysis labels are matched exactly, up to case, dashes, spacing and edge punctuation."""
    key = unicodedata.normalize("NFKC", label).casefold()
    key = re.sub(r"[‐‑‒–—―−]", "-", key)
    return " ".join(key.split()).strip(" .,;:\"'")


def _paper_detail(paper: PaperSource) -> dict[str, Any]:
    record = paper.openalex
    if record is None:
        has_key = bool(lookup_keys(paper.openalex_id, paper.doi, paper.arxiv_id))
        openalex: dict[str, Any] = {"status": "not_linked" if has_key else "no_identifier"}
    else:
        openalex = {
            "status": record["status"],
            "work_id": record.get("work_id"),
            "matched_by": record.get("matched_by"),
            "title": record.get("title"),
            "references": len(record.get("referenced_works") or []),
            "fetched_at": record.get("fetched_at"),
        }
    return {
        "year": paper.publication_year,
        "venue": paper.venue,
        "authors": list(paper.authors),
        "analyzed": paper.analysis is not None,
        "has_text": paper.has_text,
        "reference_list": bool(paper.references),
        "openalex": openalex,
    }


def _entities(paper: PaperSource):
    """(kind, key, label, [evidence]) for each named thing the paper's analysis lists."""
    if not paper.analysis:
        return []
    sections = {section["key"]: section for section in paper.analysis}
    dataset_keys = {
        entity_key(item["label"])
        for item in (sections.get("datasets") or {}).get("items", [])
        if item.get("label") and item.get("status") != "unsupported"
    }
    found: dict[tuple[str, str], tuple[str, list[dict[str, Any]]]] = {}
    for aspect, kind in ENTITY_ASPECTS.items():
        section = sections.get(aspect)
        if not section:
            continue
        for item in section.get("items", []):
            label = (item.get("label") or "").strip()
            if not label or item.get("status") not in ("stated", "inferred"):
                continue
            key = entity_key(label)
            if not key:
                continue
            # A contribution can be a dataset the paper introduces: one node, not two.
            item_kind = "dataset" if kind == "method" and key in dataset_keys else kind
            pages = list(dict.fromkeys(paper.passage_pages[n] for n in item.get("sources", []) if n in paper.passage_pages))
            evidence = {
                "source": "analysis", "aspect": aspect, "aspect_title": section.get("title"),
                "label": label, "text": item.get("text", ""), "status": item["status"], "pages": pages,
                "baseline": bool(BASELINE.search(item.get("text", ""))),
            }
            found.setdefault((item_kind, key), (label, []))[1].append(evidence)
    return [(kind, key, label, evidence) for (kind, key), (label, evidence) in found.items()]


def _entity_edge_kind(kind: str, evidence: list[dict[str, Any]]) -> EdgeKind:
    if kind == "method":
        return "compares" if all(item["baseline"] for item in evidence) else "uses"
    return "dataset" if kind == "dataset" else "metric"


# --- citations ----------------------------------------------------------------------------


def _citations(papers: Sequence[PaperSource]):
    """(citing id, cited id, evidence) between papers of the corpus, from OpenAlex and the PDFs."""
    by_work: dict[str, PaperSource] = {}
    for paper in papers:
        if paper.openalex and paper.openalex.get("status") == "found":
            by_work.setdefault(paper.openalex["work_id"], paper)
    for citing in papers:
        if citing.openalex and citing.openalex.get("status") == "found":
            for work_id in citing.openalex.get("referenced_works") or []:
                cited = by_work.get(work_id)
                if cited is not None and cited.id != citing.id:
                    yield citing.id, cited.id, {"source": "openalex", "work_id": work_id}
        if not citing.references:
            continue
        for cited in papers:
            if cited.id == citing.id or _same_work(citing, cited):
                continue
            if (evidence := find_reference(citing.references, cited)) is not None:
                yield citing.id, cited.id, evidence


def _same_work(a: PaperSource, b: PaperSource) -> bool:
    """Two Library rows for one work (e.g. a preprint and its journal copy) don't cite each other."""
    def work(p: PaperSource) -> str | None:
        return p.openalex.get("work_id") if p.openalex else None
    return bool(work(a) and work(a) == work(b)) or bool(a.arxiv_id and a.arxiv_id == b.arxiv_id) or bool(a.doi and a.doi == b.doi)


def find_reference(chunks: Sequence[ReferenceChunk], cited: PaperSource) -> dict[str, Any] | None:
    """Evidence that a reference list names `cited`: its arXiv id, its DOI or its whole title.

    Ids first (exact); a title only when it's long enough to be specific, and only as a
    whole title, bounded by punctuation: "Attention is all you need" doesn't match
    "Attention is all you need in speech separation".
    """
    patterns: list[tuple[str, re.Pattern[str]]] = []
    if cited.arxiv_id:
        patterns.append(("arxiv_id", re.compile(rf"(?<![\w.]){re.escape(cited.arxiv_id)}(?:v\d+)?(?![\w])", re.IGNORECASE)))
    if cited.doi:
        patterns.append(("doi", re.compile(rf"(?<![\w.]){re.escape(cited.doi)}(?![\w/])", re.IGNORECASE)))
    for matched, pattern in patterns:
        for chunk in chunks:
            if (match := pattern.search(chunk.text)) is not None:
                return _reference_evidence(matched, chunk, match.start(), match.end())

    title, _ = fold(cited.title)
    if len(title.split()) < TITLE_MIN_WORDS:
        return None
    for chunk in chunks:
        folded, where = fold(chunk.text)
        start = 0
        while (index := folded.find(title, start)) != -1:
            start = index + 1
            end = index + len(title)
            if (index > 0 and folded[index - 1] != " ") or (end < len(folded) and folded[end] != " "):
                continue  # inside a longer word
            first, last = where[index], where[end - 1] + 1
            if _bounded(chunk.text, first, last):
                return _reference_evidence("title", chunk, first, last)
    return None


def fold(text: str) -> tuple[str, list[int]]:
    """Lowercase letters and digits, any run of anything else as one space, with each
    character's index in `text` (to quote the original).

    A hyphen inside a word is dropped, so "self-attention" and the same word broken at
    a line end in a PDF ("self- attention", "trans- late") all fold the same way.
    """
    out: list[str] = []
    where: list[int] = []
    i = 0
    while i < len(text):
        char = text[i]
        if char in "-‐‑" and i > 0 and text[i - 1].isalnum():
            after = text[i + 1 : i + 2]
            if after.isalnum():
                i += 1
                continue
            if after == " " and text[i + 2 : i + 3].islower():
                i += 2
                continue
        if char.isalnum():
            for c in unicodedata.normalize("NFKD", char).casefold():
                if not unicodedata.combining(c):
                    out.append(c)
                    where.append(i)
        elif out and out[-1] != " ":
            out.append(" ")
            where.append(i)
        i += 1
    while out and out[-1] == " ":
        out.pop()
        where.pop()
    return "".join(out), where


def _bounded(text: str, start: int, end: int) -> bool:
    before = text[:start].rstrip()
    after = text[end:].lstrip()
    return (not before or before[-1] in TITLE_BEFORE) and (not after or after[0] in TITLE_AFTER)


def _reference_evidence(matched: str, chunk: ReferenceChunk, start: int, end: int) -> dict[str, Any]:
    left = chunk.text.rfind(" ", 0, max(0, start - 90)) + 1
    right = chunk.text.find(" ", min(len(chunk.text), end + 90))
    right = len(chunk.text) if right == -1 else right
    excerpt = ("…" if left > 0 else "") + chunk.text[left:right].strip() + ("…" if right < len(chunk.text) else "")
    return {
        "source": "pdf", "matched": matched, "excerpt": excerpt,
        "match": chunk.text[start:end], "pages": [page_label(chunk.start_page, chunk.end_page)],
    }


# --- loading ------------------------------------------------------------------------------


def get_graph(db: Session, owner_id: uuid.UUID, workspace_id: uuid.UUID | None = None) -> Graph:
    """The graph of the user's Library, or of one workspace's papers."""
    query = select(Paper).where(Paper.owner_id == owner_id)
    workspace = None
    if workspace_id is not None:
        workspace = get_workspace(db, owner_id, workspace_id)  # NotFoundError for someone else's
        query = query.join(workspace_papers, workspace_papers.c.paper_id == Paper.id).where(
            workspace_papers.c.workspace_id == workspace_id
        )
    rows = list(db.scalars(query.order_by(Paper.created_at.desc(), Paper.id).limit(GRAPH_MAX_PAPERS + 1)))
    truncated = len(rows) > GRAPH_MAX_PAPERS
    rows = rows[:GRAPH_MAX_PAPERS]
    ids = [paper.id for paper in rows]

    analyses: dict[uuid.UUID, tuple[list[dict[str, Any]], dict[int, str]]] = {}
    files: dict[uuid.UUID, bool] = {}
    references: dict[uuid.UUID, list[ReferenceChunk]] = {}
    if ids:
        # Only the sections and the passages' pages: the passage texts are most of the row.
        for paper_id, sections, pages in db.execute(
            text(
                "SELECT paper_id, result->'sections', "
                "(SELECT coalesce(jsonb_object_agg(p->>'number', jsonb_build_array(p->'start_page', p->'end_page')), '{}') "
                "   FROM jsonb_array_elements(passages) AS p) "
                "FROM paper_analyses WHERE owner_id = :owner AND paper_id = ANY(:ids)"
            ),
            {"owner": owner_id, "ids": ids},
        ):
            analyses[paper_id] = (sections, {int(n): page_label(start, end) for n, (start, end) in pages.items()})
        for paper_id, status in db.execute(
            text("SELECT paper_id, processing_status FROM paper_files WHERE owner_id = :owner AND paper_id = ANY(:ids)"),
            {"owner": owner_id, "ids": ids},
        ):
            files[paper_id] = status == "completed"
        for paper_id, chunk_text, start_page, end_page in db.execute(
            text(
                "SELECT f.paper_id, c.text, c.start_page, c.end_page FROM paper_chunks c "
                "JOIN paper_files f ON f.id = c.paper_file_id "
                "WHERE f.owner_id = :owner AND f.paper_id = ANY(:ids) AND c.section ~* :pattern "
                "ORDER BY f.paper_id, c.chunk_index"
            ),
            {"owner": owner_id, "ids": ids, "pattern": REFERENCE_SECTION},
        ):
            references.setdefault(paper_id, []).append(ReferenceChunk(chunk_text, start_page, end_page))
    records = {
        record.paper_id: record
        for record in db.scalars(
            select(PaperOpenAlexRecord).where(PaperOpenAlexRecord.owner_id == owner_id, PaperOpenAlexRecord.paper_id.in_(ids))
        )
    } if ids else {}

    sources = []
    for paper in rows:
        analysis = analyses.get(paper.id)
        record = records.get(paper.id)
        sources.append(PaperSource(
            id=paper.id, title=paper.title, authors=paper.authors, publication_year=paper.publication_year,
            venue=paper.venue, doi=paper.doi, arxiv_id=paper.arxiv_id, openalex_id=paper.openalex_id,
            metadata_sources=paper.metadata_sources or {}, has_text=files.get(paper.id, False),
            analysis=analysis[0] if analysis else None, passage_pages=analysis[1] if analysis else {},
            openalex=_record_dict(record) if record else None, references=references.get(paper.id, ()),
        ))
    graph = build_graph(sources)
    graph.truncated = truncated
    graph.workspace = (workspace.id, workspace.name) if workspace else None
    return graph


def _record_dict(record: PaperOpenAlexRecord) -> dict[str, Any]:
    return {
        "status": record.status, "work_id": record.work_id, "matched_by": record.matched_by, "title": record.title,
        "topics": record.topics, "keywords": record.keywords, "referenced_works": record.referenced_works,
        "fetched_at": record.fetched_at,
    }
