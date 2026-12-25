# backend/

The Axiom API server: **Python 3.14 + FastAPI**, run by **uvicorn**, managed with **uv**. Data layer: **SQLAlchemy 2.1** (sync) over **psycopg 3**, migrations with **Alembic**, database **PostgreSQL 16 + pgvector** (see `../scripts/db.ps1`). All endpoints live under **`/api/v1`**.

```bash
cp .env.example .env              # first time: APP_ENV, CORS_ORIGINS, DATABASE_URL
uv sync                           # create .venv and install locked dependencies
uv run alembic upgrade head       # apply migrations (database must be running)
uv run uvicorn app.main:app --reload --port 8000
uv run pytest                     # tests (DB tests use their own axiom_test database; they skip if Postgres isn't running)
```

## Layout

```
app/
  main.py               create_app(): settings → CORS → api_router
  core/config.py        Settings: typed, validated config from env / .env (DATABASE_URL is a SecretStr)
  db/base.py            Base: declarative base + constraint naming convention
  db/session.py         engine (connection pool), SessionLocal, get_db dependency
  models/               ORM classes = tables (none yet); import new ones in models/__init__.py
  schemas/              Pydantic request/response models = the API contract
  services/             Business logic; takes a Session, knows nothing about HTTP
  api/router.py         api_router: mounts every route module under /api/v1
  api/deps.py           DbSession, SettingsDep dependency aliases
  api/routes/           One router per area (health.py today)
migrations/             Alembic environment + versions/
tests/                  Mirrors app/: api/, services/, test_config.py, test_db_session.py; conftest.py, fakes.py
```

**Rule:** imports flow downward only, `api → services → models → db → core`.

## Endpoints

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/v1/health` | Liveness (never touches the database) |
| GET | `/api/v1/health/db` | Database readiness + PostgreSQL/pgvector versions; 503 if unreachable |
| GET | `/docs`, `/api/v1/openapi.json` | Interactive docs and schema (disabled in production) |

## Adding a module

Model → migration → schema → service → route → register in `api/router.py` → tests. See [`../docs/ARCHITECTURE.md`](../docs/ARCHITECTURE.md) §4.3, and §6.3 for the migration workflow.
