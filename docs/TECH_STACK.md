# Axiom — Technology Stack

> **Status (Session 1.5):** frontend, backend and database foundation are in place, with frontend routing, a layered backend, and the design system (Tailwind CSS 4 + shadcn/ui components, see `DESIGN_SYSTEM.md`). **Docker is no longer part of the stack** (see Infrastructure). Tool versions were verified on the development machine on 2026-12-16.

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


**Python note:** the backend is pinned to **Python 3.14** in `backend/.python-version`, and uv runs it from a project virtual environment (`backend/.venv`). Session 1.1 had proposed 3.13, but on this machine the only 3.13 is Anaconda's base interpreter, and building on it invites package conflicts. The python.org 3.14.5 build is clean, has been out for over a year, and is well supported. The system `python` on PATH (Anaconda) is never used for the project. Since Session 2.1 the models also depend on 3.14: primary keys use the standard library's `uuid.uuid7()` (time-ordered UUIDs), so no extra package is needed.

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
| `@playwright/test` | 1.66 | dev | Browser tests (Session 5.10). It waits for the page by itself, runs tests in parallel and starts the servers; our hand-written DevTools scripts did none of that and broke with the data. Drives the installed Edge, so no browser is downloaded. Apache-2.0 |
| `@axe-core/playwright` | 4.14 | dev | Checks a page against WCAG rules (Session 5.10): contrast, names, roles, structure. The common standard for it. MPL-2.0, never shipped to users |

API calls use the browser's built-in `fetch`, wrapped once in `src/lib/api-client.ts` (no axios or React Query yet).

### Added in Session 1.5 (design system)

| Package | Version | Kind | Purpose / why |
|---|---|---|---|
| `tailwindcss` | 4.3 | dev | Utility-first styling. v4 is configured **in CSS** (`@theme` in `src/index.css`); there is no `tailwind.config.js`. Axiom's tokens replace Tailwind's default palette and scales |
| `@tailwindcss/vite` | 4.3 | dev | Tailwind's Vite plugin: scans source files and generates only the utilities used (27 kB CSS, 8 kB gzipped) |
| `class-variance-authority` | 0.7 | runtime | Declares component variants (`variant`, `size`) as typed data instead of hand-written conditionals. Used by shadcn components |
| `cn` | 0.5 | runtime | Joins class names and resolves Tailwind conflicts (`px-2` + `px-4` → `px-4`) so callers can override a component's classes. shadcn's current replacement for `clsx` + `tailwind-merge` |
| `radix-ui` | 1.8 | runtime | Unstyled, accessible behavior primitives (`Slot` for `asChild`, `Label`; later dialogs, menus, tooltips: focus trapping, keyboard handling, ARIA) under shadcn components. One package, tree-shaken |
| `lucide-react` | 1.92 | runtime | The single icon set: consistent 24px grid and stroke, tree-shaken per icon, shadcn's default |
| `@fontsource-variable/atkinson-hyperlegible-next` | 5.3 | runtime | Self-hosted typeface for all text. Designed so look-alike characters stay distinct, which matters for DOIs, IDs and parameters |
| `@fontsource-variable/atkinson-hyperlegible-mono` | 5.3 | runtime | Self-hosted monospace (code, parameters, identifiers), same family |
| `@fontsource-variable/schibsted-grotesk` | 5.x | runtime | Display face (titles, wordmark), OFL licence. Session 5.2: chosen from eight candidates set in Axiom's own words. Compact, crisp, a serifed `I`. The Latin file is 47 kB; Mona Sans's was 98 kB. **Replaced** `@fontsource-variable/mona-sans`, which was removed |
| `@fontsource-variable/eb-garamond` | 5.3 | runtime | Landing page headlines only (`type-gallery-*`), OFL licence. A revival of 16th-century type beside 16th-century art. 44 kB Latin file, downloaded only when text uses it, so the app never loads it |

Newsreader, Instrument Sans and JetBrains Mono were installed earlier in the session and **removed** when the first visual direction was rejected (they read as Claude's own interface).

**Supply-chain policy:** pnpm 12 refuses package versions published less than 24 hours ago (`minimumReleaseAge`). `lucide-react` 1.93.0 was hours old, so pnpm added an exception file (`pnpm-workspace.yaml`); we removed it and pinned 1.92.0 instead, keeping the policy exception-free.

Fonts are self-hosted (bundled by Vite) rather than loaded from Google Fonts: no third-party requests from a research tool, works offline, no layout shift from a slow CDN.

**shadcn/ui** is not a dependency: it's a CLI that **copies component source into our repo** (`src/components/ui/`), which we restyle and own. It's run on demand with `pnpm dlx shadcn@4.24.1 add <component>`, configured by a hand-written `components.json` (style `radix-nova`, Lucide icons, `@/` aliases). `shadcn init` was **not** used, because it rewrites `index.css` with its own theme and adds `tw-animate-css`; Axiom's tokens are written by hand instead, with shadcn-compatible names so added components pick them up.

The `@/` import alias (→ `src/`) is defined in `vite.config.ts` and `tsconfig*.json` (both are needed: Vite resolves imports, TypeScript type-checks them).

### Session 1.6 (application shell and dashboard)

**No new dependencies.** Tooltips and dropdown menus use the Radix primitives already in `radix-ui`; toasts are ~80 lines of our own code (`components/feedback/Toaster.tsx`) rather than a library such as Sonner, because Axiom needs only one simple behavior and the live-region detail is worth owning.

**Build chunking** (`vite.config.ts`, `build.rolldownOptions.output.codeSplitting`): Vite 8 bundles with Rolldown. Third-party code is split into a `react` chunk (React, React DOM, React Router; 99 kB gzipped) and a `vendor` chunk (Radix, Lucide, the rest; 49 kB gzipped), and each module page is lazily loaded. Axiom's own code is 16 kB gzipped, so an app update doesn't invalidate the cached libraries. This also cleared Vite's 500 kB chunk warning, which had appeared once the tooltip and menu primitives were added.

## Frontend: planned

| Technology | When | Why |
|---|---|---|
| `tw-animate-css` | First overlay component (dialog, menu, tooltip) | Enter/exit animations shadcn overlay components expect |
| Graph rendering library | Research Graph | Chosen with the Graph |

## Backend: installed

Managed with **uv**; exact versions are locked in `backend/uv.lock`.

| Package | Version | Kind | Purpose / why |
|---|---|---|---|
| `fastapi` | 0.168 | runtime | Web framework: routing, type-hint-driven validation, automatic OpenAPI docs, dependency injection, async |
| `uvicorn` | 0.58 | runtime | ASGI server: the process that listens on a port and hands HTTP requests to FastAPI |
| `pydantic-settings` | 2.16 | runtime | Typed, validated settings from environment variables and `.env` |
| `pytest` | 9.2 | dev | Test runner |
| `httpx2` | 2.18 | runtime (since 3.5; dev before) | HTTP client required by FastAPI/Starlette's `TestClient` (Starlette deprecated `httpx` in favour of `httpx2`). Since Session 3.5 also the LLM service's client for the Gemini REST API |

Notable transitive dependencies (pulled in automatically): `pydantic` (validation), `starlette` (the toolkit FastAPI is built on), `python-dotenv` (reads `.env`), `opentelemetry-api` (a small tracing interface that recent FastAPI depends on; unused by us so far).

### Added in Session 1.3 (database)

| Package | Version | Kind | Purpose / why |
|---|---|---|---|
| `sqlalchemy` | 2.1 | runtime | ORM and SQL toolkit: engine, connection pool, sessions, declarative models. Mature, explicit, and supports pgvector types. Used **synchronously** (see ARCHITECTURE §6.2) |
| `psycopg[binary]` | 3.3 | runtime | PostgreSQL driver (psycopg 3). Modern successor to psycopg2, supports sync and async; `[binary]` ships a prebuilt libpq, so no C compiler is needed on Windows |
| `alembic` | 1.20 | runtime | Schema migrations for SQLAlchemy; configured in `pyproject.toml` (`[tool.alembic]`) |

Transitive: `mako` (Alembic's migration-file templates), `tzdata`. `greenlet` is **not** installed: SQLAlchemy 2.1 only needs it for async.

### Added in Session 2.4 (PDF upload)

| Package | Version | Kind | Purpose / why |
|---|---|---|---|
| `python-multipart` | 0.0.37 | runtime | Parses `multipart/form-data` request bodies. FastAPI requires it for any `File`/`Form` parameter and refuses to start the route without it. It's the parser Starlette is built around (no alternative is supported), small, and has no dependencies of its own |

**Not added:** a PDF library (pypdf, PyMuPDF). Validation needs only the `%PDF-` header; parsing PDFs belongs to the text-extraction session, where the library choice (and its security record, since it will parse untrusted files) gets decided. **Not written:** a custom body-size middleware. FastAPI 0.168's built-in `max_body_size` / `form_limits` cover it (see ARCHITECTURE §4.5). Hashing, unique names and file I/O use the standard library (`hashlib`, `uuid.uuid7`, `pathlib`).

### Added in Session 2.5 (PDF text extraction)

| Package | Version | Kind | Purpose / why |
|---|---|---|---|
| `pymupdf` | 2.3 (MuPDF 1.28.7) | runtime | Text and layout extraction from PDFs: per-page text, font sizes and positions (used to find titles), the Info dictionary, encryption and repair state. Fast (25–70 ms for a 15-page paper), C-based, mature. Requested in the session brief |

**Licence: AGPL-3.0** (or a paid Artifex commercial licence). If Axiom is ever offered to other people over a network, its complete source must be available to them under the AGPL, or a commercial licence bought. **Settled 2026-12-26:** the user chose to publish Axiom itself under **AGPL-3.0-only** (`LICENSE`), with links to the source in the app (`frontend/src/lib/links.ts`: the account menu and the landing page). Deployed code must therefore match what's pushed to the public repository.

**The alternative, tried and not taken:** `pypdfium2` 5.16 (BSD-3-Clause / Apache-2.0). On the four real papers it found 96.5–99.2% of the same words, 92–98% of the same 5-word sequences, at the same speed; two papers had many stray control characters. It also exposes font size and direction, which title detection needs. Switch to it if Axiom must ever be closed source: copies already published stay AGPL.

**Version choice: 2.3, not 1.28.2** (decided with the user). PyMuPDF 2.x makes 11 packages mandatory for its AI layout features, which Axiom doesn't use: `pymupdf-layout`, `pymupdf4llm`, `onnxruntime` (49 MB), `numpy` (22 MB), `networkx`, `protobuf`, `flatbuffers`, `packaging`, `psutil`, `pyyaml`, `tabulate` (~85 MB on disk in total). `import pymupdf` loads none of them (checked: no onnxruntime/numpy in `sys.modules`), so they cost disk space and supply-chain surface, not speed or memory. 1.28.2 has no dependencies, but its last release was August 2026; security fixes ship on 2.x, and MuPDF parses untrusted uploads. If a slim 2.x package appears, switch to it.

**Not added:** OCR (Tesseract is system software and needs approval; scanned PDFs fail with `no_text_layer` for now), a job queue (Celery/RQ/arq need Redis; background work uses FastAPI `BackgroundTasks` for now, ARCHITECTURE §6.7), GROBID (a Java service, better metadata; candidate for later), an LLM for metadata (out of scope by the brief).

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
| Redis / Celery / message queues | Extraction runs in FastAPI `BackgroundTasks` with a claim/lease on the row (Session 2.5). A durable queue (likely PostgreSQL-backed, since Redis would need new infrastructure) is decided with embeddings / heavier ingestion |
| A state-management library (Redux, etc.) | Decided once real frontend data needs exist |
| axios / React Query | `fetch` + our small `api-client.ts` and `useApiQuery` hook are enough so far. Caching, deduplication and mutations (React Query's strengths) get decided when real data screens exist |
| A frontend test runner (Vitest) | No frontend logic worth unit-testing yet; added when there is. UI is verified in headless Edge (screenshots, keyboard focus and hover via the DevTools Protocol) |
| A light theme / theme switcher | Axiom is dark by design (long sessions; the Reader's paper surface is the light area). Tokens are semantic, so a light theme can be added later by redefining them |
| CSS-in-JS, Sass, a component library (MUI, Chakra) | Tailwind + owned shadcn source covers styling without a runtime or a theme to fight |
| Docker / Docker Compose | Dropped in Session 1.3 (see Infrastructure). Experiment execution (Session 4.8) uses a worker process and Windows Job Objects instead, for predefined templates only; arbitrary code stays deferred |
| An async database stack (`asyncpg`, `AsyncSession`) | Sync SQLAlchemy is simpler and sufficient; psycopg 3 allows async later without a driver change |
| `fastapi[standard]` extras | Pulls in many packages we don't need; we install `fastapi` + `uvicorn` directly |

New dependencies are added only with a stated reason, recorded here.

**Session 2.2:** no new dependencies. Email addresses aren't validated with `EmailStr` (which needs the `email-validator` package): the only email input is the development-only `X-Dev-User` header, and real email validation belongs to the authentication session.

**Session 2.3:** no new dependencies. `AlertDialog` comes from the already-installed `radix-ui` package; dates use the browser's `Intl` APIs (no date library); data fetching stays on the project's own `useApiQuery` (TanStack Query was considered and deferred until several views share cached data).

## Session 2.6: Research Library interface

**No dependencies added.** Upload progress uses the browser's `XMLHttpRequest` (`xhr.upload` progress events), because `fetch` can't report request-body progress; an HTTP library such as axios would only wrap the same API. Drag and drop uses the native HTML drag events, the workspace choice a native `<select>` (`NativeSelect`), processing updates a `setTimeout` poll. Not added, and why: a data-fetching cache (TanStack Query: no views share data yet), a drop-zone library (react-dropzone: about 40 lines of native events), Server-Sent Events or WebSockets (extraction takes ~0.1 s; polling is enough, see ARCHITECTURE §8), an embedded PDF viewer (pdf.js: the Reader's job; the browser's viewer opens the PDF meanwhile).

## Session 2.7: Paper organization and search

**No dependencies added.** Search is PostgreSQL `ILIKE` with escaped parameters; no search engine (Elasticsearch, Meilisearch), no `pg_trgm` extension yet (it would need a migration that creates an extension, and libraries are small; see ARCHITECTURE §4.8 and §8). Not semantic: no embeddings, no pgvector queries. The frontend uses the router's URL search params for view state; no state library.

## Session 3.1: Intelligent Reader (PDF rendering)

| Package | Version | Kind | Purpose / why |
|---|---|---|---|
| `pdfjs-dist` | 6.5.438 | runtime | Mozilla's **PDF.js**, the renderer inside Firefox. Parses PDFs in a web worker and paints pages into canvases; its `TextLayer` lays selectable text over each page. Apache-2.0. Pinned exactly: the Reader relies on its text-layer CSS variables (`--total-scale-factor`), which are internal and change between majors |

**Why PDF.js, and why the core API rather than its viewer.** PDF.js is the de-facto browser PDF renderer (free, local, no service). The package also ships a complete viewer component (`web/pdf_viewer.mjs`: `PDFViewer`, `EventBus`, `PDFLinkService`) with its own global CSS and an imperative, absolutely positioned container. We use only the core API (`getDocument`, `page.render`, `TextLayer`) and lay out pages in React (the rendering core, `pdf.ts`, `usePdfDocument`, `PdfViewport`, `PdfPage` and `zoom.ts`, is about 500 lines including comments), so the page column, zoom and navigation follow Axiom's design system and React's data flow instead of a second UI framework's. Cost: link annotations, find-in-page and thumbnails, which the viewer has, are ours to build (deferred, ARCHITECTURE §5.9).

**Not added:** `react-pdf` (a React wrapper around the same pdfjs-dist; one more layer and version coupling for ~100 lines we'd write anyway), `vite-plugin-static-copy` (PDF.js's data files, its CMaps, standard fonts and wasm decoders, are bundled with `import.meta.glob` and served through a small `BinaryDataFactory` in `features/reader/pdf.ts` instead; verified in the production build).

**Worker and rendering.** The parsing worker (`pdf.worker.min.mjs`) is loaded via Vite's `?url` import. pdf.js 6 can also paint pages inside a worker (OffscreenCanvas), but only when `GlobalWorkerOptions.rendererSrc` is set; we leave it unset, so pages paint on the main thread and canvases can be created and swapped freely. Revisit if rendering ever causes jank on very large pages.

**Bundle.** pdf.js gets its own chunk (`pdfjs`, 570 kB / 183 kB gzipped) loaded only by the Reader route, plus the worker (1.3 MB, fetched when a PDF is opened). Without the dedicated group it landed in the shared `vendor` chunk that every page loads (vendor grew from 147 kB to 718 kB). Vite's 500 kB warning remains for the `pdfjs` chunk: it is one library, lazily loaded.

**Backend:** no dependencies. CORS now allows the `Range` request header and exposes `Accept-Ranges` / `Content-Range` (`app/main.py`), so pdf.js can load PDFs in pieces across origins.

## Session 3.2: Document chunking

**No dependencies added.** The chunker (`backend/app/services/chunking.py`) uses only the standard library (`re`, `bisect`, `collections`, `dataclasses`), and storage is a new table through the existing SQLAlchemy + Alembic. Not added, and why:
- **A tokenizer library** (`tiktoken`, Hugging Face `tokenizers`): token counts only matter relative to the embedding model, which isn't chosen yet (ARCHITECTURE §8). Another model's tokenizer would be false precision; a regex word/punctuation count is honest about being approximate and is replaced when the model is chosen.
- **A text-splitting framework** (LangChain / LlamaIndex text splitters): they split by characters or separators, so they don't keep exact page offsets, mask running headers or know paper sections, and they bring large dependency trees for about 300 lines of code.
- **NLP sentence splitters** (NLTK punkt, spaCy): they need model downloads or large packages, and a regex with a scientific abbreviation list handles papers well enough. Checked on five real papers.
- **An LLM:** chunking must be deterministic, free and local.

## Session 3.3: Embeddings

| Package | Version | Kind | Purpose / why |
|---|---|---|---|
| ~~`sentence-transformers`~~ (removed in Session 5.11) | 6.3.0 | runtime | Runs the local embedding model (BAAI/bge-small-en-v1.5) with the correct pooling and normalization from the model's own config. Apache-2.0. Pulls in **PyTorch 2.16 (CPU build)**, `transformers` 5.27, `tokenizers`, `huggingface-hub` (downloads the weights once into `~/.cache/huggingface`), plus numpy, scipy and scikit-learn. About 1 GB installed (`.venv` went to 1.2 GB) |
| `pgvector` | 0.5.1 | runtime | The `Vector` column type for SQLAlchemy, which converts Python lists to and from PostgreSQL `vector`. MIT. The database extension itself (pgvector 0.8) was already installed |

**Why local Sentence Transformers.** The session's brief preferred a free, local model, and paid embedding APIs need approval. A local model also keeps paper text on the machine, works offline after the first download, and gives the same vector for the same text forever, because the revision is pinned. The model was chosen by the user after comparing bge-small, bge-base and all-MiniLM (ARCHITECTURE §6.9).

**Why the CPU build of PyTorch.** On Windows, PyPI's `torch` is the CPU build (132 MB wheel). A CUDA build for Python 3.14 exists only at torch 2.11 and is a 2.8 GB download, about 5 GB installed. The machine has 26 GB free, and the CPU embeds a paper in seconds. **Note for deployment:** on Linux, PyPI's default `torch` is the large CUDA build. A CPU-only server should install from PyTorch's CPU index (part of the deployment decision, ARCHITECTURE §8).

**Not added:**
- **ONNX Runtime / optimum** (faster CPU inference): an optimization to measure only if speed becomes a problem.
- **A separate vector database** (Qdrant, Chroma, FAISS): pgvector keeps vectors next to chunk text and metadata in one transaction (ARCHITECTURE §6.5).
- **The `kernels` package**, which the resolver listed: it's an optional extra of transformers and not installed.
- **Paid APIs** (OpenAI, Cohere, Voyage embeddings): not without approval.

## Session 3.4: Semantic retrieval

**No new dependencies.** Retrieval reuses what Session 3.3 installed: the same local model through `sentence-transformers` for the query, and pgvector's `<=>` operator through the `pgvector` SQLAlchemy type for the ranking, in PostgreSQL.

**Not added:**
- **A separate vector database** (Qdrant, Chroma, FAISS, Pinecone): the session's brief excludes one, and pgvector filters by owner, paper and workspace in the same SQL query as the similarity ranking.
- **A vector index (HNSW / IVFFlat):** not a dependency, but deliberately not created yet. Exact search measures 0.68 ms over 201 chunks (ARCHITECTURE §6.10).
- **A cross-encoder re-ranker** (e.g. bge-reranker): would separate "same topic" from "answers the question", at the cost of a second model (~100–500 MB) and slower queries. Deferred until answer quality needs it.

## Session 3.5: LLM inference

**Provider: Google Gemini API, free tier.** Chosen by the user from Gemini (free), Groq (free), a local model through Ollama, and OpenAI (paid, a $3 key). Gemini's free tier gives the best answer quality at no cost and needs no card. The default model is `gemini-3.5-flash-lite`: the one that answered reliably on the free tier when tested (ARCHITECTURE §6.11). Limits, data terms and model choice are documented there.

| Package | Version | Kind | Purpose / why |
|---|---|---|---|
| `httpx2` | 2.18.1 | dev → **runtime** | Calls the Gemini REST API. It was already installed for the test client, so nothing new is downloaded. It has a pooled connection, separate connect/read timeouts, and `MockTransport` for offline tests |

**Not added:**
- **`google-genai` (Google's SDK):** convenient, but it pulls in google-auth, websockets and more. The REST call is small, and its retries and errors are better tested as our own code.
- **`openai` / `groq` / `ollama` clients:** one provider only. The session's brief rules out multi-provider orchestration.
- **LangChain / LlamaIndex:** frameworks for chaining prompts; unnecessary for one call, and they hide the request.
- **`tenacity` (retry library):** the retry loop is ~25 lines and needs Gemini-specific decisions (RetryInfo, daily vs per-minute quota).

## Session 3.6: Paper question answering (RAG)

**No new dependencies.** RAG is composed from what exists: retrieval (pgvector + the local embedder, Session 3.4) and the LLM service (Gemini over `httpx2`, Session 3.5). Each question costs one Gemini request.

**Not added:**
- **LangChain / LlamaIndex RAG pipelines:** the workflow is five visible steps in ~150 lines. A framework would hide the prompt and context construction this session is meant to teach and test.
- **A re-ranker or an entailment (NLI) model:** would improve recall or check claims, at the cost of another model or an extra LLM call per answer. Deferred (ARCHITECTURE §6.12).

## Session 3.7: Citations and evidence attribution

**No new dependencies.**
- Claim splitting reuses the chunker's sentence splitter (`chunking.split_sentences`, now public).
- The evidence checks are a few regular expressions.
- The Reader UI uses existing primitives (Badge, Tooltip, Textarea, Button, EmptyState, ErrorNotice) and Lucide icons.

**Not added:**
- **A markdown renderer** (react-markdown etc.): answers are split into claims on the server, and only `**bold**` is rendered. A renderer would bring HTML-rendering risk and a dependency for one feature.
- **An NLI / entailment model** to verify that a passage supports a claim: another local model (hundreds of MB), or a second LLM call per answer. Deferred (ARCHITECTURE §6.13).

## Session 3.8: Structured paper analysis

**No new dependencies.**
- Structured output is a request option of the existing Gemini REST call (`responseMimeType` + `responseJsonSchema`), added to `LLMClient.generate` as `response_schema`.
- Validation uses Pydantic, already the API's schema library.
- Storage is one new table (`paper_analyses`, JSONB; Alembic `fe27007b6410`).

**Not added:**
- **Instructor / LangChain structured-output wrappers:** they wrap the same two steps, a schema to the provider and validation of the reply, which here are about 30 visible lines (`response_schema()`, `model_validate_json`).
- **The Google GenAI SDK** (which accepts Pydantic models directly): the project calls Gemini over REST to keep the provider isolated in one file (Session 3.5). The schema conversion it would hide is the part worth seeing, including Gemini's "too many states" limit.

## Session 3.9: Multi-paper comparison

**No new dependencies.**
- The comparison reuses the structured-output request (`response_schema`), Pydantic validation and the schema conversion of Session 3.8 (`plain_schema`, now shared).
- It's one more table pair (`paper_comparisons`, `paper_comparison_papers`; Alembic `8f07f119a8b4`).
- Frontend: a native checkbox (no new primitive).

## Session 4.1: External research discovery

**No new dependencies.** Two external services, both free and open data:

| Service | Used for | Terms and limits | Key |
|---|---|---|---|
| **OpenAlex** API (`api.openalex.org`) | Search across ~480M works (every field); lookup by id | Usage-based daily budget: $0.10 shared per IP without a key (≈ 100 searches), $1 with a free key; lookups by id free; data CC0 | Optional `OPENALEX_API_KEY` (free, `openalex.org/settings/api`), backend only |
| **arXiv** API (`export.arxiv.org/api/query`) | Search of preprints; lookup by id; PDFs from `arxiv.org/pdf` | One request every 3 s on one connection (enforced in `services/arxiv.py`); metadata CC0 | none |

- HTTP: `httpx2`, already the LLM's client (pooled connections, timeouts, `MockTransport` for offline tests).
- arXiv's Atom XML: the standard library's `xml.etree.ElementTree`. `defusedxml` isn't needed: Python 3.14's bundled expat refuses entity-expansion bombs and ElementTree never fetches external entities (tested with a "billion laughs" document).
- Address checks for downloads: the standard library's `ipaddress` and `socket.getaddrinfo`.
- Considered and not used:
  - `pyalex`, the `arxiv` package: thin wrappers over the same requests. They would hide the request and error handling this session is about, and add a dependency each.
  - Semantic Scholar: good, but its unauthenticated limits are shared and low, and a key needs an application.
  - Google Scholar: no API, and its terms forbid scraping.
  - Paid sources (Scopus, Web of Science, Dimensions): not without approval.
- One column (`papers.openalex_id` with its unique constraint; Alembic `d02e7e71f34f`).

## Session 4.2: Research gap intelligence

**No new dependencies, no new services.**
- The gap finder reuses Gemini (`gemini-3.5-flash-lite`, one structured-output request per gap analysis), Pydantic validation, `paper_analysis.plain_schema` and comparison's building blocks.
- Two tables (`gap_analyses`, `gap_analysis_papers`; Alembic `bc339c2e134d`) and one setting, `GAP_MAX_CONTEXT_CHARS` (100k: about 20.7k tokens for four papers, well inside Flash-Lite's input window).
- Considered and not used:
  - a separate retrieval pass per gap kind: the stored analyses already hold each paper's limitations, future work, methods and results with their passages;
  - an NLI / entailment model to check each cited passage (deferred, §8);
  - topic modelling or clustering libraries (BERTopic, scikit-learn) for the "patterns": with 2–10 papers, the papers' own analyses are the evidence, and a cluster isn't a reason a reader can check.

## Sessions 4.3–4.4: Visual Lab framework and AI/ML visualizations

**React draws every chart; D3 only computes.** Charts are SVG elements written in JSX, so they use the design tokens, follow the theme and are type-checked like the rest of the UI. Two small D3 modules do the math React doesn't:

| Package | Version | Kind | Purpose / why |
|---|---|---|---|
| `katex` | 0.19.1 | runtime | Typesets the equations (`components/viz/Equation.tsx`). It renders to HTML + MathML, so screen readers get real math. It renders synchronously, so the page doesn’t shift when equations appear. Options: `trust: false`, `strict: 'error'`, `throwOnError: true`. Only TeX written in our code is rendered, never user text. Ships its own types |
| `d3-scale` | 4.0.3 | runtime | Linear and log scales with "nice" ticks for every axis. Pulls in `d3-array`, `d3-interpolate`, `d3-format`, `d3-time` and `internmap` |
| `d3-contour` | 4.0.3 | runtime | Marching squares for the gradient-descent loss contours. Its polygons are turned into SVG paths by hand, so `d3-geo` isn't needed. Its convention: sample i sits at grid coordinate i + 0.5 |
| `@types/d3-scale`, `@types/d3-contour` | 4.0.9, 3.0.6 | dev | Types for the two above |

- **Rejected: Plotly.** About 3.5 MB, its own DOM and theming, and its strength (3D, statistical charts) isn't needed: the contour plot is the only "hard" chart. Also rejected: `d3-selection`, because React owns the DOM, and chart libraries like Recharts, which can't draw contours or matrices.
- **Code splitting:** these packages are a separate `viz` chunk (`vite.config.ts`, 89 kB gzip of JavaScript, mostly KaTeX; its fonts are separate files the browser fetches when used). It loads only with the Visual Lab and is never preloaded. Each visualization is its own lazy chunk (4–7 kB gzip).
- **Tests use Node's own runner** (`node --test`, Node 24 strips TypeScript types natively): `pnpm test` runs `src/**/*.test.ts`, 52 tests of the visualizations' math. There's no test dependency (no Vitest or Jest). The cost is that test files import with relative paths and `.ts` extensions and use only erasable TypeScript. They're excluded from `tsconfig.app.json` and checked by `tsconfig.test.json` (Node types).
- **Data colors** are a separate palette (`--data-1..3`, `--seq-lo/hi`, `--div-neg/mid/pos` in `index.css`), checked with the dataviz palette validator against Axiom's raised surfaces. In dark, the three categorical slots pass every check. In light, slots 2 and 3 are under 3:1 contrast, so every series also carries a visible label. The diverging pair passes in both themes. This replaces the "chart library and data palette" row that was planned.

## Session 4.5: Contextual visualization recommendations

**No new dependencies.** Concept matching is a table of regular expressions in TypeScript (`app/visualization-concepts.ts`), tested with Node's runner like the Visual Lab's math. Two alternatives were rejected:
- another LLM request: the stored analysis already names the methods, and a request would cost quota, vary between runs and couldn't explain itself;
- embedding matching: the patterns cover the five visualizations' concepts precisely. Embeddings stay a deferred option for wording the patterns miss (ARCHITECTURE §8).

The five spec files now import `params.ts` with its extension, so the test config (Node module rules) can type-check them.

## Session 4.6: Research Graph

**No graph database.** The graph is derived on each request from Postgres records (ARCHITECTURE §6.18). Neo4j or Apache AGE would mean another server (or a Postgres extension to install), and a second copy of the data to keep in step. They pay off for path queries over millions of edges, which Axiom doesn't have.

| Package | Version | Kind | Purpose / why |
|---|---|---|---|
| `d3-force` | 3.0.1 | runtime | The force-directed layout (`features/graph/layout.ts`). It's run synchronously to rest, then drawn still. Deterministic. Pulls in `d3-quadtree`, `d3-dispatch` and `d3-timer` |
| `d3-zoom` | 3.0.1 | runtime | Pan and zoom with the wheel, drag and pinch, read as a transform that React applies. Pulls in `d3-drag`, `d3-transition`, `d3-interpolate` and `d3-ease` |
| `d3-selection` | 3.0.1 | runtime | Attaches d3-zoom to the SVG (`select(svg).call(zoom)`). Already installed by d3-zoom, but pnpm only lets code import direct dependencies |
| `@types/d3-force`, `@types/d3-zoom`, `@types/d3-selection` | 3.0.10, 3.0.9, 3.0.14 | dev | Types for the three above |

- **Rejected: React Flow (`@xyflow/react`).** It's made for node editors: DOM nodes with connection handles, placed by hand. A knowledge graph needs an automatic layout, which React Flow leaves to another library. d3-force *is* that layout, and React still draws every mark, as in the Visual Lab.
- **Rejected: Cytoscape.js and sigma.js.** Each has its own renderer (canvas or WebGL) and styling. The design tokens and themes wouldn't apply, and the SVG would no longer be drawn by React. Canvas or WebGL pays off past a few thousand drawn nodes; the graph draws at most 350.
- **Code splitting:** KaTeX now has its own `katex` chunk (77.7 kB gzip), apart from the D3 modules' `viz` chunk (27.7 kB). The graph page loads D3 without the equation renderer; the Visual Lab loads both.
- **Backend:** no new dependency. OpenAlex lookups use the existing client (`services/openalex.py`, `httpx2`), and reference matching uses `re` and `unicodedata`.

## Session 4.7: Experiment Lab

**No new dependency.** Experiment records are three PostgreSQL tables (SQLAlchemy, Alembic), and their charts reuse the Visual Lab's `LineChart` and `BarList` (`d3-scale`).
- **Rejected: an experiment tracker (MLflow, Weights & Biases, Aim).** They track runs that code logs to them, and come with their own server, storage and UI. Axiom's records are typed in by the user, live beside the papers they relate to, and follow the same ownership as everything else. An importer for these tools' exports is deferred.
- **PostgreSQL 16 features used:** `UNIQUE … NULLS NOT DISTINCT` (since 15) for "one final value per metric", and `jsonb` lists for ordered, typed parameters.

## Session 4.8: Controlled experiment execution

**No new dependency.** Everything comes from the standard library and packages already installed:
- **Windows Job Objects through `ctypes`** (`kernel32`: `CreateJobObjectW`, `SetInformationJobObject`, `AssignProcessToJobObject`; `ntdll.NtResumeProcess`) cap the child's memory, CPU time and process count, and kill it when the job closes. `pywin32` would wrap the same calls, but it's a large package for five functions.
- **`subprocess`** starts the child suspended (`CREATE_SUSPENDED`), so the limits apply before it runs; **`tempfile`** gives it an empty folder.
- **numpy** (already installed through sentence-transformers) is the templates' only library.
- **The queue is PostgreSQL** (`FOR UPDATE SKIP LOCKED` on `experiment_runs`). No Redis, Celery or RQ: they'd need a new server, for runs that are few and small.

**Rejected, for now:**
- **Docker:** unavailable (no WSL2 virtualization) and the user's decision. Even with it, a container shares the host kernel, so it isn't a complete multi-tenant sandbox on its own.
- **Windows Sandbox / Hyper-V VMs:** they need virtualization, which this machine reports as unavailable, and enabling Windows features is system configuration.
- **AppContainer / a separate low-privilege Windows user:** they would also restrict file and network *access*, but they need system configuration (a user account, firewall rules or capability setup) and admin rights. They're the next step if templates ever grow beyond Axiom's own code.
- **RestrictedPython or in-process `exec` with a filtered namespace:** not a security boundary; Python's introspection escapes it. Running code in the API process is ruled out anyway.

## Session 4.9: AI research workflow

**No new dependency.** The workflow is an explicit state machine in `services/research_workflow.py`: the state is a `research_workflows` row (JSONB steps), the nodes are the existing services, and it runs as a FastAPI background task, like PDF extraction.
- **Rejected: LangGraph** (and LangChain, which it builds on). Its concepts fit, and they are what the code does: a `StateGraph` with typed state, nodes, conditional edges and a checkpointer that saves the state after each node so a failed run can resume. But this workflow is linear with two kinds of branch (reuse a current result, stop on an error). The checkpoint has to be rows the UI reads anyway, and the LLM calls already go through `services/llm.py`. LangGraph would add a package tree, a second way to call models and a second persistence format, for no capability the code lacks. Revisit when a workflow needs real branching, loops, parallel nodes or human approval points mid-run (ARCHITECTURE §8).
- **Rejected: an autonomous agent** (an LLM choosing tools in a loop). The steps and their order are known, and each tool already checks its own output. Letting a model pick them would cost more requests, make runs unpredictable, and let it skip a check. The model is used for one bounded step, the synthesis, whose every sentence is checked in code.
- **Rejected: Celery, RQ or another queue.** As in Session 4.8, the state lives in Postgres. Workflows are few, one per user at a time, and resumable from their saved steps. A durable worker stays a §8 open decision.

## Landing page redesign: the 3D instrument

| Package | Version | Type | Why |
|---|---|---|---|
| `three` | 0.188 | runtime | Draws the instrument in the landing page's hero (`pages/landing/instrument/`). Its own build chunk (139 kB gzip), downloaded only by the landing page, after the poster and fonts, and never with reduced motion |
| `@types/three` | 0.188 | dev | Its types |

- **Rejected: React Three Fiber and drei.** There is one object, driven by one store and one drawing loop. They would add weight and a second way of rendering for no gain.
- **Rejected: an animation library (GSAP, Motion).** The scroll moment is a pure function of scroll position (`flight.ts`).

## Session 5.6: Accounts

- **`argon2-cffi` 25.1** (MIT), the one new dependency: Argon2id password hashing, the first choice of RFC 9106 and OWASP. Python's standard library has `scrypt` but no Argon2, and leaves salt storage, encoding and upgrades to us; bcrypt cuts passwords at 72 bytes and needs little memory, which helps attackers with GPUs. It brings `argon2-cffi-bindings`, `cffi` and `pycparser`.
- **Not added:** a JWT library (sessions are random tokens in the database), an auth framework or provider, `email-validator` (a pattern catches typing mistakes; only a sent message proves an address), a CSRF package (an `Origin` check is 20 lines), Redis (one process counts attempts in memory).

## Session 5.11: Free hosting

- **Vercel, Render, Neon** (free plans), chosen by the user. Supabase was the alternative to Neon: its free projects stop after a quiet week and must be restarted by hand. Hugging Face Spaces reportedly needs a paid plan for this kind of app now.

| Package | Version | Type | Why |
|---|---|---|---|
| `onnxruntime` | 1.32 | runtime | Runs the same embedding model without PyTorch, in a third of the memory (ARCHITECTURE §6.9). MIT. PyMuPDF installed it already |
| `tokenizers` | 1.0 | runtime | Splits text into the model's tokens. Used before through sentence-transformers. Apache-2.0 |
| `huggingface-hub` | 2.8 | runtime | Downloads the model's files at a pinned revision. Needed by tokenizers anyway. Apache-2.0 |
| `numpy` | 2.5 | runtime | Was installed indirectly; Axiom's own code imports it. BSD |

- **Removed: `sentence-transformers`**, and with it PyTorch, transformers, scipy and scikit-learn. The backend's environment is 301 MB.
- **Files in PostgreSQL, not object storage** (S3, R2): one service fewer to create, secure and back up. Move them when 1 GB is not enough.
