"""Router registration: the single place where route modules are mounted.

Every endpoint lives under /api/v1. When a breaking API change is needed
later, an /api/v2 router can be added next to this one, so existing clients keep working.

Adding a module's routes:
    1. create app/api/routes/<module>.py with `router = APIRouter(prefix="/<module>", tags=[...])`
    2. include it below
"""

from fastapi import APIRouter

from app.api.routes import (
    activity,
    discovery,
    execution,
    experiments,
    gap_analysis,
    health,
    paper_analysis,
    paper_comparison,
    papers,
    research_graph,
    research_workflows,
    search,
    workspaces,
)

API_V1_PREFIX = "/api/v1"

api_router = APIRouter(prefix=API_V1_PREFIX)
api_router.include_router(health.router)
api_router.include_router(activity.router)
api_router.include_router(workspaces.router)
api_router.include_router(papers.router)
api_router.include_router(paper_analysis.router)
api_router.include_router(paper_analysis.list_router)
api_router.include_router(paper_comparison.router)
api_router.include_router(gap_analysis.router)
api_router.include_router(search.router)
api_router.include_router(discovery.router)
api_router.include_router(research_graph.router)
api_router.include_router(research_graph.paper_router)
api_router.include_router(experiments.router)
api_router.include_router(execution.router)
api_router.include_router(research_workflows.router)
