"""Research Graph (docs/ARCHITECTURE.md §4.18, §6.18).

    GET  /api/v1/graph?workspace_id=    the graph, derived from stored records (no network, no model)
    POST /api/v1/papers/{id}/openalex   look the paper up in OpenAlex (one free request), store it

Linking is per paper, so the interface can show progress and a failure stops at one paper.
"""

import uuid

from fastapi import APIRouter, status

from app.api.deps import CurrentUser, DbSession, DiscoveryDep
from app.schemas.common import ErrorResponse
from app.schemas.research_graph import (
    GraphEdge,
    GraphNode,
    GraphResponse,
    GraphWorkspace,
    OpenAlexLinkResponse,
)
from app.services import paper_openalex, research_graph

router = APIRouter(prefix="/graph", tags=["graph"])
paper_router = APIRouter(prefix="/papers", tags=["graph"])


def _error(description: str) -> dict:
    return {"model": ErrorResponse, "description": description}


@router.get("", response_model=GraphResponse, responses={status.HTTP_404_NOT_FOUND: _error("No such workspace for this user")})
def get_graph(db: DbSession, user: CurrentUser, workspace_id: uuid.UUID | None = None) -> GraphResponse:
    graph = research_graph.get_graph(db, user.id, workspace_id)
    return GraphResponse(
        nodes=[GraphNode.model_validate(node, from_attributes=True) for node in graph.nodes],
        edges=[GraphEdge.model_validate(edge, from_attributes=True) for edge in graph.edges],
        papers_in_scope=graph.papers_in_scope,
        truncated=graph.truncated,
        max_papers=research_graph.GRAPH_MAX_PAPERS,
        workspace=GraphWorkspace(id=graph.workspace[0], name=graph.workspace[1]) if graph.workspace else None,
    )


@paper_router.post(
    "/{paper_id}/openalex",
    response_model=OpenAlexLinkResponse,
    responses={
        status.HTTP_404_NOT_FOUND: _error("No such paper for this user"),
        status.HTTP_409_CONFLICT: _error("The paper has no DOI, arXiv id or OpenAlex id"),
        status.HTTP_429_TOO_MANY_REQUESTS: _error("OpenAlex's rate limit (see Retry-After)"),
        status.HTTP_503_SERVICE_UNAVAILABLE: _error("OpenAlex is unavailable"),
    },
)
def link_openalex(paper_id: uuid.UUID, db: DbSession, user: CurrentUser, discovery: DiscoveryDep) -> OpenAlexLinkResponse:
    record = paper_openalex.link_paper(db, user.id, paper_id, discovery.source("openalex"))
    return OpenAlexLinkResponse(
        paper_id=record.paper_id,
        status=record.status,
        work_id=record.work_id,
        matched_by=record.matched_by,
        title=record.title,
        topics=len(record.topics),
        keywords=len(record.keywords),
        references=len(record.referenced_works),
        fetched_at=record.fetched_at,
    )
