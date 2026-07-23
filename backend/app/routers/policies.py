"""Policy CRUD.

Policies are versioned and append-only: an "edit" writes a new row with
version+1. Devices cache a policy with its version and must keep working on a
stale one offline (§4), so an old version has to stay readable forever.
"""

import uuid

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import require
from app.db import get_session
from app.models import Policy, Role, User
from app.policy import DEFAULT_POLICY, effective_policy
from app.routers.admin import _assert_site_in_tenant
from app.schemas import EffectivePolicyOut, PolicyIn, PolicyOut

router = APIRouter(prefix="/api/v1/policies", tags=["policies"])


@router.post("", response_model=PolicyOut, status_code=201)
async def create_policy_version(
    body: PolicyIn,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(require(Role.TENANT_ADMIN)),
):
    if body.site_id is not None:
        await _assert_site_in_tenant(session, body.site_id, user.tenant_id)

    scope = Policy.site_id == body.site_id if body.site_id else Policy.site_id.is_(None)
    latest = await session.scalar(
        select(func.max(Policy.version)).where(Policy.tenant_id == user.tenant_id, scope)
    )
    config = dict(body.config_json)
    config["version"] = (latest or 0) + 1

    policy = Policy(
        tenant_id=user.tenant_id,
        site_id=body.site_id,
        config_json=config,
        version=config["version"],
    )
    session.add(policy)
    await session.commit()
    return policy


@router.get("/effective", response_model=EffectivePolicyOut)
async def get_effective(
    site_id: uuid.UUID | None = None,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(require(Role.TENANT_ADMIN, Role.SITE_MANAGER, Role.MARKER, Role.VIEWER)),
):
    """What a device should cache. Falls back to DEFAULT_POLICY when the tenant
    has never configured one — a fresh tenant is usable before anyone opens the
    policy editor."""
    policy = await effective_policy(session, user.tenant_id, site_id)
    if policy is None:
        return EffectivePolicyOut(
            tenant_id=user.tenant_id, site_id=site_id, config_json=DEFAULT_POLICY, version=0
        )
    return EffectivePolicyOut(
        tenant_id=policy.tenant_id,
        site_id=policy.site_id,
        config_json=policy.config_json,
        version=policy.version,
    )


@router.get("", response_model=list[PolicyOut])
async def list_versions(
    site_id: uuid.UUID | None = None,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(require(Role.TENANT_ADMIN, Role.SITE_MANAGER)),
):
    scope = Policy.site_id == site_id if site_id else Policy.site_id.is_(None)
    return list(
        await session.scalars(
            select(Policy)
            .where(Policy.tenant_id == user.tenant_id, scope)
            .order_by(Policy.version.desc())
        )
    )


@router.get("/{policy_id}", response_model=PolicyOut)
async def get_policy(
    policy_id: uuid.UUID,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(require(Role.TENANT_ADMIN, Role.SITE_MANAGER, Role.MARKER, Role.VIEWER)),
):
    policy = await session.scalar(
        select(Policy).where(Policy.id == policy_id, Policy.tenant_id == user.tenant_id)
    )
    if policy is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Policy not found")
    return policy
