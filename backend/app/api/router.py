"""Router registration: the single place where route modules are mounted.

Every endpoint lives under /api/v1. When a breaking API change is needed
later, an /api/v2 router can be added next to this one, so existing clients keep working.

Adding a module's routes:
    1. create app/api/routes/<module>.py with `router = APIRouter(prefix="/<module>", tags=[...])`
    2. include it in `protected` below

Everything in `protected` needs a signed-in user, so a new route is closed unless someone
opens it on purpose. Open: /auth and the two health checks that monitoring needs.
"""

from fastapi import APIRouter, Depends

from app.api.identity import get_current_user
from app.api.routes import (
    activity,
    ai_usage,
    auth,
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
api_router.include_router(auth.router)

protected = APIRouter(dependencies=[Depends(get_current_user)])
protected.include_router(health.llm_router)
protected.include_router(activity.router)
protected.include_router(ai_usage.router)
protected.include_router(workspaces.router)
protected.include_router(papers.router)
protected.include_router(paper_analysis.router)
protected.include_router(paper_analysis.list_router)
protected.include_router(paper_comparison.router)
protected.include_router(gap_analysis.router)
protected.include_router(search.router)
protected.include_router(discovery.router)
protected.include_router(research_graph.router)
protected.include_router(research_graph.paper_router)
protected.include_router(experiments.router)
protected.include_router(execution.router)
protected.include_router(research_workflows.router)

api_router.include_router(protected)
