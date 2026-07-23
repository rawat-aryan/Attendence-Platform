"""All tables from PROJECT_PLAN.md §4.

Naming and column order follow the plan. Deviating from it means an offline
device somewhere is speaking a schema nobody else does — don't.
"""

import enum
import uuid
from datetime import date as date_type
from datetime import datetime

from sqlalchemy import (
    JSON,
    Boolean,
    Date,
    DateTime,
    Enum,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base


class Role(str, enum.Enum):
    SUPER_ADMIN = "SUPER_ADMIN"
    TENANT_ADMIN = "TENANT_ADMIN"
    SITE_MANAGER = "SITE_MANAGER"
    MARKER = "MARKER"
    VIEWER = "VIEWER"


class Direction(str, enum.Enum):
    IN = "IN"
    OUT = "OUT"
    PRESENT = "PRESENT"
    ABSENT = "ABSENT"
    LEAVE = "LEAVE"


class CaptureMethod(str, enum.Enum):
    FACE = "FACE"
    FINGERPRINT = "FINGERPRINT"
    QR = "QR"
    NFC = "NFC"
    MANUAL = "MANUAL"
    GEO = "GEO"
    PIN = "PIN"
    RFID = "RFID"


class SyncState(str, enum.Enum):
    PENDING = "PENDING"
    SYNCED = "SYNCED"
    CONFLICT = "CONFLICT"


class SessionStatus(str, enum.Enum):
    PRESENT = "PRESENT"
    LATE = "LATE"
    HALF_DAY = "HALF_DAY"
    ABSENT = "ABSENT"
    OVERTIME = "OVERTIME"


# one shared instance per PG enum type — two mapped_columns referencing the same
# named type must not each try to CREATE TYPE
role_enum = Enum(Role, name="role")
direction_enum = Enum(Direction, name="direction")
capture_method_enum = Enum(CaptureMethod, name="capture_method")
sync_state_enum = Enum(SyncState, name="sync_state")
session_status_enum = Enum(SessionStatus, name="session_status")


def _uuid_pk() -> Mapped[uuid.UUID]:
    return mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)


def _created_at() -> Mapped[datetime]:
    return mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)


class Tenant(Base):
    __tablename__ = "tenants"

    id: Mapped[uuid.UUID] = _uuid_pk()
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    slug: Mapped[str] = mapped_column(String(80), nullable=False, unique=True)
    timezone: Mapped[str] = mapped_column(String(64), nullable=False, default="Asia/Kolkata")
    plan: Mapped[str] = mapped_column(String(40), nullable=False, default="free")
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = _created_at()


class Site(Base):
    __tablename__ = "sites"

    id: Mapped[uuid.UUID] = _uuid_pk()
    tenant_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False, index=True
    )
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    timezone: Mapped[str] = mapped_column(String(64), nullable=False, default="Asia/Kolkata")
    geofence_lat: Mapped[float | None] = mapped_column(Float)
    geofence_lng: Mapped[float | None] = mapped_column(Float)
    geofence_radius_m: Mapped[int | None] = mapped_column(Integer)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = _created_at()


class User(Base):
    """Anyone who logs in. Separate from Subject on purpose — a gym member
    never logs in, a teacher does."""

    __tablename__ = "users"

    id: Mapped[uuid.UUID] = _uuid_pk()
    # null tenant_id == SUPER_ADMIN, the only cross-tenant actor
    tenant_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("tenants.id", ondelete="CASCADE"), index=True
    )
    # ponytail: email is globally unique, so login needs no tenant hint. If a
    # client ever needs the same person as a user in two tenants, this becomes
    # unique (tenant_id, email) and /auth/login takes a tenant slug.
    email: Mapped[str] = mapped_column(String(320), nullable=False, unique=True)
    phone: Mapped[str | None] = mapped_column(String(32))
    password_hash: Mapped[str] = mapped_column(Text, nullable=False)
    role: Mapped[Role] = mapped_column(role_enum, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = _created_at()


class Subject(Base):
    """Anyone whose attendance is tracked: gym member, student, worker, staff."""

    __tablename__ = "subjects"
    __table_args__ = (
        UniqueConstraint("tenant_id", "external_ref", name="uq_subjects_tenant_ref"),
    )

    id: Mapped[uuid.UUID] = _uuid_pk()
    tenant_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False, index=True
    )
    site_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("sites.id", ondelete="SET NULL"), index=True
    )
    # the rare subject who also logs in (a teacher whose own attendance is marked)
    user_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    external_ref: Mapped[str | None] = mapped_column(String(120))
    display_name: Mapped[str] = mapped_column(String(200), nullable=False)
    phone: Mapped[str | None] = mapped_column(String(32))
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    valid_from: Mapped[date_type | None] = mapped_column(Date)
    valid_until: Mapped[date_type | None] = mapped_column(Date)  # powers membership-expiry gating
    metadata_json: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    created_at: Mapped[datetime] = _created_at()


class SubjectGroup(Base):
    """Class, shift, department, batch."""

    __tablename__ = "subject_groups"

    id: Mapped[uuid.UUID] = _uuid_pk()
    tenant_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False, index=True
    )
    site_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("sites.id", ondelete="SET NULL"))
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    type: Mapped[str | None] = mapped_column(String(40))
    created_at: Mapped[datetime] = _created_at()


class SubjectGroupMember(Base):
    __tablename__ = "subject_group_members"

    id: Mapped[uuid.UUID] = _uuid_pk()
    subject_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("subjects.id", ondelete="CASCADE"), nullable=False, index=True
    )
    group_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("subject_groups.id", ondelete="CASCADE"), nullable=False, index=True
    )
    joined_at: Mapped[datetime] = _created_at()
    left_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class Enrollment(Base):
    """Biometric/credential registration.

    template_ref points at on-device encrypted storage, never a server blob
    (§2.3). template_hash exists only so the server can tell one enrollment
    from another without ever holding the template.
    """

    __tablename__ = "enrollments"

    id: Mapped[uuid.UUID] = _uuid_pk()
    subject_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("subjects.id", ondelete="CASCADE"), nullable=False, index=True
    )
    method: Mapped[CaptureMethod] = mapped_column(capture_method_enum, nullable=False)
    template_ref: Mapped[str | None] = mapped_column(String(200))
    template_hash: Mapped[str | None] = mapped_column(String(128))
    enrolled_at: Mapped[datetime] = _created_at()
    enrolled_by: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL")
    )
    device_id: Mapped[str | None] = mapped_column(String(120))
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)


class AttendanceEvent(Base):
    """Append-only. Corrections are new events with is_override=true, never
    mutations — that is what makes the system auditable and offline sync
    tractable. `id` is client-generated and is the idempotency key.

    Only sync_state is ever written after insert.
    """

    __tablename__ = "attendance_events"
    __table_args__ = (
        Index("ix_events_tenant_effective", "tenant_id", "effective_time"),
        Index("ix_events_subject_effective", "subject_id", "effective_time"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True)  # client-generated
    tenant_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False, index=True
    )
    site_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("sites.id", ondelete="SET NULL"))
    subject_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("subjects.id", ondelete="CASCADE"), nullable=False
    )
    direction: Mapped[Direction] = mapped_column(direction_enum, nullable=False)
    device_time: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    server_time: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    effective_time: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    capture_method: Mapped[CaptureMethod] = mapped_column(capture_method_enum, nullable=False)
    actor_id: Mapped[uuid.UUID | None] = mapped_column()  # == subject_id means self-marked
    confidence: Mapped[float | None] = mapped_column(Float)  # 0..1 for biometric, null otherwise
    evidence_ref: Mapped[str | None] = mapped_column(String(500))
    lat: Mapped[float | None] = mapped_column(Float)
    lng: Mapped[float | None] = mapped_column(Float)
    accuracy_m: Mapped[float | None] = mapped_column(Float)
    device_id: Mapped[str | None] = mapped_column(String(120))
    is_override: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    override_reason: Mapped[str | None] = mapped_column(Text)
    sync_state: Mapped[SyncState] = mapped_column(
        sync_state_enum, nullable=False, default=SyncState.SYNCED
    )
    created_at: Mapped[datetime] = _created_at()


class AttendanceSession(Base):
    """Derived from events, never authored by a client. Always recomputable.

    tenant_id/site_id are denormalised off the subject so report queries filter
    on tenant_id directly instead of joining back through subjects (§8).
    """

    __tablename__ = "attendance_sessions"
    __table_args__ = (
        UniqueConstraint("subject_id", "date", name="uq_sessions_subject_date"),
        Index("ix_sessions_tenant_date", "tenant_id", "date"),
    )

    id: Mapped[uuid.UUID] = _uuid_pk()
    tenant_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False
    )
    site_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("sites.id", ondelete="SET NULL"))
    subject_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("subjects.id", ondelete="CASCADE"), nullable=False
    )
    date: Mapped[date_type] = mapped_column(Date, nullable=False)
    first_in: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_out: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # whole minutes, never a float — this number becomes someone's pay (§8)
    total_minutes: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    status: Mapped[SessionStatus] = mapped_column(session_status_enum, nullable=False)
    computed_at: Mapped[datetime] = _created_at()


class Policy(Base):
    """Per tenant, optionally overridden per site. Versioned and append-only:
    an edit is a new row, so a device on a stale version can still be reasoned
    about after the fact."""

    __tablename__ = "policies"
    __table_args__ = (
        UniqueConstraint("tenant_id", "site_id", "version", name="uq_policies_scope_version"),
    )

    id: Mapped[uuid.UUID] = _uuid_pk()
    tenant_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False, index=True
    )
    site_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("sites.id", ondelete="CASCADE"))
    config_json: Mapped[dict] = mapped_column(JSON, nullable=False)
    version: Mapped[int] = mapped_column(Integer, nullable=False)
    effective_from: Mapped[datetime] = _created_at()


class Device(Base):
    __tablename__ = "devices"

    id: Mapped[str] = mapped_column(String(120), primary_key=True)  # client-generated device id
    tenant_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False, index=True
    )
    site_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("sites.id", ondelete="SET NULL"))
    name: Mapped[str | None] = mapped_column(String(200))
    platform: Mapped[str | None] = mapped_column(String(40))
    mode: Mapped[str | None] = mapped_column(String(40))
    last_seen_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    is_kiosk: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    push_token: Mapped[str | None] = mapped_column(String(500))


class AuditLog(Base):
    __tablename__ = "audit_log"

    id: Mapped[uuid.UUID] = _uuid_pk()
    tenant_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("tenants.id", ondelete="CASCADE"), index=True
    )
    actor_id: Mapped[uuid.UUID | None] = mapped_column()
    action: Mapped[str] = mapped_column(String(80), nullable=False)
    entity_type: Mapped[str] = mapped_column(String(80), nullable=False)
    entity_id: Mapped[str | None] = mapped_column(String(120))
    before_json: Mapped[dict | None] = mapped_column(JSON)
    after_json: Mapped[dict | None] = mapped_column(JSON)
    ip: Mapped[str | None] = mapped_column(String(60))
    created_at: Mapped[datetime] = _created_at()
