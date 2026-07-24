# Attendance Platform

Multi-tenant attendance platform. Read `PROJECT_PLAN.md` before any work.

## Structure
- /backend  — FastAPI + Postgres
- /mobile   — KMP + Compose Multiplatform
- /web      — React + Vite + shadcn
- /docs     — architecture decisions

## Absolute rules
- `attendance_events` is append-only. Corrections are new events with
  `is_override=true`. Never UPDATE or DELETE an event row.
- Every endpoint is tenant-scoped. Missing `tenant_id` filter = security bug.
- No client-specific branching. Behaviour differences go in policy config.
- Never log biometric templates, tokens, or PII.
- Time in integer minutes, money in integer paise. No floats.
- All timestamps UTC in DB.

## Commands
- `docker compose up`        — full local stack
- `make test`                — backend tests
- `make migrate m="msg"`     — new Alembic migration
- `./gradlew :androidApp:assembleDebug`

## Conventions
Ask before adding a dependency not listed in PROJECT_PLAN.md §3.
Write tests alongside code, not after.