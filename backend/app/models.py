"""Database tables (SQLAlchemy 2 ORM). Accounts part of backend-foundation.md §9.

The tables, columns and constraints are created by the Alembic migration in
`alembic/versions/`; these classes only describe them for Python. Extra CHECK constraints
that exist only in the migration SQL:
- every user has an email or a phone number,
- emails are stored in lower case,
- every non-invited user has a password,
- a role's scope matches its service area.
"""

import uuid
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import Boolean, CHAR, DateTime, Enum, ForeignKey, Integer, String, Text, func
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship

# Enum types already exist in PostgreSQL, so SQLAlchemy must not try to create them.
UserStatus = Enum("INVITED", "ACTIVE", "SUSPENDED", name="UserStatus", create_type=False)
RoleCode = Enum("RESIDENT", "COLLECTOR", "SUPERVISOR", "ADMIN", name="RoleCode", create_type=False)
ScopeKind = Enum("ORGANIZATION", "SERVICE_AREA", name="ScopeKind", create_type=False)


class Base(DeclarativeBase):
    pass


def _id() -> Mapped[uuid.UUID]:
    return mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)


def _created_at() -> Mapped[datetime]:
    return mapped_column(DateTime(timezone=True), server_default=func.now())


def _updated_at() -> Mapped[datetime]:
    return mapped_column(DateTime(timezone=True), default=func.now(), onupdate=func.now())


class Organization(Base):
    __tablename__ = "organizations"

    id: Mapped[uuid.UUID] = _id()
    name: Mapped[str] = mapped_column(String(120))
    time_zone: Mapped[str] = mapped_column(String(64), default="Asia/Kathmandu")
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = _created_at()
    updated_at: Mapped[datetime] = _updated_at()


class ServiceArea(Base):
    """A ward. Zones and collection locations will be added with PostGIS (task T1)."""

    __tablename__ = "service_areas"

    id: Mapped[uuid.UUID] = _id()
    organization_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("organizations.id"))
    code: Mapped[str] = mapped_column(String(20))
    name: Mapped[str] = mapped_column(String(80))
    time_zone: Mapped[str] = mapped_column(String(64), default="Asia/Kathmandu")
    boundary_geojson: Mapped[Any | None] = mapped_column(JSONB)
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    version: Mapped[int] = mapped_column(Integer, default=1)
    created_at: Mapped[datetime] = _created_at()
    updated_at: Mapped[datetime] = _updated_at()

    organization: Mapped[Organization] = relationship()


class User(Base):
    __tablename__ = "users"

    id: Mapped[uuid.UUID] = _id()
    organization_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("organizations.id"))
    display_name: Mapped[str] = mapped_column(String(120))
    # Optional: residents can register with a phone number only. Unique per organization.
    email: Mapped[str | None] = mapped_column(String(254))
    phone: Mapped[str | None] = mapped_column(String(20))
    password_hash: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(UserStatus, default="INVITED")
    last_login_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # Optimistic locking: every update must match the version the client last saw.
    version: Mapped[int] = mapped_column(Integer, default=1)
    created_at: Mapped[datetime] = _created_at()
    updated_at: Mapped[datetime] = _updated_at()

    role_assignments: Mapped[list["RoleAssignment"]] = relationship(
        back_populates="user", cascade="all, delete-orphan", lazy="selectin"
    )


class RoleAssignment(Base):
    """A role held either organization-wide (service_area_id NULL) or in one ward."""

    __tablename__ = "role_assignments"

    id: Mapped[uuid.UUID] = _id()
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    role: Mapped[str] = mapped_column(RoleCode)
    scope_kind: Mapped[str] = mapped_column(ScopeKind)
    service_area_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("service_areas.id", ondelete="SET NULL"))
    # Set by the API clock (not the database's) so "is this role active now?" checks agree with it.
    effective_from: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(UTC))
    effective_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = _created_at()

    user: Mapped[User] = relationship(back_populates="role_assignments")
    service_area: Mapped[ServiceArea | None] = relationship(lazy="selectin")


class Session(Base):
    """A sign-in. Only the SHA-256 hash of the token is stored."""

    __tablename__ = "sessions"

    id: Mapped[uuid.UUID] = _id()
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    token_hash: Mapped[str] = mapped_column(CHAR(64), unique=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    ip_address: Mapped[str | None] = mapped_column(String(45))
    user_agent: Mapped[str | None] = mapped_column(String(255))
    created_at: Mapped[datetime] = _created_at()

    user: Mapped[User] = relationship()


class Invitation(Base):
    """Single-use link that lets invited staff set a password. Only the token hash is stored."""

    __tablename__ = "invitations"

    id: Mapped[uuid.UUID] = _id()
    organization_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("organizations.id"))
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    email: Mapped[str] = mapped_column(String(254))
    role: Mapped[str] = mapped_column(RoleCode)
    service_area_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("service_areas.id", ondelete="SET NULL"))
    token_hash: Mapped[str] = mapped_column(CHAR(64), unique=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    accepted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    invited_by_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime] = _created_at()

    user: Mapped[User] = relationship(foreign_keys=[user_id])
    service_area: Mapped[ServiceArea | None] = relationship()


class AuditEvent(Base):
    __tablename__ = "audit_events"

    id: Mapped[uuid.UUID] = _id()
    organization_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("organizations.id"))
    actor_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    action: Mapped[str] = mapped_column(String(80))
    entity_type: Mapped[str] = mapped_column(String(40))
    entity_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    change_summary: Mapped[Any | None] = mapped_column(JSONB)
    request_id: Mapped[str | None] = mapped_column(String(64))
    ip_address: Mapped[str | None] = mapped_column(String(45))
    occurred_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
