"""Derive attendance_sessions from attendance_events.

Sessions are never authored — they are recomputed from the append-only event
log, so a late-syncing offline device just changes the answer, it never
corrupts it. Recomputing the same day twice must give the same row.

All arithmetic in whole minutes, never floats (§8).
"""

import uuid
from datetime import date as date_type
from datetime import datetime, time, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import (
    AttendanceEvent,
    AttendanceSession,
    Direction,
    SessionStatus,
    Site,
    Subject,
    SyncState,
    Tenant,
)
from app.policy import effective_config


async def local_timezone(
    session: AsyncSession, tenant_id: uuid.UUID, site_id: uuid.UUID | None
) -> ZoneInfo:
    """Site timezone wins over tenant's — a tenant can run sites in two zones."""
    if site_id is not None:
        tz = await session.scalar(select(Site.timezone).where(Site.id == site_id))
        if tz:
            return ZoneInfo(tz)
    tz = await session.scalar(select(Tenant.timezone).where(Tenant.id == tenant_id))
    return ZoneInfo(tz or "UTC")


def _day_bounds(day: date_type, tz: ZoneInfo) -> tuple[datetime, datetime]:
    """The UTC half-open range [start, end) covering one local calendar day."""
    start = datetime.combine(day, time.min, tzinfo=tz)
    return start, start + timedelta(days=1)


def _pair_minutes(events: list[AttendanceEvent]) -> int:
    """Sum IN→OUT spans. A trailing unmatched IN contributes nothing — the
    person has not left yet, and guessing an exit time would invent data."""
    total = timedelta()
    open_in: datetime | None = None
    for e in events:
        if e.direction is Direction.IN:
            if open_in is None:  # consecutive INs: keep the first, ignore repeats
                open_in = e.effective_time
        elif e.direction is Direction.OUT and open_in is not None:
            total += e.effective_time - open_in
            open_in = None
    return int(total.total_seconds() // 60)


def _classify(
    total_minutes: int, first_in: datetime | None, tz: ZoneInfo, config: dict
) -> SessionStatus:
    """Precedence: OVERTIME > HALF_DAY > LATE > PRESENT.

    Overtime outranks lateness on purpose — someone who came late and still
    worked a long day is an overtime case for payroll, not a discipline case.
    """
    shifts = config.get("shifts") or []
    shift = shifts[0] if shifts else {}
    overtime_after = shift.get("overtime_after_min")
    half_day_after = shift.get("half_day_after_min")

    if overtime_after is not None and total_minutes >= overtime_after:
        return SessionStatus.OVERTIME
    if half_day_after is not None and total_minutes < half_day_after:
        return SessionStatus.HALF_DAY
    if first_in is not None and shift.get("start"):
        grace = int(config.get("grace_period_min", 0))
        h, m = (int(x) for x in shift["start"].split(":"))
        cutoff = first_in.astimezone(tz).replace(
            hour=h, minute=m, second=0, microsecond=0
        ) + timedelta(minutes=grace)
        if first_in.astimezone(tz) > cutoff:
            return SessionStatus.LATE
    return SessionStatus.PRESENT


async def recompute_day(
    session: AsyncSession, subject: Subject, day: date_type
) -> AttendanceSession | None:
    """Recompute one subject's session for one local calendar day.

    Returns None when the day has no events at all — an absence nobody
    recorded is not the same as a recorded absence, and materialising a row
    for every subject × every day is how this table gets to a billion rows.
    """
    tz = await local_timezone(session, subject.tenant_id, subject.site_id)
    start, end = _day_bounds(day, tz)

    events = list(
        await session.scalars(
            select(AttendanceEvent)
            .where(
                AttendanceEvent.tenant_id == subject.tenant_id,
                AttendanceEvent.subject_id == subject.id,
                AttendanceEvent.effective_time >= start,
                AttendanceEvent.effective_time < end,
                AttendanceEvent.sync_state != SyncState.CONFLICT,  # losers don't count
            )
            .order_by(AttendanceEvent.effective_time)
        )
    )
    if not events:
        return None

    config = await effective_config(session, subject.tenant_id, subject.site_id)
    punches = [e for e in events if e.direction in (Direction.IN, Direction.OUT)]
    first_in = next((e.effective_time for e in punches if e.direction is Direction.IN), None)
    last_out = next(
        (e.effective_time for e in reversed(punches) if e.direction is Direction.OUT), None
    )
    total_minutes = _pair_minutes(punches)

    if punches:
        status = _classify(total_minutes, first_in, tz, config)
    else:
        # roster-marked day: a single PRESENT/ABSENT/LEAVE event, no punches.
        # Last one wins — a later correction event supersedes an earlier mark.
        marked = events[-1].direction
        status = SessionStatus.PRESENT if marked is Direction.PRESENT else SessionStatus.ABSENT

    values = {
        "id": uuid.uuid4(),
        "tenant_id": subject.tenant_id,
        "site_id": subject.site_id,
        "subject_id": subject.id,
        "date": day,
        "first_in": first_in,
        "last_out": last_out,
        "total_minutes": total_minutes,
        "status": status,
    }
    stmt = (
        pg_insert(AttendanceSession)
        .values(**values)
        .on_conflict_do_update(
            index_elements=["subject_id", "date"],
            set_={
                k: values[k]
                for k in ("site_id", "first_in", "last_out", "total_minutes", "status")
            },
        )
        .returning(AttendanceSession)
    )
    return await session.scalar(stmt)


async def recompute_for_events(
    session: AsyncSession, events: list[AttendanceEvent]
) -> list[AttendanceSession]:
    """Recompute every (subject, local day) touched by these events.

    Called after ingest so the derived table is never stale. Days are keyed by
    the subject's local calendar, not UTC — a 23:30 IST punch belongs to that
    day, not tomorrow.
    """
    subjects: dict[uuid.UUID, Subject] = {}
    touched: set[tuple[uuid.UUID, date_type]] = set()

    for e in events:
        subject = subjects.get(e.subject_id)
        if subject is None:
            subject = await session.get(Subject, e.subject_id)
            if subject is None:
                continue
            subjects[e.subject_id] = subject
        tz = await local_timezone(session, subject.tenant_id, subject.site_id)
        touched.add((subject.id, e.effective_time.astimezone(tz).date()))

    out = []
    for subject_id, day in sorted(touched, key=lambda t: (str(t[0]), t[1])):
        row = await recompute_day(session, subjects[subject_id], day)
        if row is not None:
            out.append(row)
    return out
