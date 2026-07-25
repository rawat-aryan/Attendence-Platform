# How this project works

A guide for reading, debugging and changing the code. `PROJECT_PLAN.md` says what
we are building and why; this says how the pieces actually fit and where things
go wrong.

- [1. The one idea](#1-the-one-idea)
- [2. The map](#2-the-map)
- [3. The path of a single mark](#3-the-path-of-a-single-mark)
- [4. Invariants, and where each is enforced](#4-invariants-and-where-each-is-enforced)
- [5. The backend](#5-the-backend)
- [6. The web console](#6-the-web-console)
- [7. The Android app](#7-the-android-app)
- [8. Running it](#8-running-it)
- [9. Debugging recipes](#9-debugging-recipes)
- [10. Traps that have already bitten us](#10-traps-that-have-already-bitten-us)
- [11. Where the edges are](#11-where-the-edges-are)

---

## 1. The one idea

Every attendance system this codebase serves — a tuition class, a gym, a
warehouse, an event — is **the same event with different capture and policy
config**. A new client is a config row, never a fork.

Two consequences shape everything:

**`attendance_events` is an append-only log.** Nothing is ever updated or
deleted. A correction is a *new* event with `is_override = true`. That single
rule is what makes offline sync tractable (a device can replay anything safely)
and what makes the system auditable.

**`attendance_sessions` is derived, never authored.** "Meera was present for 6h
20m on the 25th" is not stored by a client — it is recomputed from the events.
A device that syncs three days late doesn't corrupt history; it just changes the
answer.

If you remember nothing else: **events are facts, sessions are opinions, and
opinions get recomputed.**

---

## 2. The map

```
backend/          FastAPI + Postgres. The only writer of record.
  app/models.py       every table in PROJECT_PLAN §4
  app/schemas.py      pydantic request/response shapes
  app/auth.py         JWT, argon2, the `require()` role guard
  app/policy.py       policy resolution + DEFAULT_POLICY
  app/sessions.py     events -> attendance_sessions
  app/bootstrap.py    makes the first SUPER_ADMIN / TENANT_ADMIN (no API route can)
  app/routers/        auth, admin (tenant/site/user/subject), policies, events+sync
  tests/              isolation, sync, sessions, policy, bootstrap, subjects

web/              React 18 + Vite + Tailwind v4 + shadcn/ui. Admin console.
  src/api.ts          typed fetch wrapper; token refresh on 401
  src/App.tsx         hash routing, sidebar shell; role picks the shell
  src/ui.tsx          shared primitives, wrapping shadcn
  src/marks.ts        the append-only rule, mirrored for the browser
  src/Capture.tsx     Take attendance
  src/Live.tsx        today's dashboard, polled
  src/People|Sites|Staff|Reports|Policy.tsx

mobile/           Kotlin Multiplatform. Android is the ship target.
  shared/           commonMain: domain + SQLDelight + Ktor, shared with iOS
    data/ApiClient.kt      every HTTP call
    data/Auth.kt           TokenStore + TokenSession (refresh-on-401)
    data/AttendanceStore.kt the single local DB handle
    data/SyncEngine.kt     pending events -> server
    data/RosterSync.kt     server people -> device
    domain/Roster.kt       RosterMarkRules (pure, tested)
  androidApp/       Compose UI, WorkManager, SharedPreferences

docs/             build_graph.py -> graph.json, viewed with graph.html
```

**`docs/graph.html`** renders the file-import graph. Regenerate after moving
code: `python3 docs/build_graph.py`. It covers backend Python and web TS only —
Kotlin is not in it (see §11).

---

## 3. The path of a single mark

This is the flow worth knowing by heart. Everything else is CRUD around it.

### On the phone (offline-capable — the real path)

1. A teacher taps **Present** in `ManualRosterCapture`.
2. `AttendanceStore.mark()` asks `RosterMarkRules.shouldRecord()` whether
   anything changed. Re-tapping the same state writes **nothing**.
3. If it changed, one row is inserted into the local SQLDelight `attendanceEvent`
   table with `syncState = PENDING`. If there was a prior mark, `isOverride =
   true`. The prior row is untouched.
4. The UI's live pending count updates — it is a SQLDelight `Flow`, which only
   fires for writes made through **the same driver instance**. This is why
   `Graph.store` is a singleton (§10).
5. `WorkManagerSyncScheduler` runs `SyncEngine.sync()` on reconnect.
6. `SyncEngine` batches every PENDING event to `POST /api/v1/sync/events`
   through `TokenSession.authed {}`, which attaches the access token and, on a
   401, refreshes once and retries.
7. The server responds per event: `accepted` or `conflicts`. The client marks
   each row `SYNCED` or `CONFLICT`. **It never deletes a loser.**

### On the server

8. `_ingest()` in `routers/events.py` loads the subject *scoped to the caller's
   tenant* (a foreign id is a 404, not a 403 — we don't confirm it exists).
9. If the event `id` already exists, that is a replay: return the stored row and
   do nothing. The client-generated UUID is the idempotency key.
10. `effective_time = min(device_time, server_time)`. The device clock is
    untrusted; a device running fast gets clamped, a device syncing late keeps
    its own time — which is the whole point of offline capture.
11. For `IN`/`OUT`, anything inside `duplicate_window_min` of an existing event
    is a conflict. **The earliest wins**; the rest are flagged `CONFLICT` and
    kept.
12. `recompute_for_events()` rebuilds that subject's `attendance_sessions` row
    for that local day, from scratch, from the events.

### On the web

13. `Live.tsx` polls `/sessions` and `/events` every 15s and shows the result.

### The browser shortcut

`Capture.tsx` posts straight to `POST /events` — same rules (`marks.ts` mirrors
`RosterMarkRules`), but **no local queue**. If the network is down, the mark is
not recorded. Offline capture is the phone's job, deliberately.

---

## 4. Invariants, and where each is enforced

Break one of these and the failure is usually silent, which is why they get a
list.

| Invariant | Enforced in |
|---|---|
| Events are append-only; corrections are new rows with `is_override` | `AttendanceStore.mark()`, `marks.ts`, `_ingest()`. `sync_state` is the *only* column ever written after insert. |
| Every endpoint filters on `tenant_id` | `auth.require()` + every query in `routers/`. `tests/test_isolation.py` proves it. |
| Sessions are derived, never written by a client | `sessions.py`; no route accepts a session body |
| Time in integer minutes, money in integer paise | `sessions.py` (`total_minutes`), `time.ts` formats only |
| All DB timestamps UTC; display in tenant/site tz | `sessions.local_timezone()`, `web/src/time.ts` |
| No client-specific branching | `policy.py` — add a config key, never `if tenant == …` |
| Never log tokens, PINs or PII | PINs are SHA-256'd in `PinHasher` before they reach storage |

**`require()` has no SUPER_ADMIN bypass, on purpose.** A SUPER_ADMIN has no
`tenant_id`; letting it through would run every query with `tenant_id IS NULL`
and quietly return nothing. It gets a read-only tenant list and that is all. To
act inside a tenant, sign in as that tenant's admin.

---

## 5. The backend

**Auth.** `POST /auth/login` → access (30 min) + refresh (30 days) JWT.
`/auth/me` returns the user, including `tenant_id` and `role` — both clients
depend on this to know who they are.

**Roles.** `SUPER_ADMIN` (platform, no tenant) → `TENANT_ADMIN` → `SITE_MANAGER`
→ `MARKER` → `VIEWER`. Who may do what is declared per route via
`require(*roles)`; read the decorator, not the docs.

**The first accounts cannot be made over the API** — a route that created the
first SUPER_ADMIN could be called by anyone on a fresh deploy. Use
`python -m app.bootstrap`.

**Policy.** `DEFAULT_POLICY` in `policy.py` is what a tenant with no explicit
policy behaves like. A site policy overrides the tenant's. Saving always writes a
**new version**; nothing is edited in place, so a device holding a stale cached
policy keeps working.

**Sessions.** `recompute` is idempotent — running it twice on the same day gives
the same row. If a report looks wrong, recomputing is always safe.

---

## 6. The web console

- **Routing is the URL hash**, handled by `useHash` in `App.tsx`. No router
  dependency and no SPA rewrite rule needed on whatever serves the build.
- **`api.ts` is the only place that talks HTTP.** On a 401 it refreshes once and
  retries; a second failure clears the tokens and fires `att:logout`, which
  `App.tsx` listens for to drop cached tenant data — so the next login never
  renders the previous user's rows.
- **`ui.tsx` is the seam.** Pages import `Card`, `Table`, `Button` from it; it
  wraps shadcn underneath. Restyle there, not in six pages.
- **Theme.** One CSS variable, `--brand-hue` in `index.css`, drives the whole
  palette via `oklch()`. The `.dark` class is set by an inline script in
  `index.html` *before first paint*, so there is no flash; `theme.ts` only
  handles user toggles.
- **`subject` in the API and DB is "People" on screen.** The schema word is
  deliberately generic and reads badly in a UI. One label to change if a client
  wants "Students" or "Members".

---

## 7. The Android app

**Build with Android Studio's bundled JDK.** The system JDK is too new for the
pinned Gradle:

```bash
JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home" ./gradlew …
```

**`Graph` is the DI container** and every singleton in it matters. The UI and the
background `SyncWorker` **must** share one `AttendanceStore`.

**Sessions.** `PrefsTokenStore` holds the token pair *and* the profile
(`tenantId`, `role`, `email`) from `/auth/me`. The tenant id is not cosmetic —
every local roster query keys on it, so the app is unusable without it. A
SUPER_ADMIN login is refused for exactly this reason.

**Two sync directions, deliberately separate:**
- `SyncEngine` pushes events **up**. They must never be lost.
- `RosterSync` pulls people **down**. Always safe to re-fetch.

Both go through `TokenSession`, so both inherit refresh-on-401.

**Roster sync-down uses insert-or-ignore + update, not UPSERT** — `minSdk 26`
ships SQLite 3.18, which predates `ON CONFLICT … DO UPDATE`. The `UPDATE`
deliberately omits `pinHash`, because PINs are device-local and a refresh must
never wipe one.

**PINs are device-local.** The server has no PIN column. A PIN set on one tablet
does not follow the person to another. `PinHasher` SHA-256s it before storage —
the PIN itself is never saved.

**Screens** are `Screen` enum + bottom nav in `MainActivity`. `People` is only
shown to `TENANT_ADMIN` / `SITE_MANAGER`, mirroring the backend's `ADMINS`.

---

## 8. Running it

```bash
# Backend + DB
docker compose up --build            # API :8000, Postgres :5432
curl localhost:8000/health           # {"status":"ok","db":"up"}

# Web console
cd web && npm install && npm run dev  # :5173, proxies /api to :8000
API_URL=http://localhost:8001 npm run dev   # point it somewhere else

# Android
cd mobile
JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home" \
  ./gradlew :androidApp:installDebug -PapiBaseUrl=http://10.0.2.2:8000
```

`10.0.2.2` is how the Android emulator reaches a server on the host. `localhost`
inside the emulator is the emulator.

First-run accounts: see README "First run". Then make a `MARKER` under **Staff**
in the web console — that is the mobile app login.

```bash
# Tests
docker compose exec api ruff check . && docker compose exec api pytest
cd web && npm run build && npm test
cd mobile && JAVA_HOME=… ./gradlew :shared:allTests
```

---

## 9. Debugging recipes

### "The mark isn't showing up in reports"

Work down the chain; each step tells you which half of the system to look in.

1. **Is the event in the DB?** `GET /api/v1/events?limit=20`. If not, it never
   left the device — check `sync_state` locally and whether the sync ran.
2. **Is it `CONFLICT`?** Then the server saw a duplicate inside
   `duplicate_window_min`. That is working as designed; the earliest won.
3. **Is the event there but the session wrong?** Recompute:
   `POST /api/v1/sessions/recompute?day=YYYY-MM-DD`. This is idempotent and
   always safe. If recomputing fixes it, something wrote events out of order —
   normal for a late-syncing device.
4. **Right day, wrong date?** `effective_time` is UTC; sessions are bucketed by
   *local* day using the site's timezone, falling back to the tenant's. A mark at
   01:00 IST is the previous UTC day.

### "Login fails"

- 401 from `/auth/login` → wrong credentials.
- Works in curl, fails in the app → check `apiBaseUrl`. From the emulator it must
  be `10.0.2.2`, not `localhost`.
- Logs in, then everything 403s → you signed in as a SUPER_ADMIN. It has no
  tenant. Use a TENANT_ADMIN.
- App shows "Can't reach the server" vs "Check your email and password" — those
  are deliberately different messages: transport failure vs. the server saying no.

### "The phone's roster is empty or stale"

1. Hit the refresh button in the app's top bar — it calls `RosterSync.pull()` and
   reports the count.
2. Empty after that → is the person **active**? Only active people appear on the
   Mark screen; deactivated ones show under People with a Restore action.
3. Still empty → the profile's `tenantId` is wrong or missing. Sign out and back
   in; that is what re-reads `/auth/me`.

### "An admin action returned 200 but changed nothing"

This has happened twice and is the signature failure of a PATCH with
`exclude_unset`: **a field missing from the body means "leave it alone"**. Check
what actually went over the wire before assuming the server is wrong. See §10.

### Useful one-liners

```bash
# What did the API actually receive?
docker compose logs -f api

# What is on the device right now?
adb logcat | grep -i attendance
adb shell uiautomator dump /sdcard/ui.xml && adb shell cat /sdcard/ui.xml
```

---

## 10. Traps that have already bitten us

Each of these cost real debugging time. They are in the code as comments too.

**kotlinx.serialization drops properties equal to their default.**
`SubjectInDto.isActive` defaults to `true`, so *reactivating* a person sent a
body with no `is_active` key — and the server's `exclude_unset` correctly read
that as "leave it alone" and returned a cheerful 200. Deactivating worked only
because `false` differs from the default. Fixed with `@EncodeDefault` on that one
property; a global `encodeDefaults = true` would have started sending
`site_id: null` on every PATCH and wiped fields nobody touched. Pinned by
`SubjectInDtoTest`.

**base-ui's `Menu.GroupLabel` throws outside a `Menu.Group`** — and because it
renders inside the popup, the throw unmounted the *entire* menu. The trigger
looked dead. `DropdownMenuLabel` now owns its own Group.

**This web app is React 18; shadcn assumes 19.** A plain function component
silently drops the ref base-ui's `render` prop hands it. `components/ui/button.tsx`
is wrapped in `forwardRef` for this reason. Any new shadcn component that receives
a ref needs the same.

**SQLDelight targets SQLite 3.18** because `minSdk` is 26. No `ON CONFLICT … DO
UPDATE`. Use insert-or-ignore plus update.

**One `AttendanceStore` per process.** SQLDelight only notifies query listeners
for writes made through the same driver. Two instances means the UI silently
stops reacting to background syncs.

**The dev API container bind-mounts whichever checkout started it.** If you are
working in a git worktree, `docker compose up` from the main checkout serves
*main's* backend — your branch's changes are invisible, and schema-dependent
features no-op. Run a second container against your worktree and point Vite at
it with `API_URL=`.

**Restarting Vite does not log you out.** Tokens live in `localStorage`. It also
severs HMR, so an open tab keeps running pre-edit modules — hard-reload after a
server restart or you will debug a bug you already fixed.

**`adb shell input text` breaks on spaces.** "Ayesha Khan" arrives as "Ayesha".
Not an app bug.

---

## 11. Where the edges are

Known-incomplete, deliberately. Don't mistake these for bugs.

- **Web capture is online-only.** No local queue. Offline is the phone's job.
- **PINs do not follow a person between devices.** The designed home is the
  `enrollments` table (PROJECT_PLAN §4, `method=PIN`, `template_hash`); not built.
- **No tenant switcher.** `tenant_id` is fixed on the user row and baked into the
  JWT. Switching means logging in as a different tenant's admin.
- **No staff deactivation or role change.** People can be deactivated; users
  cannot.
- **The policy editor is a JSON textarea, on purpose.** The blob is open-ended;
  a form would silently drop keys it did not know about, which is how a device
  ends up on a policy missing its geofence.
- **`docs/graph.json` covers backend + web only.** Kotlin is excluded because
  Kotlin resolves same-package symbols without an import statement, so a
  regex-built graph of `mobile/` would be confidently wrong rather than merely
  incomplete.
- **If a background sync's token refresh fails and clears the session**, the open
  UI does not navigate to login until the next launch or a manual sign-out.
- **iOS targets compile but have never been run.**
- **Phase 4 (QR / NFC / geofence / kiosk) and Phase 5 (face) are not started.**
