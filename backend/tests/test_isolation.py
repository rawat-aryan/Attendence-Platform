"""Cross-tenant isolation. §8: a missing tenant_id filter is a security bug,
so it gets a test that fails loudly rather than a code review that might not.

Tenant A and tenant B each have an admin and a subject. Nothing A does may
ever surface B's data.
"""

import uuid
from datetime import UTC, datetime

import pytest

from app.models import Role
from tests.conftest import auth, make_subject, make_tenant, make_user, token_for

pytestmark = pytest.mark.usefixtures("clean")


@pytest.fixture
async def two_tenants(session):
    a = await make_tenant(session, "alpha")
    b = await make_tenant(session, "bravo")
    await make_user(session, a, "admin@alpha.test", Role.TENANT_ADMIN)
    await make_user(session, b, "admin@bravo.test", Role.TENANT_ADMIN)
    subject_a = await make_subject(session, a, "Alpha Person")
    subject_b = await make_subject(session, b, "Bravo Person")
    return a, b, subject_a, subject_b


async def test_subject_list_never_leaks_other_tenant(client, two_tenants):
    _, _, subject_a, subject_b = two_tenants
    token = await token_for(client, "admin@alpha.test")

    r = await client.get("/api/v1/subjects", headers=auth(token))
    assert r.status_code == 200
    ids = {row["id"] for row in r.json()}
    assert ids == {str(subject_a.id)}
    assert str(subject_b.id) not in ids


async def test_fetching_another_tenants_subject_is_404(client, two_tenants):
    _, _, _, subject_b = two_tenants
    token = await token_for(client, "admin@alpha.test")

    r = await client.get(f"/api/v1/subjects/{subject_b.id}", headers=auth(token))
    # 404 not 403 — we don't confirm that someone else's id exists
    assert r.status_code == 404


async def test_cannot_mark_attendance_for_another_tenants_subject(client, two_tenants):
    _, _, _, subject_b = two_tenants
    token = await token_for(client, "admin@alpha.test")

    r = await client.post(
        "/api/v1/events",
        headers=auth(token),
        json={
            "id": str(uuid.uuid4()),
            "subject_id": str(subject_b.id),
            "direction": "IN",
            "device_time": datetime.now(UTC).isoformat(),
            "capture_method": "MANUAL",
        },
    )
    assert r.status_code == 404


async def test_cannot_edit_another_tenants_subject(client, two_tenants):
    _, _, _, subject_b = two_tenants
    token = await token_for(client, "admin@alpha.test")

    r = await client.patch(
        f"/api/v1/subjects/{subject_b.id}",
        headers=auth(token),
        json={"display_name": "Hijacked"},
    )
    assert r.status_code == 404


async def test_events_and_sessions_lists_are_tenant_scoped(client, two_tenants):
    _, _, subject_a, subject_b = two_tenants

    token_b = await token_for(client, "admin@bravo.test")
    r = await client.post(
        "/api/v1/events",
        headers=auth(token_b),
        json={
            "id": str(uuid.uuid4()),
            "subject_id": str(subject_b.id),
            "direction": "IN",
            "device_time": datetime.now(UTC).isoformat(),
            "capture_method": "MANUAL",
        },
    )
    assert r.status_code == 201

    token_a = await token_for(client, "admin@alpha.test")
    assert (await client.get("/api/v1/events", headers=auth(token_a))).json() == []
    assert (await client.get("/api/v1/sessions", headers=auth(token_a))).json() == []
    assert len((await client.get("/api/v1/events", headers=auth(token_b))).json()) == 1


async def test_super_admin_cannot_read_tenant_data(client, session, two_tenants):
    """SUPER_ADMIN manages tenants, not their attendance. No tenant_id means
    no silent `tenant_id IS NULL` query returning nothing (or worse)."""
    await make_user(session, None, "root@platform.test", Role.SUPER_ADMIN)
    token = await token_for(client, "root@platform.test")

    assert (await client.get("/api/v1/subjects", headers=auth(token))).status_code == 403
    assert (await client.get("/api/v1/tenants", headers=auth(token))).status_code == 200


async def test_reusing_another_tenants_event_id_does_not_leak_it(client, two_tenants):
    """Event ids are client-generated, so a client picks its own. Replaying an
    id that already belongs to another tenant must not hand back their event."""
    _, _, subject_a, subject_b = two_tenants
    shared_id = str(uuid.uuid4())

    token_b = await token_for(client, "admin@bravo.test")
    first = await client.post(
        "/api/v1/events",
        headers=auth(token_b),
        json={
            "id": shared_id,
            "subject_id": str(subject_b.id),
            "direction": "IN",
            "device_time": datetime.now(UTC).isoformat(),
            "capture_method": "MANUAL",
        },
    )
    assert first.status_code == 201

    token_a = await token_for(client, "admin@alpha.test")
    r = await client.post(
        "/api/v1/events",
        headers=auth(token_a),
        json={
            "id": shared_id,
            "subject_id": str(subject_a.id),
            "direction": "IN",
            "device_time": datetime.now(UTC).isoformat(),
            "capture_method": "MANUAL",
        },
    )
    assert r.status_code == 409
    assert str(subject_b.id) not in r.text


async def test_tenant_admin_cannot_manage_tenants(client, two_tenants):
    token = await token_for(client, "admin@alpha.test")
    r = await client.post(
        "/api/v1/tenants", headers=auth(token), json={"name": "Sneaky", "slug": "sneaky"}
    )
    assert r.status_code == 403


async def test_unauthenticated_is_401(client, two_tenants):
    assert (await client.get("/api/v1/subjects")).status_code == 401
