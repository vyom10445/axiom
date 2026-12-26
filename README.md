# Axiom

**An AI-powered research and experimentation platform.** Discover literature, read it deeply, map a field, find open problems, visualize ideas, run experiments, and delegate multi-step research to AI agents, all in one connected workspace.

> **Status:** Phase 5 · Session 5.11. What is ready and what isn't: [docs/LAUNCH_READINESS.md](docs/LAUNCH_READINESS.md). The application shell and dashboard are built: the "Instrument" design system (dark by default, light optional), stage-grouped navigation, a Ctrl/⌘ K command palette, an interactive research map of the ten modules, and a page for every module with its empty state and planned capabilities. Backend (FastAPI, versioned `/api/v1`) and database foundation (PostgreSQL 16 + pgvector, SQLAlchemy, Alembic) are set up and verified. The first data models exist (users, research workspaces, papers, and the workspace ↔ paper link; see `docs/ARCHITECTURE.md` §6.4), a workspace CRUD API at `/api/v1/workspaces` (§4.4; try it at <http://localhost:8000/docs>), and the **Research Workspace** page in the app (<http://localhost:5173/workspace>), where you can create, open, edit and delete workspaces; the dashboard lists your recent ones. The backend also accepts **PDF uploads** (`POST /api/v1/papers/upload`, validated and stored privately in `backend/storage/`) and serves them back to their owner (`GET /api/v1/papers/{id}/file`). After each upload, the text is extracted in the background (PyMuPDF): page text, plus title, abstract, authors, DOI and arXiv id where detectable, each marked with how confident the detection is (`GET /api/v1/papers/{id}`, `GET /api/v1/papers/{id}/text`, retry with `POST /api/v1/papers/{id}/extraction`). The **Research Library** page (<http://localhost:5173/library>) puts this in the app: drop or choose PDFs and watch each upload's progress and processing, browse your papers (filter by workspace), and open a paper to see its details (with where each came from and how confident the detection was), open the PDF, retry extraction or read the extracted text. You can also search your papers by title, authors, abstract, venue, DOI or arXiv ID, filter them by processing status and workspace, sort them by upload date or title, edit a paper's details, add it to or remove it from workspaces, and delete it (with its stored PDF). The **Intelligent Reader** (<http://localhost:5173/reader>, or **Read** on a paper's record) opens a paper's PDF inside Axiom: scroll through the pages, jump to a page number, zoom in and out or fit the page, select and copy text, and see the paper's details alongside; the page you're on is kept in the link (`?page=N`). Each extracted paper is also split into overlapping, section-aware passages ("chunks") ready for semantic search later, each with the pages it came from (`GET /api/v1/papers/{id}/chunks`; sizes set by `CHUNK_SIZE_TOKENS` / `CHUNK_OVERLAP_TOKENS`; rebuild with `uv run python -m app.commands.rechunk`). Each chunk is then turned into an embedding (a 384-number vector that captures its meaning) by a free local model, BAAI/bge-small-en-v1.5, on the CPU, and stored in PostgreSQL with pgvector, ready for semantic search. The model downloads once (~130 MB) on first use; status is on `GET /api/v1/papers/{id}`, and retry is `POST /api/v1/papers/{id}/embeddings`. **Semantic search** finds the passages closest in meaning to a question, in one paper, several papers, a workspace or your whole Library: `POST /api/v1/search` with `{"query": "...", "paper_ids": [...], "top_k": 8}` returns each passage's text, paper, pages and similarity score (cosine similarity; matches below `SEARCH_MIN_SIMILARITY`, 0.62 by default, are left out). It finds passages only; it doesn't write answers yet. The backend can also talk to a **language model**: Google's Gemini API on the free tier (`gemini-3.5-flash-lite` by default). Put your own free key from <https://aistudio.google.com/apikey> in `backend/.env` as `GEMINI_API_KEY` (never in git or the frontend), then check it with `uv run python -m app.commands.llm`. The free tier has small per-minute and daily limits, and Google may use free-tier prompts to improve its products, so don't send confidential text. You can **ask questions about a paper**: `POST /api/v1/papers/{id}/questions` with `{"question": "What are the limitations?"}` answers from that paper's own passages only, cites them as [1], [2]… and returns each one with its pages, and says so when the paper doesn't contain the answer. Each question uses one request of the free quota (none when nothing in the paper is related). Check the cited passages before relying on an answer: citations are checked to be real, but the claims aren't verified, and tables extracted from PDFs can be misread. In the Reader, the **Ask** button (beside the details button) opens a question panel. Each statement in an answer carries small citation numbers: select one to jump to that page of the PDF, and see the cited passage's text below the answer. Statements that cite nothing are marked "no source cited", and a number or quotation that isn't in its cited passage is flagged. A citation shows where the answer says something comes from, not proof that the passage supports it, so open the page to confirm. **Research Intelligence** (<http://localhost:5173/intelligence>, or **Analyze** on a paper's record) produces a structured analysis of a paper: its research problem, main contributions, objectives, methodology, models and techniques, datasets, evaluation metrics, key findings, limitations and future research directions. Each item cites the passages it comes from (select a page reference to read the passage, then open that page in the Reader). Items that are the AI's interpretation are marked as such, items that cite nothing aren't shown as findings, numbers missing from their cited passage are flagged, and an aspect the analyzed passages don't cover says "not found" instead of guessing. Analyses are stored (one per paper) and marked out of date when the paper is processed again. Each analysis uses one request of the free AI quota. Once two or more papers are analyzed, select 2 to 5 of them on <http://localhost:5173/intelligence> and choose **Compare**. The comparison covers their research objectives, methodology, models and architectures, datasets, evaluation metrics, results, limitations and contributions, as similarities, differences and conflicting findings. Each one cites a passage from every paper it involves: open its evidence to read those passages side by side, or go to their page in the Reader. A paper whose analysis found nothing for a dimension is shown as "not found", never as different. Comparisons are stored (one per set of papers) and use one request of the quota. **Research Discovery** (<http://localhost:5173/discovery>) finds papers outside your Library. It searches **OpenAlex** (about 480 million works from every field) or **arXiv** (preprints, each with a free PDF) by topic, title, author or keywords, sorted by best match, newest or (OpenAlex) most cited, 20 results a page. Each result shows what the source gives (title, authors, date, venue, citations, DOI or arXiv ID, abstract) and says so when something is missing, such as no abstract or no PDF listed. Papers already in your Library are marked. **Save details only** adds the record to your Library; **Save with PDF** also downloads the free PDF the source lists, then reads and indexes it like an upload. If the PDF can't be downloaded (a subscription page, not a PDF), the paper is saved without it and you're told why. The same paper is never saved twice, whichever source it came from. Both sources are free and need no key. OpenAlex's free daily budget (about 100 searches) is shared by everyone on your network; a free key from <https://openalex.org/settings/api> in `backend/.env` as `OPENALEX_API_KEY` gives you your own, larger one. **Research Gap Intelligence** (<http://localhost:5173/gaps>) looks for possible research gaps across 2 to 10 analyzed papers: choose a workspace (its analyzed papers are used, the others are listed as left out) or pick the papers yourself. It reports repeated limitations, underexplored directions, methodological weaknesses, conflicting findings and research opportunities. Each says why it was identified, cites the papers' passages (open them side by side, or go to the page in the Reader), and is labelled by how it is known: **stated by the papers**, a **pattern across papers**, or a **hypothesis**. These labels are checked against the papers' analyses, and research opportunities are always hypotheses. Claims that go beyond the papers ("has never been studied", "none of these papers…" citing only some of them) are flagged. A gap here means only that *these papers* don't address it, so each one links to Discovery to search the wider literature. Each paper's own stated limitations and future work are shown too. Finding gaps uses one request of the free AI quota; results can differ from run to run. The **Visual Lab** (<http://localhost:5173/visual-lab>) has five interactive explorations of core AI/ML ideas, computed in your browser from their equations: gradient descent on three loss surfaces (change the learning rate and momentum, drag the start, and watch it converge, zigzag or diverge), a small neural network's forward pass (change the inputs, the activation and any weight), self-attention (queries, keys, values, scaling and the causal mask), the Transformer's architecture (exact shapes and parameter counts, which match GPT-2's published 124M), and a RAG pipeline on a sample text or your own (chunking, TF-IDF vectors, retrieval and the assembled prompt). Every setting is kept in the link, so a view can be shared; Reset returns to the defaults. The toy numbers are labelled as such, and nothing is sent to a server. Once a paper is analyzed, its analysis page and its Reader panel (**Details**) suggest the visualizations that explain its methods, for example self-attention and the Transformer for "Attention Is All You Need". Each suggestion says why, quoting the sentence of the analysis it came from and what the visualization does and doesn't show. Suggestions use no AI quota, and a paper whose methods none of them covers gets none. The **Research Graph** (<http://localhost:5173/graph>) shows how your papers connect. It links them to their authors, the models, techniques, datasets and metrics their analyses name, OpenAlex's topics and concepts, and the papers they cite. Citations come from each PDF's own reference list (when it names the other paper's arXiv ID, DOI or full title) and from OpenAlex. **Look up papers** links papers to OpenAlex, one free request per paper, by DOI or arXiv ID. Select a node to see every link with its evidence: the analysis sentence, the reference-list entry, or OpenAlex's score. Zoom, pan, filter by kind, or show only one node's neighbourhood; open any paper in the Reader, the Library or its analysis. Papers are never linked just because they look alike. The **Experiment Lab** (<http://localhost:5173/experiment-lab>) keeps a record of your experiments: what you're testing (a hypothesis, the model or method, the dataset, the metrics it's judged by and which direction is better), linked to a paper or workspace. Record each run with its configuration (type the values, or paste them from a config file or command line), report its status as you go (planned, running, completed, failed, cancelled), and record its results: a final value per metric and, optionally, a curve pasted as `step,value` lines. **Compare runs** shows the parameters that differ, each metric's final values with the best recorded, and the curves side by side. A finished run's configuration and outcome are kept as recorded; to try something else, copy it into a new run. Those records are yours: their status and results are what you record. Axiom can also **run three predefined experiments** itself (gradient descent on a test function, logistic regression, a small neural network on two moons): choose **Run a template**, set its parameters within their bounds, and queue it. Runs are executed by a separate worker, which you start from `backend/` with `uv run python -m app.commands.worker` (it runs one at a time; Ctrl+C stops it). Each run gets its own process with a 60 s time limit, 60 s of CPU time and 512 MB, can't start other programs and sees none of Axiom's settings or keys. Its status (queued, running, completed, failed, cancelled), progress, log, environment and results are recorded, and you can cancel it or run it again with changes. A run that fails or times out says why and keeps no results. Axiom never runs code you write: arbitrary code needs a properly isolated environment, which isn't available on this setup (no Docker or virtualization). Execution works on Windows only for now. **AI Research Agents** (<http://localhost:5173/agents>) runs one coordinated research workflow. On a workspace's page, under **Research synthesis**, choose 2 to 5 of its papers and **Start the synthesis**. Axiom analyzes each paper (reusing current analyses), compares them, finds the limitations they share and possible gaps, then writes a short synthesis. You see each step's progress; if one fails (for example, the AI quota is used up), it says why, and **Resume** continues from there without repeating finished steps. Every sentence of the synthesis lists the statements it rests on: choose one to read the statement and the papers' passages behind it, and open their pages in the Reader. Sentences that cite nothing valid are set aside and never shown as findings. A run uses up to 3 AI requests plus one per paper not yet analyzed, fewer when current results are reused. There's no OCR yet. There is **no authentication yet**: in development every request acts as a local user, and in production these endpoints refuse with 501. Modules not yet built show honest empty states, not sample data.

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
├── backend/    Python + FastAPI + SQLAlchemy + Alembic (uv)
├── scripts/    db.ps1: manage the local PostgreSQL
└── docs/       Product overview, architecture, tech stack
```

## Prerequisites

- Node.js 24+ and pnpm
- uv (it uses the Python version pinned in `backend/.python-version`)
- Git
- Anaconda or Miniconda, used only to provide PostgreSQL 16 + pgvector in an isolated environment. One-time setup:
  ```bash
  conda create -n axiom-pg -c conda-forge --override-channels postgresql pgvector
  ```
  The project doesn't use Docker.

## Getting started

**1. Configure and start the database** (PowerShell, from the repo root):

```powershell
cp backend/.env.example backend/.env    # first time only. Then set a strong password in DATABASE_URL
.\scripts\db.ps1 init                    # first time only: creates .pgdata/, the role and the database, and starts it
.\scripts\db.ps1 start                   # on later days
```

**2. Backend** (terminal 1):

```bash
cd backend
uv sync                          # install dependencies into backend/.venv
uv run alembic upgrade head      # apply database migrations
uv run uvicorn app.main:app --reload --port 8000
```

Check <http://localhost:8000/api/v1/health> (API), <http://localhost:8000/api/v1/health/db> (database + pgvector) and <http://localhost:8000/api/v1/health/llm> (language-model configuration, for signed-in users; it never spends quota). Interactive API docs are at <http://localhost:8000/docs>.

**3. Frontend** (terminal 2):

```bash
cd frontend
cp .env.example .env        # first time only
pnpm install
pnpm dev
```

Open <http://localhost:5173>. You'll see the landing page; **Create account** makes a local account (12 or more characters for the password), offers four short setup steps you can skip, and opens the dashboard at `/app`, with a sidebar of all ten modules; the status block at the bottom of the sidebar should show the **API** and **Database** as connected.

## Common commands

| Where | Command | Does |
|---|---|---|
| `backend/` | `uv run pytest` | Run backend tests (database tests use their own `axiom_test` database, created on first run, and skip if Postgres isn't running) |
| `backend/` | `uv run alembic upgrade head` | Apply pending migrations |
| `backend/` | `uv run python -m app.commands.account set-password` | Set a new password for an account (asks for it, hidden) and sign out every browser |
| `backend/` | `uv run python -m app.commands.account claim` | Turn the local user from before accounts existed into a real account, keeping its records |
| `backend/` | `uv run python -m app.commands.llm` | Send one test prompt to the configured LLM (`"your prompt"`; `--list-models` lists the models your key can use, with no quota spent) |
| `backend/` | `uv run python -m app.commands.embed` | Generate missing embeddings (papers from before Session 3.3, failed runs, after re-chunking; `--dry-run`) |
| `backend/` | `uv run python -m app.commands.worker` | Run queued Experiment Lab templates, one at a time, in a limited child process (`--once`: what is queued now, then exit). Windows only |
| `backend/` | `uv run python -m app.commands.rechunk` | Rebuild text chunks (papers extracted before Session 3.2, or after changing chunk settings; `--dry-run`, `--all`) |
| `backend/` | `uv run alembic revision --autogenerate -m "..."` | Draft a migration from model changes (always review it) |
| repo root | `.\scripts\db.ps1 start` / `stop` / `status` / `psql` | Manage the local database |
| `frontend/` | `pnpm lint` | Lint with oxlint |
| `frontend/` | `pnpm test` | Unit tests of the Visual Lab's math, the visualization recommendations, the Research Graph's view and layout, and the Experiment Lab's parsing and comparisons (Node's built-in test runner) |
| `frontend/` | `pnpm test:e2e` | Browser tests in Edge: the main journeys, keyboard use, and every page against WCAG 2.2 AA rules. Start the database first; the rest (a test API with stand-ins for the AI, its own database, a production build) starts by itself. About 2 minutes. One file: `pnpm test:e2e keyboard`; step by step: add `--ui` |
| `frontend/` | `pnpm build` | Type-check (`tsc -b`) and build for production into `dist/` |

## Documentation

| File | Contents |
|---|---|
| [PRODUCT_OVERVIEW.md](docs/PRODUCT_OVERVIEW.md) | The ten-module product vision and principles |
| [ARCHITECTURE.md](docs/ARCHITECTURE.md) | System structure, communication, configuration, open decisions |
| [DEPLOYMENT.md](docs/DEPLOYMENT.md) | Putting Axiom online for free, step by step (Vercel, Render, Neon) |
| [LAUNCH_READINESS.md](docs/LAUNCH_READINESS.md) | The Phase 5 audit: status by module, launch blockers, recommended order |
| [TECH_STACK.md](docs/TECH_STACK.md) | Technologies, versions, and the reasons for each |

## Licence

Copyright (C) 2026 vyom10445. Axiom is free software under the [GNU Affero General Public License v3.0](LICENSE) (AGPL-3.0-only). You may use, change and share it. If you share a copy, or let others use a changed one over a network, you must offer them its source under the same licence. It comes with no warranty.

The libraries keep their own licences ([TECH_STACK.md](docs/TECH_STACK.md)). The papers people upload aren't covered: they belong to their authors.
