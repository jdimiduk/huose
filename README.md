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
By default only this machine can connect; `HOST=0.0.0.0 ./run.sh --prod` makes it reachable from
other devices on the network.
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

## Deploying to a home server

Huose is meant for a trusted local network: there is no login, so anyone who can reach it can use
it. Don't expose it to the internet.

On the server (Linux):

1. **Install the tools**:
   - [uv](https://docs.astral.sh/uv/): `curl -LsSf https://astral.sh/uv/install.sh | sh`
   - Node.js 22.12 or newer with npm, e.g. `sudo apt install nodejs npm` if your distribution's
     version is recent enough, or from [nodejs.org](https://nodejs.org/).
2. **Get the code** into `~/huose`:

   ```sh
   git clone git@github.com:jdimiduk/huose.git ~/huose
   ```

   For a private repository, the server first needs GitHub access: an SSH key on your account, or
   a read-only deploy key for this repository.
3. **Optional: bring existing data.** Copy `huose.db` from the old machine into `~/huose/` before
   the first start, e.g. `scp old-machine:path/to/huose/huose.db ~/huose/`. It is migrated to the
   current version automatically.
4. **Try it**: `cd ~/huose && HOST=0.0.0.0 ./run.sh --prod`, then open the printed
   `http://<server-ip>:8000` from another device. Stop it with Ctrl-C.
5. **Run it as a service** so it starts at boot and restarts after a crash:

   ```sh
   mkdir -p ~/.config/systemd/user
   cp ~/huose/deploy/huose.service ~/.config/systemd/user/
   systemctl --user daemon-reload
   systemctl --user enable --now huose
   sudo loginctl enable-linger "$USER"     # keep running while you're logged out
   journalctl --user -u huose -f           # follow the logs
   ```

   The service expects the checkout at `~/huose` and `uv`/`npm` on the `PATH` it sets. Edit
   `~/.config/systemd/user/huose.service` if yours differ (e.g. Node installed with nvm).
6. **Firewall:** if one is active, allow port 8000 from the LAN, e.g.
   `sudo ufw allow from 192.168.0.0/16 to any port 8000 proto tcp`. Adjust the range to your network.

**Updating:** `cd ~/huose && git pull && systemctl --user restart huose`. Each start reinstalls
dependencies if needed, migrates the database and rebuilds the web app.

**Backups:** all data is in `~/huose/huose.db`. Copy it while the service is stopped, or use
`sqlite3 ~/huose/huose.db ".backup huose-backup.db"` while it runs.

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
