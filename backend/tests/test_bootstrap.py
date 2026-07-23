"""The only way a tenant gets its first admin. If this branch is wrong, a new
tenant is either unreachable or handed a user with the wrong scope."""

import pytest

from app.bootstrap import create_admin
from app.models import Role
from tests.conftest import auth, make_tenant, token_for


@pytest.mark.asyncio
async def test_no_tenant_flag_creates_a_platform_super_admin(session, clean):
    line = await create_admin(session, "ops@example.com", "hunter2xx")

    user = await _user(session, "ops@example.com")
    assert user.role is Role.SUPER_ADMIN
    assert user.tenant_id is None
    assert "SUPER_ADMIN" in line


@pytest.mark.asyncio
async def test_tenant_slug_creates_a_tenant_admin_scoped_to_it(session, clean):
    tenant = await make_tenant(session, "bright")

    await create_admin(session, "principal@bright.co", "hunter2xx", "bright")

    user = await _user(session, "principal@bright.co")
    assert user.role is Role.TENANT_ADMIN
    assert user.tenant_id == tenant.id


@pytest.mark.asyncio
async def test_unknown_slug_raises_rather_than_creating_a_stray_super_admin(session, clean):
    with pytest.raises(LookupError):
        await create_admin(session, "typo@bright.co", "hunter2xx", "no-such-tenant")

    assert await _user(session, "typo@bright.co") is None


@pytest.mark.asyncio
async def test_rerunning_does_not_reset_an_existing_password(session, clean):
    await make_tenant(session, "bright")
    await create_admin(session, "principal@bright.co", "original-pw", "bright")

    line = await create_admin(session, "principal@bright.co", "attacker-pw", "bright")

    assert "already exists" in line
    user = await _user(session, "principal@bright.co")
    from app.auth import verify_password

    assert verify_password("original-pw", user.password_hash)
    assert not verify_password("attacker-pw", user.password_hash)


@pytest.mark.asyncio
async def test_the_created_tenant_admin_can_actually_use_the_api(session, clean, client):
    """The point of the whole script: this user can log in and reach the
    tenant-scoped routes the web admin calls."""
    await make_tenant(session, "bright")
    await create_admin(session, "principal@bright.co", "password123", "bright")

    token = await token_for(client, "principal@bright.co")
    for path in ("/api/v1/tenants/me", "/api/v1/sites", "/api/v1/subjects"):
        assert (await client.get(path, headers=auth(token))).status_code == 200, path


async def _user(session, email: str):
    from sqlalchemy import select

    from app.models import User

    return await session.scalar(select(User).where(User.email == email))
