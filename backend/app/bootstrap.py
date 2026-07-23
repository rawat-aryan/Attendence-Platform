"""Create the first admin — the platform's, or a tenant's.

Neither can be done over the API. A route that creates the first SUPER_ADMIN
could be called by anyone on a fresh deploy; and `POST /users` requires an
existing TENANT_ADMIN, so a brand-new tenant has nobody who can create its
first one. Both holes are closed the same way: from the host, not the network.

    # platform operator
    docker compose exec api python -m app.bootstrap admin@example.com hunter2xx

    # a tenant's first admin, by tenant slug
    docker compose exec api python -m app.bootstrap principal@bright.co hunter2xx \
        --tenant bright-tuition
"""

import argparse
import asyncio
import sys

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import hash_password
from app.db import SessionLocal
from app.models import Role, Tenant, User


async def create_admin(
    session: AsyncSession, email: str, password: str, tenant_slug: str | None = None
) -> str:
    """Returns a line describing what happened. Idempotent: re-running with an
    existing email changes nothing rather than resetting that user's password."""
    if await session.scalar(select(User).where(User.email == email)):
        return f"{email} already exists"

    tenant = None
    if tenant_slug is not None:
        tenant = await session.scalar(select(Tenant).where(Tenant.slug == tenant_slug))
        if tenant is None:
            raise LookupError(f"No tenant with slug {tenant_slug!r}")

    role = Role.TENANT_ADMIN if tenant else Role.SUPER_ADMIN
    session.add(
        User(
            tenant_id=tenant.id if tenant else None,
            email=email,
            role=role,
            password_hash=hash_password(password),
        )
    )
    await session.commit()
    return f"{role.value} created: {email}" + (f" in {tenant.name}" if tenant else "")


async def main(email: str, password: str, tenant_slug: str | None) -> None:
    async with SessionLocal() as session:
        print(await create_admin(session, email, password, tenant_slug))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("email")
    parser.add_argument("password")
    parser.add_argument(
        "--tenant",
        metavar="SLUG",
        help="create a TENANT_ADMIN in this tenant instead of a SUPER_ADMIN",
    )
    args = parser.parse_args()
    try:
        asyncio.run(main(args.email, args.password, args.tenant))
    except LookupError as err:
        sys.exit(str(err))
