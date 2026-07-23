# Attendance Platform

Multi-tenant attendance platform. See [PROJECT_PLAN.md](PROJECT_PLAN.md).

## Local dev

```bash
docker compose up --build       # API on :8000, Postgres on :5432
curl localhost:8000/health      # {"status":"ok","db":"up"}
```

Interactive API docs: <http://localhost:8000/docs>

Migrations, lint and tests run inside the api container:

```bash
docker compose exec api alembic upgrade head
docker compose exec api ruff check .
docker compose exec api pytest
```

## First run

There is no API route that creates the first SUPER_ADMIN — if there were,
anyone could call it once on a fresh deploy.

```bash
docker compose exec api python -m app.bootstrap admin@example.com <password>
```

Then, as that user: create a tenant, create a TENANT_ADMIN inside it, and work
as that admin. SUPER_ADMIN manages tenants and cannot read their attendance
data.

```bash
TOKEN=$(curl -s localhost:8000/api/v1/auth/login \
  -H 'content-type: application/json' \
  -d '{"email":"admin@example.com","password":"<password>"}' | jq -r .access_token)

curl -s localhost:8000/api/v1/tenants -H "authorization: Bearer $TOKEN" \
  -H 'content-type: application/json' -d '{"name":"Sunrise Tuition","slug":"sunrise"}'
```

## Environment

| Variable | Default | Notes |
|---|---|---|
| `DATABASE_URL` | local compose Postgres | asyncpg driver |
| `JWT_SECRET` | `dev-secret-change-me` | **must** be set in any real deploy |
| `ACCESS_TOKEN_MINUTES` | `30` | |
| `REFRESH_TOKEN_DAYS` | `30` | |

## Layout

```
backend/app/models.py      every table from PROJECT_PLAN.md §4
backend/app/policy.py      policy resolution + the built-in default
backend/app/sessions.py    events -> attendance_sessions (derived, recomputable)
backend/app/routers/       auth, admin CRUD, policies, events + sync
backend/tests/             isolation, sync, sessions, policy
```
