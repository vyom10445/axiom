# Axiom

**An AI-powered research and experimentation platform.** Discover literature, read it deeply, map a field, find open problems, visualize ideas, run experiments, and delegate multi-step research to AI agents, all in one connected workspace.

> **Status:** Phase 1 · Session 1.2. The frontend (React + Vite) and backend (FastAPI) are initialized and communicate through a health check. Product features have not been built yet.

## Modules

1. Research Discovery
2. Research Library
3. Intelligent Reader
4. Research Intelligence
5. Research Graph
6. Research Gap Intelligence
7. Visual Lab
8. Experiment Lab
9. AI Research Agents
10. Research Workspace

See [docs/PRODUCT_OVERVIEW.md](docs/PRODUCT_OVERVIEW.md) for the full vision.

## Repository structure

```
axiom/
├── frontend/   React + TypeScript + Vite (pnpm)
├── backend/    Python + FastAPI (uv)
└── docs/       Product overview, architecture, tech stack
```

## Prerequisites

- Node.js 24+ and pnpm
- uv (it uses the Python version pinned in `backend/.python-version`)
- Git
- Docker Desktop, needed once the database is added

## Getting started

**1. Backend** (terminal 1):

```bash
cd backend
cp .env.example .env        # first time only
uv sync                     # install dependencies into backend/.venv
uv run uvicorn app.main:app --reload --port 8000
```

Check it at <http://localhost:8000/api/health>. Interactive API docs are at <http://localhost:8000/docs>.

**2. Frontend** (terminal 2):

```bash
cd frontend
cp .env.example .env        # first time only
pnpm install
pnpm dev
```

Open <http://localhost:5173>. The page should show **Backend connected**.

## Common commands

| Where | Command | Does |
|---|---|---|
| `backend/` | `uv run pytest` | Run backend tests |
| `frontend/` | `pnpm lint` | Lint with oxlint |
| `frontend/` | `pnpm build` | Type-check (`tsc -b`) and build for production into `dist/` |

## Documentation

| File | Contents |
|---|---|
| [PRODUCT_OVERVIEW.md](docs/PRODUCT_OVERVIEW.md) | The ten-module product vision and principles |
| [ARCHITECTURE.md](docs/ARCHITECTURE.md) | System structure, communication, configuration, open decisions |
| [TECH_STACK.md](docs/TECH_STACK.md) | Technologies, versions, and the reasons for each |
