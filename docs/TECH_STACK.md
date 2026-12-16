# Axiom — Technology Stack

> **Status (Session 1.1):** stack chosen; **nothing installed in the project yet**. Tool versions below are the ones verified on the development machine on 2026-12-16.

## Development environment

| Tool | Verified version | Role |
|---|---|---|
| Windows 11 Pro | 10.0.26200 | OS |
| VS Code | — | Editor |
| Git | 2.54.0 | Version control (remote: GitHub) |
| Node.js | 24.17.0 | JavaScript runtime for frontend tooling |
| npm | 11.13.0 | Ships with Node; **not** used for the project |
| pnpm | 12.29.0 | Frontend package manager |
| Python | 3.13.9 (Anaconda, on PATH) / 3.14.5 (`py` launcher) | See note below |
| uv | 0.13.16 | Python package and project manager |
| Docker | 29.10.2, Compose v5.8.1 | Local infrastructure (engine must be running) |

**Python note:** two interpreters are installed. The backend won't rely on whichever `python` happens to be first on PATH. Instead, **uv will pin and manage the project's Python version** (via a `.python-version` file created when the backend is initialized). The proposed version is **3.13**: it's mature and well supported by the scientific and AI libraries Axiom will need.

## Frontend

| Technology | Purpose | Why |
|---|---|---|
| **React** | UI library | Component model, very large ecosystem, suited to complex interactive UIs (reader, graph, lab) |
| **TypeScript** | Typed JavaScript | Catches errors at compile time; safer refactors across ten modules |
| **Vite** | Dev server and bundler | Fast startup and hot reload; simple configuration |
| **Tailwind CSS** | Utility-first styling | Styling stays next to the markup; design tokens keep the ten modules consistent |
| **shadcn/ui** | Component source code (built on Radix primitives) | Components are **copied into our repo** rather than installed as a black-box dependency, so we fully own and restyle them for Axiom's distinctive design |
| **pnpm** | Package manager | Fast, disk-efficient, strict about dependencies (it won't let code import undeclared packages) |

## Backend

| Technology | Purpose | Why |
|---|---|---|
| **Python** | Language | The main ecosystem for AI, ML, and scientific computing, which Axiom relies on |
| **FastAPI** | Web framework | Type-hint-driven request validation, automatic OpenAPI docs, native async |
| **Pydantic** (comes with FastAPI) | Data validation | Validates all API input and output |
| **SQLAlchemy** | ORM / SQL toolkit | Mature, explicit, supports async and pgvector types |
| **Alembic** | Schema migrations | Versioned, reviewable database changes; the standard companion to SQLAlchemy |
| **uv** | Package and project manager | Very fast; handles virtualenvs, lockfile (`uv.lock`), and Python versions in one tool |

## Data

| Technology | Purpose | Why |
|---|---|---|
| **PostgreSQL** | Primary database | Reliable relational store with JSON support and full-text search |
| **pgvector** | Vector similarity search | Embeddings live next to the relational data, so there's one database to run, back up, and query |

## Infrastructure

| Technology | Purpose | Why |
|---|---|---|
| **Docker Compose** | Local services | Runs Postgres + pgvector reproducibly, with no system-wide database install |
| **Git + GitHub** | Version control and hosting | Remote: `origin` → `github.com/vyom10445/axiom` |

## Deliberately not used (for now)

| Not using | Reason |
|---|---|
| A separate Node.js backend | FastAPI covers the backend; a second backend adds complexity without a concrete need |
| A dedicated vector database | pgvector is enough at our scale |
| Redis / Celery / message queues | No background-job requirement yet; decided when Library ingestion is built |
| A state-management library (Redux, etc.) | Decided once real frontend data needs exist |

New dependencies are added only with a stated reason, recorded here.
