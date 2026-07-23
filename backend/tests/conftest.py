"""Tests run against a real Postgres — the schema uses PG enums, JSONB-ish
columns and ON CONFLICT, none of which SQLite would honestly exercise.

Tables are created from the models (fast); CI separately runs
`alembic upgrade head` and `alembic check`, which is what proves the
migrations match the models.
"""

import asyncio

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.auth import hash_password
from app.db import DATABASE_URL, Base, get_session
from app.main import app
from app.models import Role, Subject, Tenant, User

TEST_URL = DATABASE_URL.rsplit("/", 1)[0] + "/attendance_test"


@pytest.fixture(scope="session", autouse=True)
def _schema():
    """Build the test database once. Deliberately a *sync* fixture running its
    own loop — a session-scoped async fixture would hand engines built on one
    event loop to tests running on another."""

    async def build():
        admin_engine = create_async_engine(
            DATABASE_URL.rsplit("/", 1)[0] + "/postgres", isolation_level="AUTOCOMMIT"
        )
        async with admin_engine.connect() as conn:
            await conn.exec_driver_sql("DROP DATABASE IF EXISTS attendance_test")
            await conn.exec_driver_sql("CREATE DATABASE attendance_test")
        await admin_engine.dispose()

        engine = create_async_engine(TEST_URL)
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
        await engine.dispose()

    asyncio.run(build())


@pytest_asyncio.fixture
async def engine(_schema):
    engine = create_async_engine(TEST_URL)
    yield engine
    await engine.dispose()


@pytest_asyncio.fixture
async def session(engine):
    maker = async_sessionmaker(engine, expire_on_commit=False)
    async with maker() as s:
        yield s


@pytest_asyncio.fixture
async def client(engine, session):
    app.dependency_overrides[get_session] = lambda: session
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as c:
        yield c
    app.dependency_overrides.clear()


@pytest_asyncio.fixture
async def clean(engine):
    """Wipe data between tests. Cheaper than recreating the schema, and the
    truncate order is handled by CASCADE."""
    async with engine.begin() as conn:
        tables = ", ".join(t.name for t in reversed(Base.metadata.sorted_tables))
        await conn.exec_driver_sql(f"TRUNCATE {tables} RESTART IDENTITY CASCADE")


async def make_tenant(session, slug: str, timezone: str = "UTC") -> Tenant:
    tenant = Tenant(name=slug.title(), slug=slug, timezone=timezone)
    session.add(tenant)
    await session.commit()
    return tenant


async def make_user(session, tenant, email: str, role: Role, password="password123") -> User:
    user = User(
        tenant_id=tenant.id if tenant else None,
        email=email,
        role=role,
        password_hash=hash_password(password),
    )
    session.add(user)
    await session.commit()
    return user


async def make_subject(session, tenant, name: str, site_id=None) -> Subject:
    subject = Subject(tenant_id=tenant.id, site_id=site_id, display_name=name)
    session.add(subject)
    await session.commit()
    return subject


async def token_for(client, email: str, password="password123") -> str:
    r = await client.post("/api/v1/auth/login", json={"email": email, "password": password})
    assert r.status_code == 200, r.text
    return r.json()["access_token"]


def auth(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}
