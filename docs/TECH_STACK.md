# Axiom — Technology Stack

> **Status (Session 1.4):** frontend, backend and database foundation are in place, with frontend routing (React Router) and a layered backend. Tailwind CSS and shadcn/ui are **chosen but not installed yet**. **Docker is no longer part of the stack** (see Infrastructure). Tool versions were verified on the development machine on 2026-12-16.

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
| Anaconda / conda | 25.11.1 | Provides the isolated `axiom-pg` environment that holds PostgreSQL + pgvector (nothing else of Anaconda is used) |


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
| `react-router` | 8.5 | runtime | Client-side routing (added in Session 1.4): URL → page, nested layouts (`<Outlet />`), `NavLink` active states, 404 and error routes. The standard React router; we use its data-router API (`createBrowserRouter`) without loaders for now |
| `oxlint` | 1.98 | dev | Linter (the template's default; a fast Rust-based alternative to ESLint). Rules: React hooks, TypeScript |

No other dependencies. API calls use the browser's built-in `fetch`, wrapped once in `src/lib/api-client.ts` (no axios or React Query yet).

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

### Added in Session 1.3 (database)

| Package | Version | Kind | Purpose / why |
|---|---|---|---|
| `sqlalchemy` | 2.1 | runtime | ORM and SQL toolkit: engine, connection pool, sessions, declarative models. Mature, explicit, and supports pgvector types. Used **synchronously** (see ARCHITECTURE §6.2) |
| `psycopg[binary]` | 3.3 | runtime | PostgreSQL driver (psycopg 3). Modern successor to psycopg2, supports sync and async; `[binary]` ships a prebuilt libpq, so no C compiler is needed on Windows |
| `alembic` | 1.20 | runtime | Schema migrations for SQLAlchemy; configured in `pyproject.toml` (`[tool.alembic]`) |

Transitive: `mako` (Alembic's migration-file templates), `tzdata`. `greenlet` is **not** installed: SQLAlchemy 2.1 only needs it for async.

## Backend: planned

| Package | When | Why |
|---|---|---|
| `pgvector` (Python) | When the first embedding column is created | Provides the SQLAlchemy `Vector(n)` column type. Not needed until a table uses it |

## Data: installed

| Technology | Version | Purpose | Why |
|---|---|---|---|
| **PostgreSQL** | 16.15 (conda-forge, env `axiom-pg`) | Primary database | Reliable relational store with JSON support and full-text search. PG 16 because the Windows pgvector build targets it; supported until Nov 2028 |
| **pgvector** | 0.8.6 (conda-forge), enabled by migration `efb9b6e456fe` | Vector similarity search | Embeddings live next to the relational data, so there's one database to run, back up, and query |

## Infrastructure

| Technology | Purpose | Why |
|---|---|---|
| **conda-forge env `axiom-pg`** | Local PostgreSQL + pgvector binaries | Prebuilt for Windows (pgvector otherwise needs a C++ toolchain), no admin rights, isolated, removable |
| **`scripts/db.ps1`** | Local database lifecycle | `init` / `start` / `stop` / `status` / `psql`; reads credentials from `DATABASE_URL` |
| **Git + GitHub** | Version control and hosting | Remote: `origin` → `github.com/vyom10445/axiom` |

**Decision (Session 1.3): Docker and Docker Compose removed from the stack.** Docker Desktop can't start because WSL2 reports virtualization unavailable, and the user chose not to use Docker for this project. Alternatives considered: the native EnterpriseDB installer (rejected because pgvector would have to be compiled with Visual C++) and hosted Postgres (rejected as the default because it needs internet and an outside account, and sends data off-machine; it remains a drop-in option by changing `DATABASE_URL`).

## Deliberately not used (for now)

| Not using | Reason |
|---|---|
| A separate Node.js backend | FastAPI covers the backend; a second backend adds complexity without a concrete need |
| A dedicated vector database | pgvector is enough at our scale |
| Redis / Celery / message queues | No background-job requirement yet; decided when Library ingestion is built |
| A state-management library (Redux, etc.) | Decided once real frontend data needs exist |
| axios / React Query | `fetch` + our small `api-client.ts` and `useApiQuery` hook are enough so far. Caching, deduplication and mutations (React Query's strengths) get decided when real data screens exist |
| A frontend test runner (Vitest) | No frontend logic worth unit-testing yet; added when there is |
| Docker / Docker Compose | Dropped in Session 1.3 (see Infrastructure). Affects the future Experiment Lab sandbox decision |
| An async database stack (`asyncpg`, `AsyncSession`) | Sync SQLAlchemy is simpler and sufficient; psycopg 3 allows async later without a driver change |
| `fastapi[standard]` extras | Pulls in many packages we don't need; we install `fastapi` + `uvicorn` directly |

New dependencies are added only with a stated reason, recorded here.
