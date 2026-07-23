import uuid

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import (
    create_access_token,
    create_refresh_token,
    current_user,
    decode_token,
    verify_password,
)
from app.db import get_session
from app.models import User
from app.schemas import LoginIn, RefreshIn, TokenOut, UserOut

router = APIRouter(prefix="/api/v1/auth", tags=["auth"])


@router.post("/login", response_model=TokenOut)
async def login(body: LoginIn, session: AsyncSession = Depends(get_session)):
    user = await session.scalar(select(User).where(User.email == body.email))
    # same error either way — never leak which emails exist
    if user is None or not user.is_active or not verify_password(body.password, user.password_hash):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid credentials")
    return TokenOut(
        access_token=create_access_token(user), refresh_token=create_refresh_token(user)
    )


@router.post("/refresh", response_model=TokenOut)
async def refresh(body: RefreshIn, session: AsyncSession = Depends(get_session)):
    payload = decode_token(body.refresh_token, "refresh")
    user = await session.get(User, uuid.UUID(payload["sub"]))
    if user is None or not user.is_active:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "User inactive or gone")
    return TokenOut(
        access_token=create_access_token(user), refresh_token=create_refresh_token(user)
    )


@router.get("/me", response_model=UserOut)
async def me(user: User = Depends(current_user)):
    return user
