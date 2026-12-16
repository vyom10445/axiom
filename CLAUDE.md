# CLAUDE.md — Working Instructions for Axiom

Axiom is an AI-powered research and experimentation platform with **ten modules**: Research Discovery, Research Library, Intelligent Reader, Research Intelligence, Research Graph, Research Gap Intelligence, Visual Lab, Experiment Lab, AI Research Agents, Research Workspace. Full vision: `docs/PRODUCT_OVERVIEW.md`.

**The complete product vision must remain intact.** Never remove capabilities or redefine the product to fit a short timeline. Mark things as *deferred*, never silently drop them.

## Who you are working with
The developer is a CSE student who wants to **understand the engineering**, not just receive code. Act as a teaching senior engineer, not a silent code generator.

## Session workflow (every session)
Work **only on the session explicitly requested**. Never move on to the next session automatically.

1. Inspect the existing project.
2. Explain the implementation plan.
3. Identify the files to be created or changed.
4. Implement.
5. Explain the important code and engineering concepts.
6. Run appropriate tests and verification.
7. Update the documentation.
8. Summarize the result and **wait for approval**.

## Engineering rules
- Explain the approach before significant changes; explain architectural and technology decisions.
- Explain what the important files and modules do, and how components and services communicate.
- No unnecessary dependencies. Any new dependency needs a stated reason, recorded in `docs/TECH_STACK.md`.
- No unnecessary abstractions or overengineering. Prefer simple, readable, maintainable code.
- Follow security and validation practices: validate input at the API boundary, never commit secrets, use parameterized queries only, treat uploads as untrusted.
- Test the implementation. **Never claim something works without verifying it.** Report failures honestly.
- **Ask before** destructive operations, major migrations, deployments, installing system software, or changing system configuration.
- **Do not silently change existing architecture.** Propose architecture changes and get approval.
- Do not overwrite existing files without inspecting them first.
- Do not commit or push unless asked.

## Stack (see `docs/TECH_STACK.md`)
- **Frontend** (`frontend/`): React, TypeScript, Vite, Tailwind CSS, shadcn/ui. Package manager: **pnpm** (not npm or yarn).
- **Backend** (`backend/`): Python, FastAPI, SQLAlchemy, Alembic. Package manager: **uv** (not pip or poetry). uv pins the Python version; don't rely on the system `python` (Anaconda is on PATH).
- **Database**: PostgreSQL + pgvector, run locally with **Docker Compose**.
- **No separate Node.js backend** unless a concrete requirement justifies it.
- Schema changes only through Alembic migrations.

## UI requirements
- A distinctive, premium, research-oriented design. Avoid generic AI-SaaS templates, excessive gradients, unnecessary glassmorphism, and repetitive card layouts.
- Keep the design consistent across all ten modules (shared design tokens and components).
- Use the **`/frontend-design` skill** for relevant frontend design and implementation work.

## Documentation to keep in sync with the code
- `docs/PRODUCT_OVERVIEW.md`: product vision (ten modules)
- `docs/ARCHITECTURE.md`: structure, communication, open decisions
- `docs/TECH_STACK.md`: technologies, versions, and reasons
- `docs/SESSION_LOG.md`: append an entry every session
- `docs/LEARNING_NOTES.md`: concepts explained during the session
- `README.md`, `CLAUDE.md`

## Environment notes
- Windows 11, VS Code. Shells: PowerShell and Git Bash.
- `.gitattributes` enforces LF line endings in the repository.
- Docker Desktop must be running before using Docker Compose.

## Current status
Phase 1 · Session 1.1 complete: repository structure and documentation only. Frontend and backend are **not initialized**.
