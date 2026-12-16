# backend/

The Axiom API server: **Python 3.14 + FastAPI**, run by **uvicorn**, managed with **uv**. Data layer: **SQLAlchemy 2.1** (sync) over **psycopg 3**, migrations with **Alembic**, database **PostgreSQL 16 + pgvector** (see `../scripts/db.ps1`).

```bash
cp .env.example .env              # first time: APP_ENV, CORS_ORIGINS, DATABASE_URL
uv sync                           # create .venv and install locked dependencies
uv run alembic upgrade head       # apply migrations (database must be running)
uv run uvicorn app.main:app --reload --port 8000
uv run pytest                     # tests (DB tests skip if Postgres isn't running)
```

| File | Role |
|---|---|
| `app/main.py` | Entry point: `create_app()` builds the app (settings, CORS, routers) |
| `app/config.py` | `Settings`: typed, validated config from environment variables and `.env`; `DATABASE_URL` is a `SecretStr` |
| `app/db.py` | `engine` (connection pool), `SessionLocal`, `Base` (ORM base + naming convention), `get_db` dependency |
| `app/routers/health.py` | `GET /api/health` (liveness), `GET /api/health/db` (database + pgvector) |
| `migrations/` | Alembic environment and versioned migrations (`versions/`) |
| `alembic.ini` | Alembic logging config only. The database URL comes from settings, never from this file |
| `tests/` | `test_health.py` (health, CORS), `test_db.py` (settings, sessions, DB health) |

Migration workflow: `uv run alembic revision --autogenerate -m "..."` → **review the file** → `uv run alembic upgrade head` → commit it with the model change. Details are in [`../docs/ARCHITECTURE.md`](../docs/ARCHITECTURE.md) §5.3.
