# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

NEXA — team-work app (Spanish UI, cyberpunk-minimal aesthetic): demo login, groups ("salas"), WebRTC voice/video calls with screen share, per-group kanban planner + calendar, room chat with attachments, and a GitHub-backed IDE. Code comments and docs are written in Spanish; keep that convention.

## Commands

### Backend (FastAPI, port 8000)

```bash
cd backend
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/uvicorn app.main:app --reload --port 8000
```

Run against throwaway SQLite instead of MySQL/Postgres:

```bash
DATABASE_URL=sqlite:////tmp/nexa-dev.db backend/.venv/bin/python -m uvicorn app.main:app --port 8000 --app-dir backend
```

### Frontend (Next.js 16 / React 19 / Tailwind v4, port 3000)

```bash
cd frontend
npm install
npm run dev      # dev server
npm run build    # production build
npm run lint     # eslint
```

### Docker (frontend + backend + Postgres)

```bash
docker compose up -d --build   # http://localhost:3000; backend also on :8000 (for the desktop app)
docker compose down            # -v also wipes pgdata/uploads volumes
scripts/docker-up.sh --build   # compose up + host-side mDNS announce (for desktop discovery from other LAN machines)
scripts/anunciar-mdns.sh       # just the announce, if the stack is already up
```

The desktop app's "Buscar en mi red" also probes `localhost:8000/api/health` directly (`probeLocalServer` in `desktop/main.js`), so a dockerized backend on the same machine is found with no announce at all.

Compose specifics: the backend has no DB-retry logic, so `depends_on: db: condition: service_healthy` is required; `MDNS_ENABLED=0` because the container's mDNS can't work (bridge networks drop multicast and the container would advertise its internal IP) — hence the host-side announce script above; `BACKEND_URL=http://backend:8000` is a **build ARG** of `frontend/Dockerfile` because `output: "standalone"` serializes rewrites at build time (rebuild the frontend image if it changes). Uploads persist in the `uploads` volume at `/app/uploads`.

### Escritorio (Electron, `desktop/`)

```bash
cd desktop
npm install            # NEXA_API_URL opcional (.env): sin ella el login pide el servidor
npm start              # exporta el frontend y abre la app
npm run dist           # instalador en desktop/release/
```

There are no automated tests in this repo.

`.claude/launch.json` defines preview configs: `nexa-frontend`, `nexa-backend`, `nexa-backend-sqlite`. (Note: `nexa-backend` uses a Windows `Scripts/python.exe` path; on macOS use `nexa-backend-sqlite` or run uvicorn manually.)

Demo login: `demo@nexa.dev` / `demo1234` (also `luis@`, `ana@`, `dana@nexa.dev`, same password) — seeded on backend startup along with the `daily-sync` group.

## Architecture

Two independent apps; the frontend **proxies** the backend so one origin serves everything:

- `frontend/next.config.ts` rewrites `/api/*` and `/ws/*` → `http://127.0.0.1:8000` (override with `BACKEND_URL`). This makes a single `ngrok http 3000` tunnel serve app + API + WebRTC signaling. The web branch also sets `output: "standalone"` for the Docker image (unused by `next dev`; the `DESKTOP=1` export branch is separate).
- `frontend/lib/api.ts` therefore uses same-origin URLs by default; `NEXT_PUBLIC_API_URL` switches to a direct backend (production on Vercel). In the desktop app the backend URL is not embedded: the login shows a "Servidor de tu equipo" field (localStorage `nexa_server`), and `apiBase()` resolves it per request. `assetUrl()` must wrap any backend-served file path (`/api/avatars/…`, `/api/files/…`) so it works in both modes.

### Backend (`backend/app/`)

- `main.py` — app assembly; on startup (lifespan): `create_all` → `run_light_migrations` → `seed`.
- **No Alembic.** `create_all` never alters existing tables, so new columns are added by hand in `migrate.py` (`NEW_COLUMNS` dict, MySQL+Postgres-compatible SQL). When adding a column to an existing table, add it to both `models.py` and `NEW_COLUMNS`.
- `config.py` — env via `backend/.env`. DB engine is MySQL by default (`DB_ENGINE=mysql|postgres`, database `appdb`); a full `DATABASE_URL` (Railway/Render style) takes priority and gets its driver normalized (`postgresql+psycopg`, `mysql+pymysql`). Also GitHub OAuth creds (`GITHUB_CLIENT_ID`/`SECRET`), upload dirs and size limits.
- `models.py` — tables: `users`, `github_accounts`, `groups_` (note the trailing underscore — `groups` is reserved in MySQL 8), `group_members`, `tasks`, `chat_messages`.
- `auth.py` + `routers/auth.py` — JWT (HS256, passlib/bcrypt).
- `routers/` — auth, users (avatars), groups, tasks (planner), chat (+ `files_router` for attachments), github (OAuth + repo API via `services/github_api.py`).
- `signaling.py` — WebRTC signaling at `WS /ws/call/{group_id}`. Rooms are **in-memory** (`group_id -> {user_id: Participant}`); the joining client receives the peer list and creates an offer toward each existing peer (avoids glare); the server only relays offer/answer/ice-candidate to `target`. Media is P2P mesh with Google STUN (no TURN yet).
- File storage (avatars + chat attachments) goes through `storage.py`: `STORAGE_BACKEND=local` (default, `backend/uploads/`) or `s3` (private bucket; serving endpoints respond with 307 redirects to presigned URLs). DB always stores the same relative URLs (`/api/avatars/…`, `/api/files/…`) regardless of backend — never store absolute/presigned URLs. Avatars are served by `users.avatars_router`, chat files by `chat.files_router` (no auth; unguessable uuid names are the security model).

### Frontend (`frontend/`)

- Routes in `app/`: `login`, `register`, and the authed shell under `app/app/` (`calls/[groupId]`, `planner`, `calendar`, `ide`, `profile`) with a sidebar layout.
- Auth state is client-side: JWT in localStorage (`nexa_token`), user in `nexa_user`; `lib/auth.ts` broadcasts a `nexa:user-updated` CustomEvent so mounted `useSession()` hooks refresh without reload.
- Calls: `hooks/useVoiceCall.ts` holds the WebRTC/WS logic; `contexts/CallContext.tsx` mounts it at layout level so an active call survives navigation between sections (only `leaveCall()` disconnects). UI in `components/` (ParticipantTile, ShareStage, ActiveCallBar…).
- Planner/calendar share the same per-group `tasks` data (`lib/planner.ts`, `lib/dates.ts`): kanban columns Pendiente · En progreso · En prueba · Terminado with persisted ordering; the calendar draws each task as a bar from `start_date` to `end_date` colored by its column.
- IDE (`components/ide/`, `lib/github.ts`): Monaco editor + react-arborist file tree over the GitHub API through the backend's OAuth'd endpoints (repo picker, commit, pull-conflict handling).

### Escritorio (`desktop/`)

Electron empaqueta **solo el frontend**; el backend es remoto. `DESKTOP=1` en
`frontend/next.config.ts` cambia la config a `output: "export"` + `trailingSlash`
(sitio estático, sin el proxy `/api` · `/ws`), y `desktop/scripts/export-frontend.mjs`
embebe `NEXT_PUBLIC_API_URL` desde `NEXA_API_URL`.

`desktop/main.js` sirve ese export desde el protocolo propio **`app://nexa`**
(registrado `standard` + `secure`: `file://` no daría origen real para
`localStorage` ni contexto seguro para WebRTC), y aporta lo que Electron no trae
de serie: `setPermissionRequestHandler` (mic/cámara solo para `app://nexa`) y
`setDisplayMediaRequestHandler` — sin este último `getDisplayMedia` no funciona;
en macOS usa el selector del sistema y en Windows/Linux `desktop/picker.html`.

Consecuencias en el código compartido:

- **No puede haber rutas dinámicas**: los ids no son prerenderizables, por eso la
  sala es `app/app/calls/room/page.tsx` con `?g=<id>` y no `[groupId]`.
- Todo componente con `useSearchParams` necesita un límite de `<Suspense>` para
  que el export prerenderice (la sala y `ActiveCallBar` en `app/app/layout.tsx`).
- Los enlaces para compartir usan `shareUrl()` de `lib/api.ts`
  (`NEXT_PUBLIC_WEB_URL`), porque `window.location.origin` sería `app://nexa`.
- El OAuth de GitHub vuelve por el deep link `nexa://auth` (`callbackOrigin()` en
  `lib/github.ts`, `DESKTOP_ORIGIN` en `backend/app/routers/github.py`), y
  `"app://nexa"` está en `EXTRA_ORIGINS` del CORS (`backend/app/main.py`).
