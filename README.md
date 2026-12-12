# Huose

Schedule recurring and one-off tasks, and see what needs doing.

- **Backend:** FastAPI + SQLAlchemy (SQLite) in `src/huose/`. REST API under `/api`, with interactive
  docs at `/docs`. A background job inside the server creates tasks from schedules and moves them
  through `scheduled → active → late`.
- **Frontend:** React + Tailwind (Vite) in `frontend/`.

## Quick start

```sh
./run.sh            # installs deps, migrates the DB, starts API + web UI → http://localhost:5173
./run.sh --prod     # builds the UI and serves everything from the API → http://localhost:8000
```

Requires `uv` and `npm`. Change ports with `API_PORT=… WEB_PORT=… ./run.sh`. Ctrl-C stops everything.
The manual steps are below.

## Development

Backend (port 8000):

```sh
uv sync
uv run alembic upgrade head          # creates ./huose.db
uv run uvicorn huose.main:app --reload
```

Frontend (port 5173, proxies `/api` to the backend):

```sh
cd frontend
npm install
npm run dev
```

Open http://localhost:5173. The first visit asks you to create an admin user.

There is no login yet: the "Acting as" menu in the header picks the current user. Admins can add
users and assign tasks to anyone; members create tasks only for themselves. These rules are only
applied in the web page so far, not by the API.

## Production-style run

```sh
cd frontend && npm run build && cd ..
uv run uvicorn huose.main:app
```

When `frontend/dist` exists, the backend serves the app at http://localhost:8000.

## Tests

```sh
uv run pytest && uv run ruff check .
cd frontend && npm run typecheck && npm test
```

## Configuration

Environment variables (or a `.env` file):

| Variable | Default |
|---|---|
| `HUOSE_DATABASE_URL` | `sqlite:///./huose.db` |
| `HUOSE_SCHEDULER_ENABLED` | `true` |
| `HUOSE_SCHEDULER_INTERVAL_SECONDS` | `60` |
| `HUOSE_GENERATION_LOOKAHEAD` | `PT24H` (how far ahead tasks are created) |
| `HUOSE_MAX_BACKFILL_PER_SCHEDULE` | `100` (missed occurrences recreated after downtime) |
| `HUOSE_FRONTEND_DIST` | `frontend/dist` |
