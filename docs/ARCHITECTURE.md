# Axiom — Architecture

> **Status (Session 1.3):** the frontend, backend and database foundation are **built and verified**. The browser calls the API through CORS; the API connects to PostgreSQL 16 + pgvector through SQLAlchemy; Alembic manages the schema. **No application tables exist yet.** They are designed together with the Research Workspace and Research Library modules. Everything marked *planned* or **Open decision** is not built.

---

## 1. High-level shape

Axiom is a **monorepo** with two applications and one database:

```
┌──────────────────────────┐        HTTP / JSON         ┌──────────────────────────┐
│  frontend/               │  ───────────────────────▶  │  backend/                │
│  React + TS SPA          │      /api/...              │  FastAPI (Python)        │
│  (runs in the browser)   │  ◀───────────────────────  │                          │
└──────────────────────────┘                            └────────────┬─────────────┘
                                                                     │ SQLAlchemy + psycopg 3
                                                                     │ (connection pool)
                                                                     ▼
                                                        ┌──────────────────────────┐
                                                        │  PostgreSQL 16           │
                                                        │  + pgvector 0.8          │
                                                        │  (relational + vectors)  │
                                                        └──────────────────────────┘
```

- **Frontend:** a single-page application (SPA). The browser downloads it once; after that it fetches data from the backend and renders the UI.
- **Backend:** one FastAPI service that holds the business logic, validation, persistence, and (later) the AI orchestration. All ten modules are served by this single backend, organized internally by module. **We are not adding a separate Node.js backend** unless a concrete requirement justifies it.
- **Database:** PostgreSQL stores relational data (papers, projects, notes, and so on). The **pgvector** extension stores embeddings in the same database, so semantic search doesn't need a separate vector database. Only the backend talks to the database.

## 2. Repository layout

```
axiom/
├── frontend/                  # React + TypeScript + Vite app (pnpm)
│   ├── index.html             # The single HTML page; loads src/main.tsx
│   ├── vite.config.ts         # Vite config: React plugin, port 5173 (strict)
│   ├── .env.example           # Documents VITE_API_BASE_URL (copy to .env)
│   └── src/
│       ├── main.tsx           # Entry point: mounts <App /> into #root
│       ├── App.tsx            # Initial Axiom page; shows backend health
│       ├── lib/api.ts         # fetch wrapper; the only place that knows the API URL
│       ├── vite-env.d.ts      # Types for import.meta.env
│       └── index.css          # Placeholder styles (replaced by the design system)
├── backend/                   # FastAPI app (uv)
│   ├── pyproject.toml         # Project metadata, dependencies, pytest + Alembic config
│   ├── .python-version        # Pins Python 3.14
│   ├── .env.example           # Documents APP_ENV, CORS_ORIGINS, DATABASE_URL
│   ├── alembic.ini            # Alembic logging config (no database URL: it's a secret)
│   ├── app/
│   │   ├── main.py            # Entry point: create_app(), CORS, routers
│   │   ├── config.py          # Settings (pydantic-settings) from env / .env
│   │   ├── db.py              # Engine, session factory, Base, get_db dependency
│   │   └── routers/health.py  # GET /api/health, GET /api/health/db
│   ├── migrations/            # Alembic: env.py + versions/ (one file per schema change)
│   └── tests/                 # test_health.py, test_db.py
├── scripts/
│   └── db.ps1                 # Local PostgreSQL: init / start / stop / status / psql
├── docs/                      # Product overview, architecture, tech stack (+ local-only notes)
├── .pgdata/                   # Local PostgreSQL data (git-ignored, created by db.ps1 init)
├── README.md                  # Entry point for humans
├── .gitignore
└── .gitattributes             # Line-ending normalization
```

The frontend and backend are **independent projects** in one repository. Each has its own package manager and lockfile; they communicate only over HTTP.

## 3. Communication

| From → To | Mechanism | Notes |
|---|---|---|
| Browser → Frontend | Vite dev server (dev) / static files (prod) | Hot module reload in development |
| Frontend → Backend | HTTP + JSON under `/api/...`, **cross-origin** with **CORS** | The browser calls `VITE_API_BASE_URL` (`http://localhost:8000`) directly; the backend allow-lists the frontend origin |
| Backend → Database | SQLAlchemy 2.1 over **psycopg 3**, pooled connections | One session per request via `Depends(get_db)`; schema changes only through **Alembic migrations** |
| Contract | FastAPI generates an **OpenAPI** schema from Pydantic models | Served at `/openapi.json`, with interactive docs at `/docs` (disabled when `APP_ENV=production`). The frontend can later generate TypeScript types from it (**proposal**) |

**Decision (Session 1.2): CORS instead of a dev proxy.** Session 1.1 floated proxying `/api` through Vite. We chose explicit CORS with an environment-configured API URL instead, because it matches production (where the frontend and API are usually served from different origins), so cross-origin problems show up in development rather than after deployment.

Streaming responses (for example, AI answers appearing token by token) will likely use **Server-Sent Events** from FastAPI. This will be decided when the first AI feature is built.

### 3.1 A request, end to end (the health check)

```
1. Browser loads http://localhost:5173          → Vite serves index.html + compiled src/*.tsx
2. React renders <App/>; useEffect runs          → getHealth() in src/lib/api.ts
3. fetch("http://localhost:8000/api/health")     → browser adds header  Origin: http://localhost:5173
4. uvicorn receives the request                  → FastAPI: CORSMiddleware → health router
5. health() returns a HealthResponse             → serialized to JSON, validated by Pydantic
6. CORSMiddleware adds                           → Access-Control-Allow-Origin: http://localhost:5173
7. Browser checks that header matches the page's origin → hands the JSON to JavaScript
8. React stores it in state and re-renders       → "Backend connected · axiom-backend v0.1.0 · development"
```

If step 6's header is missing or doesn't match, the browser blocks step 7: the server *did* respond, but the page's JavaScript only sees a generic network error. This was verified in Session 1.2 by restarting the backend with a different allowed origin.

`GET` with only an `Accept` header is a CORS **"simple request"**, so it is sent directly. Requests with `Content-Type: application/json` (future POSTs) first trigger an `OPTIONS` **preflight**, which the middleware also answers.

### 3.2 A request that uses the database (`GET /api/health/db`)

```
1. FastAPI sees  db: Session = Depends(get_db)   → calls get_db(), which creates SessionLocal()
2. The route runs  db.execute(text("SELECT ..."))   → the session checks out a connection from the pool
                                                    (pre-ping: a dead connection is replaced transparently)
3. psycopg sends the SQL to PostgreSQL; rows come back
4. The route returns; FastAPI resumes get_db()   → finally: session.close()
                                                    → uncommitted work rolled back, connection back to the pool
```

`/api/health` (liveness) never touches the database, so it keeps answering when Postgres is down. `/api/health/db` (readiness) returns **503 "Database unavailable"** in that case. Full error details go to the server log only (verified to contain no credentials).

### 3.3 Configuration and environment variables

| Where | Variable | Default / example | Notes |
|---|---|---|---|
| `frontend/.env` | `VITE_API_BASE_URL` | `http://localhost:8000` | Read at **build time** and embedded in the public JS bundle, so it must **never hold a secret** |
| `backend/.env` | `APP_ENV` | `development` | One of `development`, `test`, `production`; validated at startup |
| `backend/.env` | `CORS_ORIGINS` | `http://localhost:5173` | Comma-separated; `*` and malformed origins are rejected at startup |
| `backend/.env` | `DATABASE_URL` | `postgresql+psycopg://axiom:…@localhost:5432/axiom` | **Required; a secret.** Held as `SecretStr` (masked in logs and reprs). Must use the `postgresql+psycopg://` scheme. Also read by `scripts/db.ps1` |

The `.env` files are git-ignored; `.env.example` files are committed and document every variable. The backend resolves `.env` relative to its own code, and real environment variables override `.env` values. `DATABASE_URL` is the **single source of truth** for database credentials: the app, Alembic, and the local database script all read it.

| Process | Command | Port |
|---|---|---|
| Database | `.\scripts\db.ps1 start` (repo root) | 5432 (loopback only) |
| Backend | `uv run uvicorn app.main:app --reload --port 8000` (in `backend/`) | 8000 |
| Frontend | `pnpm dev` (in `frontend/`) | 5173 (strict: fails if busy, so the CORS origin always matches) |

## 4. Backend layering

A deliberately simple layering, organized by module:

```
HTTP route (FastAPI router)   → parses and validates the request (Pydantic), handles auth
  └─ service function          → business logic for a module            (planned)
       └─ data access (SQLAlchemy session + ORM models)                  (session built; models planned)
```

**Built so far:**
- `app/main.py` defines `create_app()`, which builds the app: settings → CORS middleware → routers (mounted under `/api`). The module-level `app = create_app()` is what uvicorn imports.
- `app/routers/` holds one file per area. Today that's `health.py`; each of the ten modules will add its own router.
- `app/config.py` defines `Settings`, injected into routes with FastAPI's built-in `Depends(get_settings)`. Injection makes settings easy to override in tests.
- `app/db.py` is the **only** module that knows how to connect. Routes never build connections; they receive a session through `Depends(get_db)`, which tests can override (`app.dependency_overrides`).

There's no repository pattern, dependency-injection framework, or microservices until a real need appears.

## 5. Database

### 5.1 Local PostgreSQL

**Decision (Session 1.3): no Docker.** Docker Desktop can't run on this machine (WSL2 reports that virtualization isn't available), and the user chose not to use Docker for this project. PostgreSQL instead runs **natively** from an isolated **conda-forge** environment:

| Aspect | Choice |
|---|---|
| Binaries | conda env `axiom-pg`: `postgresql` 16.15 + `pgvector` 0.8.6 (conda-forge, prebuilt for Windows). No admin rights or system installer needed; removable with `conda env remove -n axiom-pg` |
| Why PG 16 | conda-forge's Windows pgvector build targets PG 16. PG 16 is supported until Nov 2028 |
| Data | `<repo>/.pgdata/` (git-ignored). Outside `backend/` so uvicorn `--reload` doesn't restart on database writes |
| Network | `listen_addresses = 'localhost'` (127.0.0.1 and ::1 only), port 5432 |
| Auth | `scram-sha-256` for every connection in `pg_hba.conf`, including local; wrong or empty passwords are rejected (verified) |
| Credentials | Generated random password, stored only in `backend/.env` → `DATABASE_URL` |
| Management | `scripts/db.ps1 init | start | stop | status | psql` |

The application only knows `DATABASE_URL`. Moving to a hosted PostgreSQL (or Docker, later) means changing that one value; the code doesn't change. Any PostgreSQL 13+ with pgvector works.

*Dev-only simplification:* the app connects as the cluster superuser that `initdb` created. That's fine locally, but in production the app will use a least-privilege role, and extension creation will be a separate admin step.

### 5.2 Engine, sessions and pooling (`app/db.py`)

| Object | Lifetime | Role |
|---|---|---|
| `engine` | one per process | Holds the **connection pool**: `pool_size=5`, `max_overflow=10`, `pool_pre_ping=True`, `pool_recycle=1800`. Creating it doesn't connect; the first query does |
| `SessionLocal` | one per process | Factory: `autoflush=False`, `expire_on_commit=False` |
| `Session` | one per request | Unit of work: tracks objects, runs SQL in a transaction, returns its connection to the pool on `close()` |
| `get_db()` | per request | FastAPI dependency that yields a session and **always** closes it |
| `Base` | one | Declarative base for ORM models; `Base.metadata` carries a **constraint naming convention** so Alembic can find constraints by name |

**Sync, not async (decision).** We use synchronous SQLAlchemy. FastAPI runs `def` routes in a thread pool, so a blocking query doesn't block other requests. Sync code is simpler to write, test, and debug; Alembic is sync anyway; and `greenlet` isn't needed. psycopg 3 supports both modes, so switching specific code paths to async later is possible without changing drivers. Long-running AI work will go through background jobs (an open decision), not through request-held DB sessions.

Measured locally: first connection ≈ 46 ms, pooled connection ≈ 0.5 ms.

### 5.3 Migrations (Alembic)

Configuration lives in `backend/pyproject.toml` (`[tool.alembic]`), plus `alembic.ini` for logging only. `migrations/env.py` reads `DATABASE_URL` from the app settings and compares against `app.db.Base.metadata`.

| Revision | Description |
|---|---|
| `efb9b6e456fe` | Enable the `vector` extension (`CREATE EXTENSION IF NOT EXISTS vector`); downgrade drops it |

**Workflow for every future schema change** (all from `backend/`):

1. Change or add ORM models in the module's code (and import the model module in `migrations/env.py`).
2. `uv run alembic revision --autogenerate -m "add papers table"` drafts a migration by diffing the models against the live database.
3. **Read and edit the generated file.** Autogenerate misses some things (renames look like drop + add, extensions, data migrations, some server defaults).
4. `uv run alembic upgrade head --sql` previews the exact SQL, if useful.
5. `uv run alembic upgrade head` applies it locally, then `uv run alembic downgrade -1` and `upgrade head` again to prove it's reversible.
6. Commit the migration file **together with** the model change.

Rules: never edit a migration that has been applied on a shared database (add a new one instead); never change the schema by hand; one logical change per migration.

### 5.4 pgvector and semantic retrieval (planned)

pgvector adds a `vector(n)` column type, distance operators (`<->` L2, `<=>` cosine, `<#>` negative inner product), and approximate-nearest-neighbour indexes (**HNSW**, IVFFlat). It's enabled and smoke-tested (cosine and L2 distances return correct values); **no embedding columns, generation, or retrieval exist yet.**

How Axiom will use it:

```
Ingest (Library):   paper → text chunks → embedding model → vector(n) rows next to chunk text + paper_id
Query (Discovery, Reader Q&A, Intelligence, Gap, Agents):
                    question → embedding → ORDER BY embedding <=> :query_vec LIMIT k
                    (+ ordinary SQL filters: project, year, collection — in the same query)
                    → top-k chunks → cited answer (grounding principle)
```

Keeping vectors in Postgres means one transaction covers both a paper's metadata and its embeddings, filters and similarity combine in one query, and there's one system to back up. The embedding model (and so the dimension `n`), chunking strategy, and index type are decided with the Library and Discovery modules.

## 6. Security baseline (applies from the first line of code)

- Secrets are never committed; they live in `.env` files (git-ignored), with a committed `.env.example`.
- **Frontend env vars are public.** Anything prefixed `VITE_` is compiled into the browser bundle, so secrets live only in `backend/.env`.
- CORS uses an explicit origin allow-list (no `*`), and `allow_credentials` stays off until authentication is designed.
- API docs (`/docs`, `/openapi.json`) are disabled when `APP_ENV=production`.
- All input is validated at the API boundary (Pydantic models).
- Database access goes through SQLAlchemy with parameterized queries, never string-built SQL.
- `DATABASE_URL` is a `SecretStr`; database errors return a generic 503 to clients, with details only in server logs.
- The local database listens on loopback only and requires SCRAM passwords; `alembic.ini` deliberately contains no URL.
- Uploaded files (PDFs) are treated as untrusted: size and type limits, and no execution.
- Experiment Lab code execution must be **sandboxed** (designed when that module is built).

## 7. Open decisions

These are intentionally **not** decided yet. Each will be decided, with its trade-offs explained, in the session that needs it:

| Topic | Needed by |
|---|---|
| LLM provider(s) and embedding model (sets the vector dimension) | Reader / Intelligence / Agents / Library |
| Chunking strategy and vector index type (HNSW vs IVFFlat) | Library / Discovery |
| Authentication approach | Workspace / multi-user features |
| Background job processing (PDF parsing, embeddings, agents) | Library ingestion |
| File/object storage for PDFs | Library |
| PDF parsing and rendering approach | Library / Reader |
| Graph storage and query approach (Postgres tables vs. a graph extension) | Research Graph |
| Sandboxed code-execution environment (affected by Docker being unavailable) | Experiment Lab |
| Scholarly data sources and their API terms | Discovery |
| Deployment target and production database | Later phase (requires approval) |
