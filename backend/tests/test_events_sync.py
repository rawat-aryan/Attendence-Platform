"""Sync and idempotency — the logic that breaks quietly and is noticed a
payroll cycle later."""

import uuid
from datetime import UTC, datetime, timedelta

import pytest

from app.models import Role
from tests.conftest import auth, make_subject, make_tenant, make_user, token_for

pytestmark = pytest.mark.usefixtures("clean")


@pytest.fixture
async def marker(client, session):
    tenant = await make_tenant(session, "gym", timezone="UTC")
    await make_user(session, tenant, "marker@gym.test", Role.MARKER)
    subject = await make_subject(session, tenant, "Member One")
    token = await token_for(client, "marker@gym.test")
    return token, subject


def event(subject, direction="IN", when=None, event_id=None):
    return {
        "id": str(event_id or uuid.uuid4()),
        "subject_id": str(subject.id),
        "direction": direction,
        "device_time": (when or datetime.now(UTC)).isoformat(),
        "capture_method": "MANUAL",
    }


async def test_resending_the_same_batch_is_a_no_op(client, marker):
    token, subject = marker
    batch = {"events": [event(subject), event(subject, "OUT")], "device_id": "dev-1"}

    first = await client.post("/api/v1/sync/events", headers=auth(token), json=batch)
    second = await client.post("/api/v1/sync/events", headers=auth(token), json=batch)

    assert first.status_code == 200
    assert first.json()["accepted"] == second.json()["accepted"]
    # replay stored nothing new — the client uuid is the idempotency key
    stored = (await client.get("/api/v1/events", headers=auth(token))).json()
    assert len(stored) == 2


async def test_duplicate_inside_window_is_flagged_not_dropped(client, marker):
    token, subject = marker
    base = datetime.now(UTC) - timedelta(hours=1)

    r = await client.post(
        "/api/v1/sync/events",
        headers=auth(token),
        json={"events": [event(subject, when=base)]},
    )
    assert r.json()["conflicts"] == []

    # 2 minutes later, inside the default 5-minute duplicate window
    r = await client.post(
        "/api/v1/sync/events",
        headers=auth(token),
        json={"events": [event(subject, when=base + timedelta(minutes=2))]},
    )
    body = r.json()
    assert len(body["conflicts"]) == 1
    assert "duplicate" in body["conflicts"][0]["reason"]

    # both rows still exist: the log is append-only, the loser is only marked
    stored = (await client.get("/api/v1/events", headers=auth(token))).json()
    assert len(stored) == 2
    assert sorted(e["sync_state"] for e in stored) == ["CONFLICT", "SYNCED"]


async def test_outside_window_is_not_a_duplicate(client, marker):
    token, subject = marker
    base = datetime.now(UTC) - timedelta(hours=3)

    await client.post(
        "/api/v1/sync/events", headers=auth(token), json={"events": [event(subject, when=base)]}
    )
    r = await client.post(
        "/api/v1/sync/events",
        headers=auth(token),
        json={"events": [event(subject, when=base + timedelta(minutes=30))]},
    )
    assert r.json()["conflicts"] == []


async def test_future_device_clock_is_clamped_to_server_time(client, marker):
    """§2.5: the device clock is untrusted. A device an hour fast must not
    file events in the future."""
    token, subject = marker
    ahead = datetime.now(UTC) + timedelta(hours=1)

    r = await client.post("/api/v1/events", headers=auth(token), json=event(subject, when=ahead))
    body = r.json()

    assert body["device_time"][:16] == ahead.isoformat()[:16]  # what the device claimed, kept
    assert body["effective_time"] <= body["server_time"]  # what we count it as


async def test_offline_event_synced_late_keeps_its_own_time(client, marker):
    """The device is the arbiter of truth for events it captured (§2.4)."""
    token, subject = marker
    yesterday = datetime.now(UTC) - timedelta(days=1)

    r = await client.post(
        "/api/v1/events", headers=auth(token), json=event(subject, when=yesterday)
    )
    body = r.json()
    assert body["effective_time"][:16] == yesterday.isoformat()[:16]


async def test_viewer_cannot_mark_attendance(client, session, marker):
    _, subject = marker
    tenant_id = subject.tenant_id
    from app.models import Tenant

    tenant = await session.get(Tenant, tenant_id)
    await make_user(session, tenant, "viewer@gym.test", Role.VIEWER)
    token = await token_for(client, "viewer@gym.test")

    r = await client.post("/api/v1/events", headers=auth(token), json=event(subject))
    assert r.status_code == 403
