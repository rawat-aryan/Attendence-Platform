"""JWT auth + RBAC.

Every tenant-scoped endpoint depends on `current_user` and filters on
`user.tenant_id`. A query without that filter is a security bug (§8).
"""

import os
import uuid
from datetime import UTC, datetime, timedelta

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_session
from app.models import Role, User

JWT_SECRET = os.environ.get("JWT_SECRET", "dev-secret-change-me")
JWT_ALGORITHM = "HS256"
ACCESS_TOKEN_MINUTES = int(os.environ.get("ACCESS_TOKEN_MINUTES", "30"))
REFRESH_TOKEN_DAYS = int(os.environ.get("REFRESH_TOKEN_DAYS", "30"))

_hasher = PasswordHasher()
_bearer = HTTPBearer(auto_error=False)


def hash_password(password: str) -> str:
    return _hasher.hash(password)


def verify_password(password: str, password_hash: str) -> bool:
    try:
        return _hasher.verify(password_hash, password)
    except VerifyMismatchError:
        return False
    except Exception:
        # malformed hash — treat as a failed login, never as a pass
        return False


def _encode(user: User, token_type: str, lifetime: timedelta) -> str:
    now = datetime.now(UTC)
    payload = {
        "sub": str(user.id),
        "tid": str(user.tenant_id) if user.tenant_id else None,
        "role": user.role.value,
        "type": token_type,
        "iat": int(now.timestamp()),
        "exp": int((now + lifetime).timestamp()),
    }
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGORITHM)


def create_access_token(user: User) -> str:
    return _encode(user, "access", timedelta(minutes=ACCESS_TOKEN_MINUTES))


def create_refresh_token(user: User) -> str:
    return _encode(user, "refresh", timedelta(days=REFRESH_TOKEN_DAYS))


def decode_token(token: str, expected_type: str) -> dict:
    try:
        payload = jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGORITHM])
    except jwt.PyJWTError:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid or expired token") from None
    if payload.get("type") != expected_type:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Wrong token type")
    return payload


async def current_user(
    creds: HTTPAuthorizationCredentials | None = Depends(_bearer),
    session: AsyncSession = Depends(get_session),
) -> User:
    if creds is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Not authenticated")
    payload = decode_token(creds.credentials, "access")
    user = await session.get(User, uuid.UUID(payload["sub"]))
    if user is None or not user.is_active:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "User inactive or gone")
    return user


def require(*roles: Role):
    """Route dependency for tenant data: role must match AND the user must
    belong to a tenant.

    Deliberately no SUPER_ADMIN bypass. SUPER_ADMIN has no tenant_id, so
    letting it through here would silently run every query with
    `tenant_id IS NULL` and return nothing — confusing at 2am. To act inside
    a tenant, create a TENANT_ADMIN in it.
    """

    async def _check(user: User = Depends(current_user)) -> User:
        if user.role not in roles:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Insufficient role")
        if user.tenant_id is None:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "User is not scoped to a tenant")
        return user

    return _check


async def super_admin(user: User = Depends(current_user)) -> User:
    """Platform operator. Manages tenants, never their attendance data."""
    if user.role is not Role.SUPER_ADMIN:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Requires SUPER_ADMIN")
    return user
