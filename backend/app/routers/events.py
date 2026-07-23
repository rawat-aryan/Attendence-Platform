"""Event ingest and sync.

Two doors into the same function: `/events` for an online single mark,
`/sync/events` for a batch a device captured offline. Both are idempotent on
the client-generated event `id`, so a client that retries a half-failed sync
can never double-count anyone (§4, §6).
"""

import uuid
from datetime import UTC, datetime, timedelta
from datetime import date as date_type

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import require
from app.db import get_session
from app.models import (
    AttendanceEvent,
    AttendanceSession,
    Direction,
    Role,
    Subject,
    SyncState,
    User,
)
from app.policy import effective_config, effective_policy
from app.routers.admin import load_subject
from app.schemas import EventIn, EventOut, SessionOut, SyncConflict, SyncIn, SyncOut
from app.sessions import recompute_day, recompute_for_events

router = APIRouter(prefix="/api/v1", tags=["events"])

MARKERS = (Role.TENANT_ADMIN, Role.SITE_MANAGER, Role.MARKER)


async def _ingest(
    session: AsyncSession, body: EventIn, user: User
) -> tuple[AttendanceEvent, SyncConflict | None]:
    """Insert one event. Returns (stored_event, conflict_or_None).

    The event is always stored — the log is append-only, so even a duplicate
    is recorded, just flagged. Nothing is ever silently dropped (§2.4).
    """
    subject = await load_subject(session, body.subject_id, user.tenant_id)

    existing = await session.get(AttendanceEvent, body.id)
    if existing is not None:
        if existing.tenant_id != user.tenant_id:
            # a guessed/copied id must not hand back another tenant's event
            raise HTTPException(status.HTTP_409_CONFLICT, "Event id already used")
        return existing, None  # replay: same id, already stored, nothing to do

    server_time = datetime.now(UTC)
    device_time = body.device_time
    if device_time.tzinfo is None:
        device_time = device_time.replace(tzinfo=UTC)
    # The device clock is untrusted (§2.5). An event cannot have happened after
    # the server heard about it, so a device running fast gets clamped; a device
    # running slow or syncing days late keeps its own time, which is the point
    # of offline capture.
    effective_time = min(device_time, server_time)

    config = await effective_config(session, user.tenant_id, subject.site_id)
    window = timedelta(minutes=int(config.get("duplicate_window_min", 0)))

    conflict: SyncConflict | None = None
    sync_state = SyncState.SYNCED
    if window and body.direction in (Direction.IN, Direction.OUT):
        near = list(
            await session.scalars(
                select(AttendanceEvent)
                .where(
                    AttendanceEvent.subject_id == subject.id,
                    AttendanceEvent.direction == body.direction,
                    AttendanceEvent.sync_state != SyncState.CONFLICT,
                    AttendanceEvent.effective_time >= effective_time - window,
                    AttendanceEvent.effective_time <= effective_time + window,
                )
                .order_by(AttendanceEvent.effective_time)
            )
        )
        if near:
            # Server keeps the earliest; the rest are losers (§6).
            earliest = near[0]
            if earliest.effective_time <= effective_time:
                sync_state = SyncState.CONFLICT
                conflict = SyncConflict(
                    id=body.id,
                    reason=f"duplicate within {config.get('duplicate_window_min')} min",
                    server_event=EventOut.model_validate(earliest),
                )
            else:
                # incoming is earlier — it wins, previously-stored dupes lose.
                # sync_state is the one column ever written after insert.
                for loser in near:
                    loser.sync_state = SyncState.CONFLICT

    values = body.model_dump()
    values.update(
        tenant_id=user.tenant_id,
        site_id=body.site_id or subject.site_id,
        device_time=device_time,
        server_time=server_time,
        effective_time=effective_time,
        sync_state=sync_state,
    )
    stored = await session.scalar(
        pg_insert(AttendanceEvent)
        .values(**values)
        .on_conflict_do_nothing(index_elements=["id"])
        .returning(AttendanceEvent)
    )
    if stored is None:  # lost an insert race with a concurrent retry — same row wins
        stored = await session.get(AttendanceEvent, body.id)
    return stored, conflict


@router.post("/events", response_model=EventOut, status_code=201)
async def create_event(
    body: EventIn,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(require(*MARKERS)),
):
    stored, _ = await _ingest(session, body, user)
    await recompute_for_events(session, [stored])
    await session.commit()
    return stored


@router.post("/sync/events", response_model=SyncOut)
async def sync_events(
    body: SyncIn,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(require(*MARKERS)),
):
    accepted: list[uuid.UUID] = []
    conflicts: list[SyncConflict] = []
    stored_events: list[AttendanceEvent] = []

    for event in body.events:
        stored, conflict = await _ingest(session, event, user)
        stored_events.append(stored)
        # accepted means "durably stored", including the ones flagged CONFLICT —
        # the client can stop resending them either way. It marks them, and does
        # not delete them (§6).
        accepted.append(stored.id)
        if conflict is not None:
            conflicts.append(conflict)

    await recompute_for_events(session, stored_events)

    # Piggyback a policy update when the device is behind (§6).
    policy_update = None
    current = await effective_policy(session, user.tenant_id)
    if current is not None and (
        body.policy_version is None or body.policy_version < current.version
    ):
        policy_update = current

    await session.commit()
    return SyncOut(accepted=accepted, conflicts=conflicts, policy_update=policy_update)


@router.get("/events", response_model=list[EventOut])
async def list_events(
    subject_id: uuid.UUID | None = None,
    limit: int = Query(default=100, le=1000),
    session: AsyncSession = Depends(get_session),
    user: User = Depends(require(*MARKERS, Role.VIEWER)),
):
    query = select(AttendanceEvent).where(AttendanceEvent.tenant_id == user.tenant_id)
    if subject_id is not None:
        query = query.where(AttendanceEvent.subject_id == subject_id)
    return list(
        await session.scalars(query.order_by(AttendanceEvent.effective_time.desc()).limit(limit))
    )


@router.post("/sessions/recompute", response_model=list[SessionOut])
async def recompute_sessions(
    day: date_type,
    subject_id: uuid.UUID | None = None,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(require(Role.TENANT_ADMIN, Role.SITE_MANAGER)),
):
    """The session computation job, exposed as an endpoint.

    Sessions are recomputed automatically on ingest; this is the manual rerun
    for after a policy change, since shift times and thresholds are what turn
    the same events into a different status.
    """
    subjects = (
        [await load_subject(session, subject_id, user.tenant_id)]
        if subject_id is not None
        else list(
            await session.scalars(select(Subject).where(Subject.tenant_id == user.tenant_id))
        )
    )
    rows = [await recompute_day(session, s, day) for s in subjects]
    await session.commit()
    return [r for r in rows if r is not None]


@router.get("/sessions", response_model=list[SessionOut])
async def list_sessions(
    subject_id: uuid.UUID | None = None,
    date_from: date_type | None = None,
    date_to: date_type | None = None,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(require(*MARKERS, Role.VIEWER)),
):
    query = select(AttendanceSession).where(AttendanceSession.tenant_id == user.tenant_id)
    if subject_id is not None:
        query = query.where(AttendanceSession.subject_id == subject_id)
    if date_from:
        query = query.where(AttendanceSession.date >= date_from)
    if date_to:
        query = query.where(AttendanceSession.date <= date_to)
    return list(await session.scalars(query.order_by(AttendanceSession.date.desc())))
