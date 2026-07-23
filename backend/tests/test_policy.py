"""Policy versioning and resolution.

A device caches a policy with its version and must keep working on a stale one
offline (§4), so old versions have to stay readable and a site override must
beat the tenant default deterministically.
"""

import pytest

from app.models import Role
from tests.conftest import auth, make_tenant, make_user, token_for

pytestmark = pytest.mark.usefixtures("clean")


@pytest.fixture
async def admin(client, session):
    tenant = await make_tenant(session, "tuition")
    await make_user(session, tenant, "admin@tuition.co", Role.TENANT_ADMIN)
    return await token_for(client, "admin@tuition.co"), tenant


async def test_fresh_tenant_gets_the_default_policy(client, admin):
    """A tenant is usable before anyone opens the policy editor."""
    token, _ = admin
    r = await client.get("/api/v1/policies/effective", headers=auth(token))
    assert r.status_code == 200
    # same shape as a saved policy — a device must never branch on two shapes
    assert r.json()["config_json"]["capture_methods"] == ["MANUAL", "PIN"]
    assert r.json()["version"] == 0  # 0 == running the built-in default


async def test_each_save_is_a_new_version_not_an_edit(client, admin):
    token, _ = admin

    first = await client.post(
        "/api/v1/policies", headers=auth(token), json={"config_json": {"grace_period_min": 5}}
    )
    second = await client.post(
        "/api/v1/policies", headers=auth(token), json={"config_json": {"grace_period_min": 15}}
    )

    assert first.json()["version"] == 1
    assert second.json()["version"] == 2
    assert first.json()["id"] != second.json()["id"]

    # the old version is still readable — a device may still be running it
    old = await client.get(f"/api/v1/policies/{first.json()['id']}", headers=auth(token))
    assert old.status_code == 200
    assert old.json()["config_json"]["grace_period_min"] == 5


async def test_effective_returns_the_latest_version(client, admin):
    token, _ = admin
    await client.post(
        "/api/v1/policies", headers=auth(token), json={"config_json": {"grace_period_min": 5}}
    )
    await client.post(
        "/api/v1/policies", headers=auth(token), json={"config_json": {"grace_period_min": 15}}
    )

    r = await client.get("/api/v1/policies/effective", headers=auth(token))
    assert r.json()["config_json"]["grace_period_min"] == 15


async def test_site_policy_overrides_the_tenant_policy(client, admin):
    token, _ = admin
    site = await client.post("/api/v1/sites", headers=auth(token), json={"name": "Branch"})
    site_id = site.json()["id"]

    await client.post(
        "/api/v1/policies", headers=auth(token), json={"config_json": {"grace_period_min": 10}}
    )
    await client.post(
        "/api/v1/policies",
        headers=auth(token),
        json={"site_id": site_id, "config_json": {"grace_period_min": 30}},
    )

    tenant_level = await client.get("/api/v1/policies/effective", headers=auth(token))
    site_level = await client.get(
        f"/api/v1/policies/effective?site_id={site_id}", headers=auth(token)
    )

    assert tenant_level.json()["config_json"]["grace_period_min"] == 10
    assert site_level.json()["config_json"]["grace_period_min"] == 30


async def test_site_falls_back_to_tenant_policy_when_it_has_none(client, admin):
    token, _ = admin
    site = await client.post("/api/v1/sites", headers=auth(token), json={"name": "Bare Branch"})
    await client.post(
        "/api/v1/policies", headers=auth(token), json={"config_json": {"grace_period_min": 7}}
    )

    r = await client.get(
        f"/api/v1/policies/effective?site_id={site.json()['id']}", headers=auth(token)
    )
    assert r.json()["config_json"]["grace_period_min"] == 7


async def test_marker_cannot_write_policy(client, session, admin):
    _, tenant = admin
    await make_user(session, tenant, "marker@tuition.co", Role.MARKER)
    token = await token_for(client, "marker@tuition.co")

    r = await client.post(
        "/api/v1/policies", headers=auth(token), json={"config_json": {"grace_period_min": 0}}
    )
    assert r.status_code == 403
    # but it can read the one it must obey
    assert (await client.get("/api/v1/policies/effective", headers=auth(token))).status_code == 200
