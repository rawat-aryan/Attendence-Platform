"""Create the first SUPER_ADMIN. There is no API route that can do this —
if there were, anyone could call it once on a fresh deploy.

    docker compose exec api python -m app.bootstrap admin@example.com hunter2xx
"""

import asyncio
import sys

from sqlalchemy import select

from app.auth import hash_password
from app.db import SessionLocal
from app.models import Role, User


async def main(email: str, password: str) -> None:
    async with SessionLocal() as session:
        if await session.scalar(select(User).where(User.email == email)):
            print(f"{email} already exists")
            return
        session.add(
            User(
                tenant_id=None,
                email=email,
                role=Role.SUPER_ADMIN,
                password_hash=hash_password(password),
            )
        )
        await session.commit()
        print(f"SUPER_ADMIN created: {email}")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    asyncio.run(main(sys.argv[1], sys.argv[2]))
