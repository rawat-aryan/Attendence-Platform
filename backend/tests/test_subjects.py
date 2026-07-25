"""Subject deactivation.

A person leaving the roster is a deactivation, never a delete — their past
attendance events must keep resolving to a name. `SubjectIn.is_active` defaults
to True, so the risk this file guards is a PATCH that omits the field silently
reactivating somebody.
"""

import pytest

from app.models import Role
from tests.conftest import auth, make_subject, make_tenant, make_user, token_for

pytestmark = pytest.mark.usefixtures("clean")


@pytest.fixture
async def tenant_admin(session):
    tenant = await make_tenant(session, "acme")
    await make_user(session, tenant, "admin@acme.co", Role.TENANT_ADMIN)
    return tenant


async def test_created_subject_is_active(client, tenant_admin):
    token = await token_for(client, "admin@acme.co")

    r = await client.post(
        "/api/v1/subjects", json={"display_name": "Asha Menon"}, headers=auth(token)
    )
    assert r.status_code == 201, r.text
    assert r.json()["is_active"] is True


async def test_patch_deactivates_and_reactivates(client, session, tenant_admin):
    subject = await make_subject(session, tenant_admin, "Asha Menon")
    token = await token_for(client, "admin@acme.co")

    r = await client.patch(
        f"/api/v1/subjects/{subject.id}",
        json={"display_name": "Asha Menon", "is_active": False},
        headers=auth(token),
    )
    assert r.status_code == 200, r.text
    assert r.json()["is_active"] is False

    r = await client.patch(
        f"/api/v1/subjects/{subject.id}",
        json={"display_name": "Asha Menon", "is_active": True},
        headers=auth(token),
    )
    assert r.json()["is_active"] is True


async def test_patch_omitting_is_active_does_not_reactivate(client, session, tenant_admin):
    """The whole point of `exclude_unset` in update_subject. Renaming a
    deactivated person must not quietly put them back on the roster."""
    subject = await make_subject(session, tenant_admin, "Asha Menon")
    token = await token_for(client, "admin@acme.co")

    await client.patch(
        f"/api/v1/subjects/{subject.id}",
        json={"display_name": "Asha Menon", "is_active": False},
        headers=auth(token),
    )
    r = await client.patch(
        f"/api/v1/subjects/{subject.id}",
        json={"display_name": "Asha M Menon"},
        headers=auth(token),
    )
    assert r.status_code == 200, r.text
    assert r.json()["display_name"] == "Asha M Menon"
    assert r.json()["is_active"] is False


async def test_cannot_deactivate_another_tenants_subject(client, session, tenant_admin):
    other = await make_tenant(session, "globex")
    theirs = await make_subject(session, other, "Not Yours")
    token = await token_for(client, "admin@acme.co")

    r = await client.patch(
        f"/api/v1/subjects/{theirs.id}",
        json={"display_name": "Not Yours", "is_active": False},
        headers=auth(token),
    )
    assert r.status_code == 404
