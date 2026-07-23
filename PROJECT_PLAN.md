# Attendance Platform — Development Plan

> Plan document for Claude Code. Read this fully before writing any code.
> Work phase by phase. Do not skip ahead. Ask before deviating from the schema.

---

## 1. What we are building

A **multi-tenant attendance platform**, not a single attendance app.

The same codebase must serve a gym (self check-in via face), a tuition class
(teacher marks a roster), a warehouse (worker punches with a card or
fingerprint), a construction site (supervisor marks with geofence + photo),
and an event (staff scan QR badges).

**The core design principle:** every one of those is the same event with
different capture and policy config. A new client is a config row, never a
fork of the codebase. If you find yourself writing `if (client == "gym")`,
stop — that belongs in policy config.

---

## 2. Non-negotiable constraints

1. **Offline-first.** Attendance must be markable with zero network and sync
   later. This is not a v2 feature — retrofitting it is a rewrite.
2. **Every capture method needs a fallback.** Biometrics fail constantly
   (wet hands, worn ridges, low light, masks). Every method must degrade to
   PIN or supervisor override, and every override is logged as an auditable
   exception.
3. **Biometric templates never leave the device** unless the tenant
   explicitly opts in. Store embeddings, not images. Encrypted at rest.
4. **Server is the arbiter of truth for policy; device is the arbiter of
   truth for events it captured.** Sync resolves conflicts, never silently
   drops events.
5. **All timestamps stored UTC.** Display in tenant-local timezone.
   Device clock is untrusted — record both `device_time` and `server_time`.

---

## 3. Tech stack

### Backend
- Python 3.12, **FastAPI**, async throughout
- **PostgreSQL 16** + SQLAlchemy 2.x async + Alembic migrations
- Pydantic v2 for all request/response models
- JWT auth (access + refresh), argon2 password hashing
- Redis for rate limiting and idempotency keys
- pytest + httpx for tests

### Mobile — Kotlin Multiplatform
- **KMP + Compose Multiplatform.** Android is the ship target; iOS structure
  in place from day one but not shipped until a client needs it.
- **Important:** biometrics, camera, and secure storage are `expect`/`actual`
  per platform. Do not attempt a shared implementation of these.
- SQLDelight for local DB (KMP-compatible; Room is Android-only)
- Ktor client for networking
- WorkManager (Android) / BGTaskScheduler (iOS) for sync — behind a shared
  `SyncScheduler` interface
- Adaptive layouts: phone, tablet, and kiosk are the same app with
  `WindowSizeClass` breakpoints

### Web
- React 18 + Vite + TypeScript
- shadcn/ui + Tailwind
- TanStack Query for server state, TanStack Table for data grids
- Admin dashboard, reports, tenant config, payroll export

### Deployment
- Docker Compose for local dev
- Single API serving all clients

---

## 4. Data model

This is the heart of the system. Get it right before anything else.

### Core tables

```
tenants
  id, name, slug, timezone, created_at, plan, is_active

sites
  id, tenant_id, name, timezone, geofence_lat, geofence_lng,
  geofence_radius_m, is_active

users                      -- anyone who logs in (admin, teacher, supervisor)
  id, tenant_id, email, phone, password_hash, role, is_active
  role: SUPER_ADMIN | TENANT_ADMIN | SITE_MANAGER | MARKER | VIEWER

subjects                   -- anyone whose attendance is tracked
  id, tenant_id, site_id, user_id (nullable), external_ref, display_name,
  phone, is_active, valid_from, valid_until, metadata_json
  -- user_id links the rare subject who also logs in (teacher who is marked)
  -- "subject" deliberately generic: gym member, student, worker, staff
  -- valid_until powers membership-expiry gating

subject_groups             -- class, shift, department, batch
  id, tenant_id, site_id, name, type

subject_group_members
  subject_id, group_id, joined_at, left_at

enrollments                -- biometric/credential registration
  id, subject_id, method, template_ref, template_hash,
  enrolled_at, enrolled_by, device_id, is_active
  -- template_ref points to on-device encrypted storage, NOT a server blob

attendance_events          -- append-only, never updated
  id (uuid, client-generated)
  tenant_id, site_id, subject_id
  direction                -- IN | OUT | PRESENT | ABSENT | LEAVE
  device_time, server_time, effective_time
  capture_method           -- FACE | FINGERPRINT | QR | NFC | MANUAL | GEO | PIN | RFID
  actor_id                 -- who marked it; == subject_id means self-marked
  confidence               -- 0..1 for biometric, null otherwise
  evidence_ref             -- optional photo/audit blob reference
  lat, lng, accuracy_m
  device_id
  is_override, override_reason
  sync_state               -- PENDING | SYNCED | CONFLICT
  created_at

attendance_sessions        -- derived IN/OUT pairs, recomputed not authored
  id, tenant_id, site_id, subject_id, date, first_in, last_out,
  total_minutes,
  status                   -- PRESENT | LATE | HALF_DAY | ABSENT | OVERTIME
  computed_at
  -- tenant_id/site_id denormalised from subject so every report query
  -- filters on tenant_id directly, never via a join (see §8)
  -- unique (subject_id, date)

policies                   -- per tenant, optionally overridden per site
  id, tenant_id, site_id (nullable), config_json, version, effective_from

devices
  id, tenant_id, site_id, name, platform, mode, last_seen_at,
  is_kiosk, is_active, push_token

audit_log
  id, tenant_id, actor_id, action, entity_type, entity_id,
  before_json, after_json, ip, created_at
```

### Key decisions baked in

- `attendance_events` is **append-only**. Corrections are new events with
  `is_override = true`, never mutations. This is what makes the system
  auditable and what makes offline sync tractable.
- Event `id` is a **client-generated UUID** — this is the idempotency key.
  Replayed syncs are safe by construction.
- `attendance_sessions` is derived. It can always be recomputed from events.
  Never write to it directly from a client.
- `subjects` and `users` are separate tables. A gym member never logs in;
  a teacher does. Some people are both (link via optional `user_id`).

### Policy config contract

```json
{
  "version": 1,
  "capture_methods": ["FACE", "PIN"],
  "fallback_method": "PIN",
  "mode": "SELF",
  "requires_out_punch": true,
  "allow_offline": true,
  "geofence": { "enforce": true, "radius_m": 100 },
  "require_photo_evidence": false,
  "duplicate_window_min": 5,
  "grace_period_min": 10,
  "shifts": [
    { "name": "Morning", "start": "09:00", "end": "18:00",
      "half_day_after_min": 240, "overtime_after_min": 540 }
  ],
  "face": { "match_threshold": 0.62, "require_liveness": true },
  "notifications": {
    "on_absent": ["SMS"],
    "on_late": [],
    "recipients": "GUARDIAN"
  },
  "membership_gate": { "enforce": true, "grace_days": 3 }
}
```

Ship one binary. Client behaviour is this blob, fetched at login and cached
locally with its `version`. Devices must work on a stale policy offline.

---

## 5. Capture strategy abstraction

```kotlin
interface CaptureStrategy {
    val method: CaptureMethod
    fun isAvailable(caps: DeviceCapabilities): Boolean
    suspend fun capture(ctx: CaptureContext): CaptureResult
}

sealed class CaptureResult {
    data class Success(val subjectId: String, val confidence: Float?) : CaptureResult()
    data class Failed(val reason: FailureReason) : CaptureResult()
    object Cancelled : CaptureResult()
}
```

Implementations, in build order:
`ManualRosterCapture` → `PinCapture` → `QrCapture` → `GeoSelfieCapture` →
`NfcCapture` → `FaceCapture` → `ExternalFingerprintCapture`

Adding a client's odd requirement = one new class. Nothing else changes.

**Face recognition (Phase 5, not before):** MobileFaceNet or ArcFace
embeddings via TFLite, on-device, cosine similarity against locally stored
templates. Liveness check (blink or head-turn) is mandatory — without it a
printed photo defeats the system on day one.

**Fingerprint:** Android `BiometricPrompt` authenticates the *device owner*
only — it cannot identify one person among many. Multi-user identification
requires an external USB-OTG scanner (Mantra MFS100, Startek) with the
vendor SDK. Treat as a separate, later, paid integration.

---

## 6. Sync protocol

```
POST /api/v1/sync/events
  body: { events: [...], device_id, policy_version }
  response: { accepted: [ids], conflicts: [{id, reason, server_event}],
              policy_update: {...} | null }
```

Rules:
- Client sends batches of pending events; server responds per-event
- Idempotent on event `id` — resend is always safe
- Conflict = duplicate within `duplicate_window_min`. Server keeps the
  earliest, returns the loser as `CONFLICT`. Client marks it, does not delete.
- Server piggybacks policy updates on sync responses
- Exponential backoff, jittered; never sync-loop on a permanent failure

---

## 7. Build phases

### Phase 0 — Foundation
- Repo structure: `/backend`, `/mobile`, `/web`, `/docs`, `docker-compose.yml`
- Backend skeleton, health endpoint, Postgres up, Alembic initialised
- CI: lint + test on push
- **Deliverable:** `docker compose up` gives a working API and DB

### Phase 1 — Core domain
- All migrations for the tables in §4
- Tenant/site/user/subject CRUD, JWT auth, RBAC middleware
- Policy CRUD with versioning
- `POST /events` and `/sync/events` with idempotency
- Session computation job (events → `attendance_sessions`)
- **Deliverable:** full API with tests; attendance markable via curl

### Phase 2 — Web admin
- Login, tenant switcher
- Subject management, bulk CSV import
- Live attendance view, date-range reports, CSV/XLSX export
- Policy editor
- **Deliverable:** a tuition class could be run entirely from the web app

### Phase 3 — Mobile core (Android first)
- KMP project set up, `shared` module with domain + SQLDelight + Ktor
- `androidApp` with Compose Multiplatform UI
- Offline-first: local write → queue → sync
- `ManualRosterCapture` and `PinCapture`
- Adaptive layout for phone and tablet
- **Deliverable:** teacher marks a class fully offline, syncs on reconnect

### Phase 4 — QR, NFC, geofence
- Rotating QR display (web) + scanner (mobile) — rotate every 30s so a
  screenshot is useless
- NFC card read
- Geofence enforcement + optional selfie evidence
- Kiosk mode: screen pinning, auto-return to capture screen, no nav bar
- **Deliverable:** office, event, and warehouse scenarios all work

### Phase 5 — Face recognition
- On-device TFLite embedding + enrollment flow
- Encrypted template storage, liveness check
- Match tuning, confidence threshold in policy
- Mandatory PIN fallback path
- **Deliverable:** gym self-check-in

### Phase 6 — Hardening
- Rate limiting, audit log surfaced in UI
- Notifications (SMS/push) on absent/late
- Payroll export formats
- Load test: 500 concurrent check-ins
- iOS target build (if a client needs it)

---

## 8. Rules for Claude Code

- **Do not skip Phase 1.** Every later phase depends on the event schema
  being correct. Changing it later means data migration across offline
  devices, which is the worst possible time to change it.
- Write tests alongside code, not after. Sync and policy logic especially.
- Never log biometric templates, tokens, or PII.
- All money and time arithmetic in integers (minutes, paise) — never floats.
- Every endpoint is tenant-scoped. A missing `tenant_id` filter is a
  security bug, not a bug — write a test that proves cross-tenant isolation.
- Ask before adding a dependency that isn't in §3.
- Prefer boring, obvious code. This system will be maintained by someone
  reading it at 2am when attendance is broken and 400 people are queued
  at a gym door.

---

## 9. Open questions to resolve before Phase 5

- Which external fingerprint scanner(s) must be supported, if any?
- Does any client need existing RFID/biometric terminal integration?
- DPDP Act: biometric data is sensitive personal data. Written consent flow
  and retention policy must be in the contract before face rollout.
- Self-hosted deployment required by any client, or SaaS only?
