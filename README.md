# Axiom

**An AI-powered research and experimentation platform.** Discover literature, read it deeply, map a field, find open problems, visualize ideas, run experiments, and delegate multi-step research to AI agents, all in one connected workspace.

> **Status:** Phase 1 · Session 1.1. The repository and documentation are set up; application code has not been written yet.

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
├── frontend/   React + TypeScript + Vite + Tailwind CSS + shadcn/ui (pnpm)
├── backend/    Python + FastAPI + SQLAlchemy + Alembic (uv)
└── docs/       Product, architecture, tech stack, session log, learning notes
```

## Prerequisites

- Node.js 24+ and pnpm
- uv (manages Python for the backend)
- Docker Desktop (running), for PostgreSQL + pgvector
- Git

Setup and run instructions will be added once the frontend and backend are initialized.

## Documentation

| File | Contents |
|---|---|
| [PRODUCT_OVERVIEW.md](docs/PRODUCT_OVERVIEW.md) | The ten-module product vision and principles |
| [ARCHITECTURE.md](docs/ARCHITECTURE.md) | System structure, communication, open decisions |
| [TECH_STACK.md](docs/TECH_STACK.md) | Technologies, versions, and the reasons for each |
| [SESSION_LOG.md](docs/SESSION_LOG.md) | What each development session did |
| [LEARNING_NOTES.md](docs/LEARNING_NOTES.md) | Engineering concepts explained along the way |
| [CLAUDE.md](CLAUDE.md) | Working rules for AI-assisted development |
