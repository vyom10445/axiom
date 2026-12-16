# Axiom — Architecture

> **Status (Session 1.1):** *Proposed.* No application code exists yet. This document describes the planned architecture and will be updated as each part is actually built. Sections marked **Open decision** have not been decided.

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
├── frontend/          # React + TypeScript + Vite app (pnpm)
├── backend/           # FastAPI app (uv)
├── docs/              # Product, architecture, stack, session log, learning notes
├── CLAUDE.md          # Development instructions for Claude Code
├── README.md          # Entry point for humans
├── .gitignore
└── .gitattributes     # Line-ending normalization
```

The frontend and backend are **independent projects** in one repository. Each has its own package manager and lockfile; they communicate only over HTTP. A `docker-compose.yml` will be added at the root when local infrastructure is set up.

## 3. Communication

| From → To | Mechanism | Notes |
|---|---|---|
| Browser → Frontend | Vite dev server (dev) / static files (prod) | Hot module reload in development |
| Frontend → Backend | HTTP + JSON under `/api/...` | In development, the Vite dev server can **proxy** `/api` to FastAPI, so the browser sees one origin and CORS isn't needed (**proposal**) |
| Backend → Database | SQLAlchemy (ORM / SQL toolkit) | Schema changes only through **Alembic migrations** |
| Contract | FastAPI generates an **OpenAPI** schema from Pydantic models | The frontend can later generate TypeScript types from it (**proposal**) |

Streaming responses (for example, AI answers appearing token by token) will likely use **Server-Sent Events** from FastAPI. This will be decided when the first AI feature is built.

## 4. Backend layering (planned)

A deliberately simple layering, organized by module:

```
HTTP route (FastAPI router)   → parses and validates the request (Pydantic), handles auth
  └─ service function          → business logic for a module
       └─ data access (SQLAlchemy) → reads and writes the database
```

There's no repository pattern, dependency-injection framework, or microservices until a real need appears.

## 5. Local infrastructure (planned)

- **Docker Compose** runs **PostgreSQL with pgvector** locally (the `pgvector/pgvector` image).
- In early development, the frontend and backend run **natively** (`pnpm dev`, `uv run`) for fast reloads. Containerizing them is optional and can come later.

## 6. Security baseline (applies from the first line of code)

- Secrets are never committed; they live in `.env` files (git-ignored), with a committed `.env.example`.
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
