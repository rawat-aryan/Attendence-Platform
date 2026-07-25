# Attendance Platform

Multi-tenant attendance platform.

- [PROJECT_PLAN.md](PROJECT_PLAN.md) — what we're building and why
- [docs/HOW-IT-WORKS.md](docs/HOW-IT-WORKS.md) — how the pieces fit, the path of
  a single mark, debugging recipes, and the traps that have already bitten us.
  **Start here if something is broken.**
- `docs/graph.html` — file-import graph; rebuild with `python3 docs/build_graph.py`

Layout:

- `backend/` — FastAPI + Postgres API (Phase 1)
- `web/` — React admin dashboard (Phase 2)
- `mobile/` — Kotlin Multiplatform, Android first (Phase 3)

## Run it

Two processes: the API in Docker, the web admin via Vite.

```bash
docker compose up --build       # API on :8000, Postgres on :5432
curl localhost:8000/health      # {"status":"ok","db":"up"}
```

```bash
cd web
npm install
npm run dev                     # admin on :5173
```

Vite proxies `/api` to `localhost:8000`, so the browser stays same-origin and
the API needs no CORS middleware. Point it elsewhere with `API_URL=… npm run dev`.

Interactive API docs: <http://localhost:8000/docs>

## First run

You need two accounts, and neither can be created over the API — a route that
made the first SUPER_ADMIN could be called by anyone on a fresh deploy, and
`POST /users` requires an existing TENANT_ADMIN, so a new tenant has nobody who
can create its first one. Both are made from the host instead.

**1. The platform operator.**

```bash
docker compose exec api python -m app.bootstrap admin@example.com hunter2xx
```

**2. A tenant.** Only the SUPER_ADMIN can do this, and it is the only thing it
does — it cannot read any tenant's attendance data.

```bash
TOKEN=$(curl -s localhost:8000/api/v1/auth/login \
  -H 'content-type: application/json' \
  -d '{"email":"admin@example.com","password":"hunter2xx"}' \
  | python3 -c 'import sys,json;print(json.load(sys.stdin)["access_token"])')

curl -s localhost:8000/api/v1/tenants -H "authorization: Bearer $TOKEN" \
  -H 'content-type: application/json' \
  -d '{"name":"Bright Tuition","slug":"bright-tuition","timezone":"Asia/Kolkata"}'
```

**3. That tenant's first admin.** This is the login for the web dashboard.

```bash
docker compose exec api python -m app.bootstrap principal@bright.co hunter2xx \
  --tenant bright-tuition
```

Now sign in at <http://localhost:5173> as `principal@bright.co`. Signing in as
the SUPER_ADMIN instead gives only a read-only tenant list — it has no
`tenant_id`, so every tenant-scoped page would 403.

Re-running `bootstrap` with an existing email changes nothing; it will not
reset that user's password.

## Tests and lint

Backend, inside the api container:

```bash
docker compose exec api alembic upgrade head
docker compose exec api ruff check .
docker compose exec api pytest
```

Web, from `web/`:

```bash
npm test          # node --test, no test framework installed
npm run build     # tsc --noEmit, then the production build
```

## Environment

| Variable | Default | Notes |
|---|---|---|
| `DATABASE_URL` | local compose Postgres | asyncpg driver |
| `JWT_SECRET` | `dev-secret-change-me` | **must** be set in any real deploy |
| `ACCESS_TOKEN_MINUTES` | `30` | |
| `REFRESH_TOKEN_DAYS` | `30` | |
| `API_URL` | `http://localhost:8000` | dev-only; where Vite proxies `/api` |

## Layout

```
backend/app/models.py      every table from PROJECT_PLAN.md §4
backend/app/policy.py      policy resolution + the built-in default
backend/app/sessions.py    events -> attendance_sessions (derived, recomputable)
backend/app/bootstrap.py   the first SUPER_ADMIN / TENANT_ADMIN; no API route can
backend/app/routers/       auth, admin CRUD, policies, events + sync
backend/tests/             isolation, sync, sessions, policy, bootstrap

web/src/api.ts             typed fetch wrapper, token refresh on 401
web/src/App.tsx            hash routing + sidebar shell; role picks the shell
web/src/ui.tsx             shared primitives over shadcn/ui
web/src/theme.ts           light/dark toggle (initial class set in index.html)
web/src/Live.tsx           today's sessions and recent events, polled
web/src/Capture.tsx        take attendance from the browser (online only)
web/src/marks.ts           append-only correction rule, mirrors RosterMarkRules
web/src/People.tsx         people CRUD + bulk CSV import
web/src/Sites.tsx          sites CRUD
web/src/Staff.tsx          login accounts; make a MARKER for the mobile app
web/src/Reports.tsx        date-range report, CSV/XLSX export
web/src/Policy.tsx         policy JSON editor + version history
web/src/csv.ts             RFC 4180 parser for the importer (has tests)

mobile/shared/.../RosterSync.kt     pulls /subjects down to the device
mobile/androidApp/.../ManagePeople.kt  admin-only people screen
mobile/androidApp/.../Theme.kt      brand colours, light and dark
```

`subjects` in the API and DB is **People** on screen — the schema word is
deliberately generic (gym member, student, worker) and reads badly in a UI.
Change it in `People.tsx` and the nav label if a client wants "Students".

## The mobile app

`/mobile` is a KMP project; Android is the ship target. Build with Android
Studio's bundled JDK — the system JDK is too new for the pinned Gradle:

```bash
cd mobile
JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home" \
  ./gradlew :androidApp:installDebug -PapiBaseUrl=http://10.0.2.2:8000
```

`10.0.2.2` is how the emulator reaches a backend on the host. Sign in with a
staff account — make one under **Staff** in the web console. A `MARKER` gets
Mark and PIN pad; a `TENANT_ADMIN` or `SITE_MANAGER` also gets **People**.

The roster syncs down from `GET /subjects` on sign-in, once per launch, and from
the refresh button. Self-service PINs are **device-local**: the server has no PIN
column, so a PIN set on one tablet does not follow the person to another. Roster
refreshes preserve them.

## What is not built yet

- No tenant switcher. `tenant_id` is fixed on the user row and baked into the
  JWT, so switching means logging in as a different tenant's admin.
- Web marking is **online only**. `Take attendance` posts each tap straight to
  `POST /events`; there is no local queue, so a dropped connection means the
  mark is not recorded. Offline capture is what the mobile app is for.
- The policy editor edits the config as JSON, not as a form — the blob is
  deliberately open-ended, and a form would silently drop keys it did not know.
- No staff deactivation or role change; people can be deactivated, users cannot.
- Server-side PIN enrollment (the `enrollments` table in PROJECT_PLAN §4) — see
  the device-local caveat above.
- Phase 4: QR, NFC, geofence, kiosk mode.
