"""Session derivation. These are the numbers that become someone's pay, so
the arithmetic gets tested directly rather than through the API."""

import uuid
from datetime import UTC, date, datetime, timedelta
from zoneinfo import ZoneInfo

from app.models import AttendanceEvent, Direction, Role, SessionStatus, SyncState
from app.policy import DEFAULT_POLICY
from app.sessions import _classify, _pair_minutes, recompute_day
from tests.conftest import make_subject, make_tenant, make_user

# no module-level `clean` fixture here: half these tests are plain sync
# functions over pure arithmetic and must not drag a DB fixture in


def _event(direction, hhmm, day=date(2026, 3, 2), tz=UTC):
    h, m = (int(x) for x in hhmm.split(":"))
    return AttendanceEvent(
        direction=direction, effective_time=datetime(day.year, day.month, day.day, h, m, tzinfo=tz)
    )


# --- pure arithmetic ----------------------------------------------------


def test_pairs_in_and_out():
    events = [_event(Direction.IN, "09:00"), _event(Direction.OUT, "17:30")]
    assert _pair_minutes(events) == 510


def test_multiple_pairs_sum():
    events = [
        _event(Direction.IN, "09:00"),
        _event(Direction.OUT, "12:00"),
        _event(Direction.IN, "13:00"),
        _event(Direction.OUT, "17:00"),
    ]
    assert _pair_minutes(events) == 180 + 240


def test_unmatched_trailing_in_contributes_nothing():
    """Someone still inside the building has worked an unknown amount, not a
    guessed one."""
    assert _pair_minutes([_event(Direction.IN, "09:00")]) == 0


def test_repeated_in_keeps_the_first():
    events = [
        _event(Direction.IN, "09:00"),
        _event(Direction.IN, "09:03"),
        _event(Direction.OUT, "17:00"),
    ]
    assert _pair_minutes(events) == 480


def test_orphan_out_is_ignored():
    assert _pair_minutes([_event(Direction.OUT, "17:00")]) == 0


def test_minutes_are_whole_numbers():
    events = [_event(Direction.IN, "09:00"), _event(Direction.OUT, "09:01")]
    minutes = _pair_minutes(events)
    assert isinstance(minutes, int) and minutes == 1


# --- classification -----------------------------------------------------

TZ = ZoneInfo("UTC")
NINE = datetime(2026, 3, 2, 9, 0, tzinfo=UTC)


def test_on_time_full_day_is_present():
    assert _classify(480, NINE, TZ, DEFAULT_POLICY) is SessionStatus.PRESENT


def test_short_day_is_half_day():
    assert _classify(120, NINE, TZ, DEFAULT_POLICY) is SessionStatus.HALF_DAY


def test_long_day_is_overtime():
    assert _classify(600, NINE, TZ, DEFAULT_POLICY) is SessionStatus.OVERTIME


def test_arriving_after_grace_is_late():
    late_in = NINE + timedelta(minutes=25)  # grace is 10
    assert _classify(480, late_in, TZ, DEFAULT_POLICY) is SessionStatus.LATE


def test_arriving_inside_grace_is_not_late():
    assert _classify(480, NINE + timedelta(minutes=9), TZ, DEFAULT_POLICY) is SessionStatus.PRESENT


def test_overtime_outranks_late():
    """Late but worked a long day is a payroll case, not a discipline case."""
    late_in = NINE + timedelta(minutes=60)
    assert _classify(600, late_in, TZ, DEFAULT_POLICY) is SessionStatus.OVERTIME


# --- end to end against the DB ------------------------------------------


async def test_recompute_is_idempotent(clean, session):
    tenant = await make_tenant(session, "school", timezone="Asia/Kolkata")
    await make_user(session, tenant, "t@school.test", Role.TENANT_ADMIN)
    subject = await make_subject(session, tenant, "Student")

    ist = ZoneInfo("Asia/Kolkata")
    day = date(2026, 3, 2)
    for direction, hhmm in (("IN", "09:05"), ("OUT", "17:10")):
        session.add(
            AttendanceEvent(
                id=uuid.uuid4(),
                tenant_id=tenant.id,
                subject_id=subject.id,
                direction=Direction[direction],
                device_time=datetime(2026, 3, 2, *map(int, hhmm.split(":")), tzinfo=ist),
                server_time=datetime(2026, 3, 2, *map(int, hhmm.split(":")), tzinfo=ist),
                effective_time=datetime(2026, 3, 2, *map(int, hhmm.split(":")), tzinfo=ist),
                capture_method="MANUAL",
                sync_state=SyncState.SYNCED,
            )
        )
    await session.commit()

    first = await recompute_day(session, subject, day)
    await session.commit()
    second = await recompute_day(session, subject, day)
    await session.commit()

    assert first.total_minutes == second.total_minutes == 485
    assert first.subject_id == second.subject_id and first.date == second.date
    assert second.status is SessionStatus.PRESENT


async def test_local_day_bucketing_uses_tenant_timezone(clean, session):
    """A 23:30 IST punch belongs to that IST day, not to the next UTC day."""
    tenant = await make_tenant(session, "warehouse", timezone="Asia/Kolkata")
    subject = await make_subject(session, tenant, "Night Worker")
    ist = ZoneInfo("Asia/Kolkata")

    late_night = datetime(2026, 3, 2, 23, 30, tzinfo=ist)  # 18:00 UTC on the 2nd
    session.add(
        AttendanceEvent(
            id=uuid.uuid4(),
            tenant_id=tenant.id,
            subject_id=subject.id,
            direction=Direction.PRESENT,
            device_time=late_night,
            server_time=late_night,
            effective_time=late_night,
            capture_method="MANUAL",
            sync_state=SyncState.SYNCED,
        )
    )
    await session.commit()

    assert await recompute_day(session, subject, date(2026, 3, 2)) is not None
    assert await recompute_day(session, subject, date(2026, 3, 3)) is None


async def test_day_with_no_events_produces_no_row(clean, session):
    tenant = await make_tenant(session, "empty")
    subject = await make_subject(session, tenant, "Nobody")
    assert await recompute_day(session, subject, date(2026, 3, 2)) is None


async def test_conflicted_events_do_not_count(clean, session):
    tenant = await make_tenant(session, "dupes", timezone="UTC")
    subject = await make_subject(session, tenant, "Double Puncher")

    for state, hhmm in ((SyncState.SYNCED, "09:00"), (SyncState.CONFLICT, "09:02")):
        session.add(
            AttendanceEvent(
                id=uuid.uuid4(),
                tenant_id=tenant.id,
                subject_id=subject.id,
                direction=Direction.IN,
                device_time=datetime(2026, 3, 2, *map(int, hhmm.split(":")), tzinfo=UTC),
                server_time=datetime(2026, 3, 2, *map(int, hhmm.split(":")), tzinfo=UTC),
                effective_time=datetime(2026, 3, 2, *map(int, hhmm.split(":")), tzinfo=UTC),
                capture_method="MANUAL",
                sync_state=state,
            )
        )
    session.add(
        AttendanceEvent(
            id=uuid.uuid4(),
            tenant_id=tenant.id,
            subject_id=subject.id,
            direction=Direction.OUT,
            device_time=datetime(2026, 3, 2, 17, 0, tzinfo=UTC),
            server_time=datetime(2026, 3, 2, 17, 0, tzinfo=UTC),
            effective_time=datetime(2026, 3, 2, 17, 0, tzinfo=UTC),
            capture_method="MANUAL",
            sync_state=SyncState.SYNCED,
        )
    )
    await session.commit()

    row = await recompute_day(session, subject, date(2026, 3, 2))
    assert row.total_minutes == 480  # from 09:00, not the 09:02 duplicate
