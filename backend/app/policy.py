"""Policy resolution.

Client behaviour is this blob, not a code branch. If you are about to write
`if tenant == "gym"`, add a policy key instead (§1).
"""

import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Policy

# The §4 contract. Any tenant without an explicit policy behaves like this.
DEFAULT_POLICY: dict = {
    "version": 1,
    "capture_methods": ["MANUAL", "PIN"],
    "fallback_method": "PIN",
    "mode": "MARKER",
    "requires_out_punch": True,
    "allow_offline": True,
    "geofence": {"enforce": False, "radius_m": 100},
    "require_photo_evidence": False,
    "duplicate_window_min": 5,
    "grace_period_min": 10,
    "shifts": [
        {
            "name": "Default",
            "start": "09:00",
            "end": "18:00",
            "half_day_after_min": 240,
            "overtime_after_min": 540,
        }
    ],
    "face": {"match_threshold": 0.62, "require_liveness": True},
    "notifications": {"on_absent": [], "on_late": [], "recipients": "GUARDIAN"},
    "membership_gate": {"enforce": False, "grace_days": 3},
}


async def effective_policy(
    session: AsyncSession, tenant_id: uuid.UUID, site_id: uuid.UUID | None = None
) -> Policy | None:
    """Latest policy row for this scope. A site policy overrides the tenant's;
    if neither exists the caller falls back to DEFAULT_POLICY."""
    if site_id is not None:
        row = await session.scalar(
            select(Policy)
            .where(Policy.tenant_id == tenant_id, Policy.site_id == site_id)
            .order_by(Policy.version.desc())
            .limit(1)
        )
        if row is not None:
            return row
    return await session.scalar(
        select(Policy)
        .where(Policy.tenant_id == tenant_id, Policy.site_id.is_(None))
        .order_by(Policy.version.desc())
        .limit(1)
    )


async def effective_config(
    session: AsyncSession, tenant_id: uuid.UUID, site_id: uuid.UUID | None = None
) -> dict:
    policy = await effective_policy(session, tenant_id, site_id)
    return policy.config_json if policy else DEFAULT_POLICY
