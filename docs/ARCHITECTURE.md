# Axiom — Architecture

> **Status (Session 1.2):** the frontend and backend are **built and communicating** (a health check end to end). The database, Docker Compose, and everything else marked *planned* or **Open decision** are not built yet.

---

## 1. High-level shape

Axiom is a **monorepo** with two applications and one database:

```
┌──────────────────────────┐        HTTP / JSON         ┌──────────────────────────┐
│  frontend/               │  ───────────────────────▶  │  backend/                │
│  React + TS SPA          │      /api/...              │  FastAPI (Python)        │
│  (runs in the browser)   │  ◀───────────────────────  │                          │
└──────────────────────────┘                            └────────────┬─────────────┘
                                                                     │ SQLAlchemy
                                                                     ▼
                                                        ┌──────────────────────────┐
                                                        │  PostgreSQL + pgvector   │
                                                        │  (relational + vectors)  │
                                                        └──────────────────────────┘
```

- **Frontend:** a single-page application (SPA). The browser downloads it once; after that it fetches data from the backend and renders the UI.
- **Backend:** one FastAPI service that holds the business logic, validation, persistence, and (later) the AI orchestration. All ten modules are served by this single backend, organized internally by module. **We are not adding a separate Node.js backend** unless a concrete requirement justifies it.
- **Database:** PostgreSQL stores relational data (papers, projects, notes, and so on). The **pgvector** extension stores embeddings in the same database, so semantic search doesn't need a separate vector database.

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
│   ├── pyproject.toml         # Project metadata, dependencies, pytest config
│   ├── .python-version        # Pins Python 3.14
│   ├── .env.example           # Documents APP_ENV, CORS_ORIGINS (copy to .env)
│   ├── app/
│   │   ├── main.py            # Entry point: create_app(), CORS, routers
│   │   ├── config.py          # Settings (pydantic-settings) from env / .env
│   │   └── routers/health.py  # GET /api/health
│   └── tests/test_health.py   # Health and CORS tests
├── docs/                      # Product overview, architecture, tech stack (+ local-only notes)
├── README.md                  # Entry point for humans
├── .gitignore
└── .gitattributes             # Line-ending normalization
```

The frontend and backend are **independent projects** in one repository. Each has its own package manager and lockfile; they communicate only over HTTP. A `docker-compose.yml` will be added at the root when local infrastructure is set up.

## 3. Communication

| From → To | Mechanism | Notes |
|---|---|---|
| Browser → Frontend | Vite dev server (dev) / static files (prod) | Hot module reload in development |
| Frontend → Backend | HTTP + JSON under `/api/...`, **cross-origin** with **CORS** | The browser calls `VITE_API_BASE_URL` (`http://localhost:8000`) directly; the backend allow-lists the frontend origin |
| Backend → Database | SQLAlchemy (ORM / SQL toolkit) | *Planned.* Schema changes only through **Alembic migrations** |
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

### 3.2 Configuration and environment variables

| Where | Variable | Default / example | Notes |
|---|---|---|---|
| `frontend/.env` | `VITE_API_BASE_URL` | `http://localhost:8000` | Read at **build time** and embedded in the public JS bundle, so it must **never hold a secret** |
| `backend/.env` | `APP_ENV` | `development` | One of `development`, `test`, `production`; validated at startup |
| `backend/.env` | `CORS_ORIGINS` | `http://localhost:5173` | Comma-separated; `*` and malformed origins are rejected at startup |

The `.env` files are git-ignored; `.env.example` files are committed and document every variable. The backend resolves `.env` relative to its own code, and real environment variables override `.env` values.

| Process | Command (run from its folder) | Port |
|---|---|---|
| Backend | `uv run uvicorn app.main:app --reload --port 8000` | 8000 |
| Frontend | `pnpm dev` | 5173 (strict: fails if busy, so the CORS origin always matches) |

## 4. Backend layering

A deliberately simple layering, organized by module:

```
HTTP route (FastAPI router)   → parses and validates the request (Pydantic), handles auth
  └─ service function          → business logic for a module            (planned)
       └─ data access (SQLAlchemy) → reads and writes the database        (planned)
```

**Built so far:**
- `app/main.py` defines `create_app()`, which builds the app: settings → CORS middleware → routers (mounted under `/api`). The module-level `app = create_app()` is what uvicorn imports.
- `app/routers/` holds one file per area. Today that's `health.py`; each of the ten modules will add its own router.
- `app/config.py` defines `Settings`, injected into routes with FastAPI's built-in `Depends(get_settings)`. Injection makes settings easy to override in tests.

There's no repository pattern, dependency-injection framework, or microservices until a real need appears.

## 5. Local infrastructure (planned)

- **Docker Compose** runs **PostgreSQL with pgvector** locally (the `pgvector/pgvector` image).
- In early development, the frontend and backend run **natively** (`pnpm dev`, `uv run`) for fast reloads. Containerizing them is optional and can come later.

## 6. Security baseline (applies from the first line of code)

- Secrets are never committed; they live in `.env` files (git-ignored), with a committed `.env.example`.
- **Frontend env vars are public.** Anything prefixed `VITE_` is compiled into the browser bundle, so secrets live only in `backend/.env`.
- CORS uses an explicit origin allow-list (no `*`), and `allow_credentials` stays off until authentication is designed.
- API docs (`/docs`, `/openapi.json`) are disabled when `APP_ENV=production`.
- All input is validated at the API boundary (Pydantic models).
- Database access goes through SQLAlchemy with parameterized queries, never string-built SQL.
- Uploaded files (PDFs) are treated as untrusted: size and type limits, and no execution.
- Experiment Lab code execution must be **sandboxed** (designed when that module is built).

## 7. Open decisions

These are intentionally **not** decided yet. Each will be decided, with its trade-offs explained, in the session that needs it:

| Topic | Needed by |
|---|---|
| LLM provider(s) and embedding model | Reader / Intelligence / Agents |
| Authentication approach | Workspace / multi-user features |
| Background job processing (PDF parsing, embeddings, agents) | Library ingestion |
| File/object storage for PDFs | Library |
| PDF parsing and rendering approach | Library / Reader |
| Graph storage and query approach (Postgres tables vs. a graph extension) | Research Graph |
| Sandboxed code-execution environment | Experiment Lab |
| Scholarly data sources and their API terms | Discovery |
| Deployment target | Later phase (requires approval) |
