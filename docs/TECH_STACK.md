# Axiom — Technology Stack

> **Status (Session 1.2):** frontend and backend are initialized. Tailwind CSS, shadcn/ui, PostgreSQL, pgvector, SQLAlchemy, Alembic and Docker Compose are **chosen but not installed yet**. Tool versions were verified on the development machine on 2026-12-16.

## Development environment

| Tool | Verified version | Role |
|---|---|---|
| Windows 11 Pro | 10.0.26200 | OS |
| VS Code | — | Editor |
| Git | 2.54.0 | Version control (remote: GitHub) |
| Node.js | 24.17.0 | JavaScript runtime for frontend tooling |
| npm | 11.13.0 | Ships with Node; **not** used for the project |
| pnpm | 12.29.0 | Frontend package manager |
| Python | 3.14.5 (python.org, used by the project) · 3.13.9 (Anaconda, on PATH, not used) | See note below |
| uv | 0.13.16 | Python package and project manager |
| Docker | 29.10.2, Compose v5.8.1 | Local infrastructure (engine must be running) |

**Python note:** the backend is pinned to **Python 3.14** in `backend/.python-version`, and uv runs it from a project virtual environment (`backend/.venv`). Session 1.1 had proposed 3.13, but on this machine the only 3.13 is Anaconda's base interpreter, and building on it invites package conflicts. The python.org 3.14.5 build is clean, has been out for over a year, and is well supported. The system `python` on PATH (Anaconda) is never used for the project.

## Frontend: installed

Managed with **pnpm**; exact versions are locked in `frontend/pnpm-lock.yaml`. Scaffolded from `create-vite` 9.4.1 (`react-ts` template).

| Package | Version | Kind | Purpose / why |
|---|---|---|---|
| `react`, `react-dom` | 19.3 | runtime | UI library and its browser renderer: a component model and large ecosystem, suited to complex interactive UIs (reader, graph, lab) |
| `vite` | 8.4 | dev | Dev server with hot reload, plus the production bundler (uses Rolldown internally) |
| `@vitejs/plugin-react` | 6.3 | dev | Teaches Vite to compile JSX and enables React Fast Refresh |
| `typescript` | 7.0 | dev | Type checking (`tsc -b`). TS 7 is the native, much faster compiler. `strict` is enabled explicitly |
| `@types/react`, `@types/react-dom`, `@types/node` | — | dev | Type definitions for type checking |
| `oxlint` | 1.98 | dev | Linter (the template's default; a fast Rust-based alternative to ESLint). Rules: React hooks, TypeScript |

No other dependencies. Calls to the API use the browser's built-in `fetch` (no axios or React Query yet).

## Frontend: planned

| Technology | Purpose | Why |
|---|---|---|
| **Tailwind CSS** | Utility-first styling | Styling stays next to the markup; design tokens keep the ten modules consistent |
| **shadcn/ui** | Component source code (built on Radix primitives) | Components are **copied into our repo** rather than installed as a black-box dependency, so we fully own and restyle them for Axiom's distinctive design |

## Backend: installed

Managed with **uv**; exact versions are locked in `backend/uv.lock`.

| Package | Version | Kind | Purpose / why |
|---|---|---|---|
| `fastapi` | 0.168 | runtime | Web framework: routing, type-hint-driven validation, automatic OpenAPI docs, dependency injection, async |
| `uvicorn` | 0.58 | runtime | ASGI server: the process that listens on a port and hands HTTP requests to FastAPI |
| `pydantic-settings` | 2.16 | runtime | Typed, validated settings from environment variables and `.env` |
| `pytest` | 9.2 | dev | Test runner |
| `httpx2` | 2.18 | dev | HTTP client required by FastAPI/Starlette's `TestClient` (Starlette deprecated `httpx` in favour of `httpx2`) |

Notable transitive dependencies (pulled in automatically): `pydantic` (validation), `starlette` (the toolkit FastAPI is built on), `python-dotenv` (reads `.env`), `opentelemetry-api` (a small tracing interface that recent FastAPI depends on; unused by us so far).

## Backend: planned

| Technology | Purpose | Why |
|---|---|---|
| **SQLAlchemy** | ORM / SQL toolkit | Mature, explicit, supports async and pgvector types |
| **Alembic** | Schema migrations | Versioned, reviewable database changes; the standard companion to SQLAlchemy |

## Data: planned

| Technology | Purpose | Why |
|---|---|---|
| **PostgreSQL** | Primary database | Reliable relational store with JSON support and full-text search |
| **pgvector** | Vector similarity search | Embeddings live next to the relational data, so there's one database to run, back up, and query |

## Infrastructure

| Technology | Purpose | Why |
|---|---|---|
| **Docker Compose** (planned) | Local services | Runs Postgres + pgvector reproducibly, with no system-wide database install |
| **Git + GitHub** | Version control and hosting | Remote: `origin` → `github.com/vyom10445/axiom` |

## Deliberately not used (for now)

| Not using | Reason |
|---|---|
| A separate Node.js backend | FastAPI covers the backend; a second backend adds complexity without a concrete need |
| A dedicated vector database | pgvector is enough at our scale |
| Redis / Celery / message queues | No background-job requirement yet; decided when Library ingestion is built |
| A state-management library (Redux, etc.) | Decided once real frontend data needs exist |
| axios / React Query | Built-in `fetch` is enough for one request; data-fetching tooling is decided when real data screens are built |
| A frontend test runner (Vitest) | No frontend logic worth unit-testing yet; added when there is |
| `fastapi[standard]` extras | Pulls in many packages we don't need; we install `fastapi` + `uvicorn` directly |

New dependencies are added only with a stated reason, recorded here.
