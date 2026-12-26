"""ORM models: Python classes mapped to database tables (inherit from app.db.base.Base).

Every model module is imported here so that `import app.models` registers all
tables on `Base.metadata`. Alembic's env.py does exactly that before autogenerate,
and SQLAlchemy needs all classes loaded to resolve string relationship targets
like relationship("Paper").

    users ─1:N─▶ workspaces ─┐
      │                      ├─ workspace_papers (M:N link)
      └──1:N─▶ papers ───────┘
                 └─1:1─▶ paper_files (the stored PDF) ─1:N─▶ paper_pages (extracted text)
                                                       └─1:N─▶ paper_chunks (passages; FKs to their pages)
                 └─1:1─▶ paper_analyses (the structured analysis, with its passage snapshot)
                 └─M:N─▶ paper_comparisons (via paper_comparison_papers: 2–5 papers compared)
                 └─M:N─▶ gap_analyses (via gap_analysis_papers: research gaps across 2–10 papers)
                 └─1:1─▶ paper_openalex_records (OpenAlex's topics, keywords and references; Research Graph)
    users ─1:N─▶ experiments ─1:N─▶ experiment_runs ─1:N─▶ experiment_metrics (Experiment Lab records;
                   └─ optional links to a workspace and a paper, SET NULL)
    users ─1:N─▶ user_sessions (signed-in browsers; only the hash of each token; Session 5.6)
    users ─1:N─▶ ai_usage (AI requests per day; Session 5.9)
    execution_workers (running worker processes and their heartbeats; Session 4.8)
    research_workflows (a workspace's papers → analyses, comparison, gaps, synthesis; step states; Session 4.9)
"""

from app.models.ai_usage import AiUsage
from app.models.experiment import ExecutionWorker, Experiment, ExperimentMetric, ExperimentRun
from app.models.gap_analysis import GapAnalysis, gap_analysis_papers
from app.models.paper import Paper
from app.models.paper_analysis import PaperAnalysis
from app.models.paper_chunk import PaperChunk
from app.models.paper_comparison import PaperComparison, paper_comparison_papers
from app.models.paper_file import PaperFile
from app.models.paper_openalex_record import PaperOpenAlexRecord
from app.models.paper_page import PaperPage
from app.models.research_workflow import ResearchWorkflow
from app.models.stored_file_part import StoredFilePart
from app.models.user import User
from app.models.user_session import UserSession
from app.models.workspace import Workspace, workspace_papers

__all__ = [
    "AiUsage",
    "ExecutionWorker",
    "Experiment",
    "ExperimentMetric",
    "ExperimentRun",
    "GapAnalysis",
    "Paper",
    "PaperAnalysis",
    "PaperChunk",
    "PaperComparison",
    "PaperFile",
    "PaperOpenAlexRecord",
    "PaperPage",
    "ResearchWorkflow",
    "StoredFilePart",
    "User",
    "UserSession",
    "Workspace",
    "gap_analysis_papers",
    "paper_comparison_papers",
    "workspace_papers",
]
