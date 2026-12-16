# backend/

The Axiom API server: **Python 3.14 + FastAPI**, run by **uvicorn**, managed with **uv**. SQLAlchemy, Alembic and PostgreSQL + pgvector arrive with the database session.

```bash
cp .env.example .env   # first time: APP_ENV, CORS_ORIGINS
uv sync                # create .venv and install locked dependencies
uv run uvicorn app.main:app --reload --port 8000
uv run pytest          # tests
```

| File | Role |
|---|---|
| `app/main.py` | Entry point: `create_app()` builds the app (settings, CORS, routers) |
| `app/config.py` | `Settings`: typed, validated config from environment variables and `.env` |
| `app/routers/health.py` | `GET /api/health` |
| `tests/test_health.py` | Health endpoint and CORS behaviour |

Endpoints: `GET /api/health` · interactive docs at `/docs` (disabled in production).

See [`../docs/ARCHITECTURE.md`](../docs/ARCHITECTURE.md) for the layering and data flow.
