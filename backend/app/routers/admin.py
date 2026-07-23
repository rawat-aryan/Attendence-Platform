"""Tenant / site / user / subject CRUD.

Every query below filters on `user.tenant_id`. There is no route here that can
read a row belonging to another tenant — tests/test_isolation.py proves it.
"""

import uuid

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import current_user, hash_password, require, super_admin
from app.db import get_session
from app.models import Role, Site, Subject, Tenant, User
from app.schemas import (
    SiteIn,
    SiteOut,
    SubjectIn,
    SubjectOut,
    TenantIn,
    TenantOut,
    UserIn,
    UserOut,
)

router = APIRouter(prefix="/api/v1", tags=["admin"])

ADMINS = (Role.TENANT_ADMIN, Role.SITE_MANAGER)


async def _conflict_guard(session: AsyncSession, message: str):
    try:
        await session.flush()
    except IntegrityError:
        await session.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, message) from None


# --- tenants (platform operator only) -----------------------------------


@router.post("/tenants", response_model=TenantOut, status_code=201)
async def create_tenant(
    body: TenantIn,
    session: AsyncSession = Depends(get_session),
    _: User = Depends(super_admin),
):
    tenant = Tenant(**body.model_dump())
    session.add(tenant)
    await _conflict_guard(session, "Slug already taken")
    await session.commit()
    return tenant


@router.get("/tenants", response_model=list[TenantOut])
async def list_tenants(
    session: AsyncSession = Depends(get_session), _: User = Depends(super_admin)
):
    return list(await session.scalars(select(Tenant).order_by(Tenant.created_at)))


@router.get("/tenants/me", response_model=TenantOut)
async def my_tenant(
    session: AsyncSession = Depends(get_session), user: User = Depends(current_user)
):
    if user.tenant_id is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No tenant")
    return await session.get(Tenant, user.tenant_id)


# --- sites --------------------------------------------------------------


@router.post("/sites", response_model=SiteOut, status_code=201)
async def create_site(
    body: SiteIn,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(require(Role.TENANT_ADMIN)),
):
    site = Site(tenant_id=user.tenant_id, **body.model_dump())
    session.add(site)
    await session.commit()
    return site


@router.get("/sites", response_model=list[SiteOut])
async def list_sites(
    session: AsyncSession = Depends(get_session),
    user: User = Depends(require(*ADMINS, Role.MARKER, Role.VIEWER)),
):
    return list(
        await session.scalars(
            select(Site).where(Site.tenant_id == user.tenant_id).order_by(Site.name)
        )
    )


@router.get("/sites/{site_id}", response_model=SiteOut)
async def get_site(
    site_id: uuid.UUID,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(require(*ADMINS, Role.MARKER, Role.VIEWER)),
):
    site = await session.scalar(
        select(Site).where(Site.id == site_id, Site.tenant_id == user.tenant_id)
    )
    if site is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Site not found")
    return site


# --- users --------------------------------------------------------------


@router.post("/users", response_model=UserOut, status_code=201)
async def create_user(
    body: UserIn,
    session: AsyncSession = Depends(get_session),
    admin: User = Depends(require(Role.TENANT_ADMIN)),
):
    if body.role is Role.SUPER_ADMIN:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Cannot create a SUPER_ADMIN")
    user = User(
        tenant_id=admin.tenant_id,
        email=body.email,
        phone=body.phone,
        role=body.role,
        password_hash=hash_password(body.password),
    )
    session.add(user)
    await _conflict_guard(session, "Email already registered")
    await session.commit()
    return user


@router.get("/users", response_model=list[UserOut])
async def list_users(
    session: AsyncSession = Depends(get_session),
    user: User = Depends(require(Role.TENANT_ADMIN)),
):
    return list(
        await session.scalars(
            select(User).where(User.tenant_id == user.tenant_id).order_by(User.email)
        )
    )


# --- subjects -----------------------------------------------------------


@router.post("/subjects", response_model=SubjectOut, status_code=201)
async def create_subject(
    body: SubjectIn,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(require(*ADMINS)),
):
    if body.site_id is not None:
        await _assert_site_in_tenant(session, body.site_id, user.tenant_id)
    if body.user_id is not None:
        await _assert_user_in_tenant(session, body.user_id, user.tenant_id)
    subject = Subject(tenant_id=user.tenant_id, **body.model_dump())
    session.add(subject)
    await _conflict_guard(session, "external_ref already used in this tenant")
    await session.commit()
    return subject


@router.get("/subjects", response_model=list[SubjectOut])
async def list_subjects(
    site_id: uuid.UUID | None = None,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(require(*ADMINS, Role.MARKER, Role.VIEWER)),
):
    query = select(Subject).where(Subject.tenant_id == user.tenant_id)
    if site_id is not None:
        query = query.where(Subject.site_id == site_id)
    return list(await session.scalars(query.order_by(Subject.display_name)))


@router.get("/subjects/{subject_id}", response_model=SubjectOut)
async def get_subject(
    subject_id: uuid.UUID,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(require(*ADMINS, Role.MARKER, Role.VIEWER)),
):
    return await load_subject(session, subject_id, user.tenant_id)


@router.patch("/subjects/{subject_id}", response_model=SubjectOut)
async def update_subject(
    subject_id: uuid.UUID,
    body: SubjectIn,
    session: AsyncSession = Depends(get_session),
    user: User = Depends(require(*ADMINS)),
):
    subject = await load_subject(session, subject_id, user.tenant_id)
    if body.site_id is not None:
        await _assert_site_in_tenant(session, body.site_id, user.tenant_id)
    if body.user_id is not None:
        await _assert_user_in_tenant(session, body.user_id, user.tenant_id)
    for field, value in body.model_dump(exclude_unset=True).items():
        setattr(subject, field, value)
    await session.commit()
    return subject


async def load_subject(
    session: AsyncSession, subject_id: uuid.UUID, tenant_id: uuid.UUID
) -> Subject:
    """The only way to fetch a subject. Always tenant-filtered, and a subject
    in another tenant is a 404, not a 403 — we don't confirm it exists."""
    subject = await session.scalar(
        select(Subject).where(Subject.id == subject_id, Subject.tenant_id == tenant_id)
    )
    if subject is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Subject not found")
    return subject


async def _assert_site_in_tenant(
    session: AsyncSession, site_id: uuid.UUID, tenant_id: uuid.UUID
) -> None:
    exists = await session.scalar(
        select(Site.id).where(Site.id == site_id, Site.tenant_id == tenant_id)
    )
    if exists is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Site not found")


async def _assert_user_in_tenant(
    session: AsyncSession, user_id: uuid.UUID, tenant_id: uuid.UUID
) -> None:
    exists = await session.scalar(
        select(User.id).where(User.id == user_id, User.tenant_id == tenant_id)
    )
    if exists is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "User not found")
