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
from datetime import UTC, date, datetime, time
from typing import Any

from geoalchemy2 import Geometry
from sqlalchemy import BigInteger, Boolean, CHAR, Date, DateTime, Time, Enum, Float, ForeignKey, Integer, SmallInteger, String, Text, func
from sqlalchemy.dialects.postgresql import ARRAY, JSONB, UUID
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


# GPS coordinates (WGS 84). Spatial indexes are created by the migrations.
MultiPolygon = Geometry("MULTIPOLYGON", srid=4326, spatial_index=False)
Point = Geometry("POINT", srid=4326, spatial_index=False)


class ServiceArea(Base):
    """A ward. Its boundary is the union of its active zones."""

    __tablename__ = "service_areas"

    id: Mapped[uuid.UUID] = _id()
    organization_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("organizations.id"))
    code: Mapped[str] = mapped_column(String(20))
    name: Mapped[str] = mapped_column(String(80))
    time_zone: Mapped[str] = mapped_column(String(64), default="Asia/Kathmandu")
    boundary: Mapped[Any | None] = mapped_column(MultiPolygon)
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


class Zone(Base):
    """A collection zone inside a ward, with its boundary on the map (proposal §4.1)."""

    __tablename__ = "zones"

    id: Mapped[uuid.UUID] = _id()
    organization_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("organizations.id"))
    service_area_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("service_areas.id"))
    code: Mapped[str] = mapped_column(String(20))
    name: Mapped[str] = mapped_column(String(80))
    boundary: Mapped[Any] = mapped_column(MultiPolygon)
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    version: Mapped[int] = mapped_column(Integer, default=1)
    created_at: Mapped[datetime] = _created_at()
    updated_at: Mapped[datetime] = _updated_at()

    service_area: Mapped[ServiceArea] = relationship(lazy="joined")


class CollectionLocation(Base):
    """A point the collection vehicle serves: a resident's home or a point added by staff."""

    __tablename__ = "collection_locations"

    id: Mapped[uuid.UUID] = _id()
    organization_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("organizations.id"))
    service_area_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("service_areas.id"))
    zone_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("zones.id", ondelete="SET NULL"))
    resident_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    label: Mapped[str] = mapped_column(String(120))
    address: Mapped[str | None] = mapped_column(String(255))
    location: Mapped[Any] = mapped_column(Point)
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    version: Mapped[int] = mapped_column(Integer, default=1)
    created_at: Mapped[datetime] = _created_at()
    updated_at: Mapped[datetime] = _updated_at()

    service_area: Mapped[ServiceArea] = relationship(lazy="joined")
    zone: Mapped[Zone | None] = relationship(lazy="joined")
    resident: Mapped[User | None] = relationship()


class Report(Base):
    """A citizen's request for extra collection or report of a waste problem (proposal §5.1.3)."""

    __tablename__ = "reports"

    id: Mapped[uuid.UUID] = _id()
    number: Mapped[int] = mapped_column(BigInteger, server_default=func.nextval("report_number_seq"))
    organization_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("organizations.id"))
    service_area_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("service_areas.id"))
    zone_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("zones.id", ondelete="SET NULL"))
    reporter_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    category: Mapped[str] = mapped_column(String(40))
    description: Mapped[str] = mapped_column(String(1000))
    waste_amount: Mapped[str] = mapped_column(String(10))
    location: Mapped[Any] = mapped_column(Point)
    location_accuracy_m: Mapped[float | None] = mapped_column(Float)
    location_source: Mapped[str] = mapped_column(String(10))
    captured_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    status: Mapped[str] = mapped_column(String(20), default="SUBMITTED")
    urgency: Mapped[int | None] = mapped_column(SmallInteger)
    verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    verified_by_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))
    assigned_to_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))
    closed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    version: Mapped[int] = mapped_column(Integer, default=1)
    created_at: Mapped[datetime] = _created_at()
    updated_at: Mapped[datetime] = _updated_at()

    service_area: Mapped[ServiceArea] = relationship(lazy="joined")
    zone: Mapped[Zone | None] = relationship(lazy="joined")
    reporter: Mapped[User] = relationship(foreign_keys=[reporter_id], lazy="joined")
    assigned_to: Mapped[User | None] = relationship(foreign_keys=[assigned_to_id])
    photos: Mapped[list["ReportPhoto"]] = relationship(back_populates="report", order_by="ReportPhoto.created_at")
    events: Mapped[list["ReportEvent"]] = relationship(order_by="ReportEvent.created_at")


class ReportEvent(Base):
    """One step in a report's history. `internal_note` is never sent to the citizen."""

    __tablename__ = "report_events"

    id: Mapped[uuid.UUID] = _id()
    report_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("reports.id", ondelete="CASCADE"))
    actor_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))
    event_type: Mapped[str] = mapped_column(String(30))
    from_status: Mapped[str | None] = mapped_column(String(20))
    to_status: Mapped[str | None] = mapped_column(String(20))
    public_message: Mapped[str | None] = mapped_column(String(500))
    internal_note: Mapped[str | None] = mapped_column(String(1000))
    created_at: Mapped[datetime] = _created_at()


class ReportPhoto(Base):
    """A photo file kept privately in UPLOAD_DIR. `report_id` is empty until a report claims it."""

    __tablename__ = "report_photos"

    id: Mapped[uuid.UUID] = _id()
    organization_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("organizations.id"))
    report_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("reports.id", ondelete="CASCADE"))
    uploaded_by_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    storage_key: Mapped[str] = mapped_column(String(80))
    mime_type: Mapped[str] = mapped_column(String(30))
    size_bytes: Mapped[int] = mapped_column(Integer)
    sha256: Mapped[str] = mapped_column(CHAR(64))
    created_at: Mapped[datetime] = _created_at()

    report: Mapped[Report | None] = relationship(back_populates="photos")


class VehiclePosition(Base):
    """One GPS reading from a collector's phone, kept whether or not it passed the filter (V5, S-2)."""

    __tablename__ = "vehicle_positions"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    organization_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("organizations.id"))
    collector_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    trip_id: Mapped[uuid.UUID | None] = mapped_column()
    location: Mapped[Any] = mapped_column(Point)
    accuracy_m: Mapped[float] = mapped_column(Float)
    speed_mps: Mapped[float | None] = mapped_column(Float)
    heading_deg: Mapped[float | None] = mapped_column(Float)
    recorded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    received_at: Mapped[datetime] = _created_at()
    accepted: Mapped[bool] = mapped_column()
    reject_reason: Mapped[str | None] = mapped_column(String(20))


LineString = Geometry("LINESTRING", srid=4326, spatial_index=False)


class Vehicle(Base):
    """A collection vehicle (proposal §5.1.3 municipal; task T3). `depot` is where it starts without
    GPS and where it unloads when full."""

    __tablename__ = "vehicles"

    id: Mapped[uuid.UUID] = _id()
    organization_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("organizations.id"))
    service_area_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("service_areas.id"))
    registration_number: Mapped[str] = mapped_column(String(20))
    label: Mapped[str] = mapped_column(String(80))
    capacity_kg: Mapped[int] = mapped_column(Integer)
    status: Mapped[str] = mapped_column(String(20), default="AVAILABLE")
    driver_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    depot: Mapped[Any | None] = mapped_column(Point)
    version: Mapped[int] = mapped_column(Integer, default=1)
    created_at: Mapped[datetime] = _created_at()
    updated_at: Mapped[datetime] = _updated_at()

    service_area: Mapped[ServiceArea] = relationship(lazy="joined")
    driver: Mapped[User | None] = relationship(lazy="joined")


class Route(Base):
    """One vehicle's collection run (algorithm stages 3–5)."""

    __tablename__ = "routes"

    id: Mapped[uuid.UUID] = _id()
    number: Mapped[int] = mapped_column(BigInteger, server_default=func.nextval("route_number_seq"))
    organization_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("organizations.id"))
    service_area_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("service_areas.id"))
    vehicle_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("vehicles.id"))
    driver_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    status: Mapped[str] = mapped_column(String(20), default="PROPOSED")
    revision: Mapped[int] = mapped_column(Integer, default=1)
    shift_start: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    shift_end: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    capacity_kg: Mapped[int] = mapped_column(Integer)
    settings: Mapped[Any] = mapped_column(JSONB, default=dict)
    path: Mapped[Any | None] = mapped_column(LineString)
    created_by_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))
    published_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    version: Mapped[int] = mapped_column(Integer, default=1)
    created_at: Mapped[datetime] = _created_at()
    updated_at: Mapped[datetime] = _updated_at()

    service_area: Mapped[ServiceArea] = relationship(lazy="joined")
    vehicle: Mapped[Vehicle] = relationship(lazy="joined")
    driver: Mapped[User] = relationship(foreign_keys=[driver_id], lazy="joined")
    stops: Mapped[list["RouteStop"]] = relationship(order_by="RouteStop.sequence", back_populates="route")
    revisions: Mapped[list["RouteRevision"]] = relationship(order_by="RouteRevision.revision")


class RouteRevision(Base):
    __tablename__ = "route_revisions"

    id: Mapped[uuid.UUID] = _id()
    route_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("routes.id", ondelete="CASCADE"))
    revision: Mapped[int] = mapped_column(Integer)
    reason: Mapped[str] = mapped_column(String(30))
    incident_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("route_incidents.id", ondelete="SET NULL"))
    created_by_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))
    start: Mapped[Any] = mapped_column(Point)
    start_source: Mapped[str] = mapped_column(String(10))
    distance_m: Mapped[float] = mapped_column(Float)
    duration_s: Mapped[float] = mapped_column(Float)
    load_kg: Mapped[float] = mapped_column(Float)
    distance_source: Mapped[str] = mapped_column(String(10))
    unassigned: Mapped[Any] = mapped_column(JSONB, default=list)
    notes: Mapped[Any] = mapped_column(JSONB, default=list)
    created_at: Mapped[datetime] = _created_at()


class RouteStop(Base):
    __tablename__ = "route_stops"

    id: Mapped[uuid.UUID] = _id()
    route_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("routes.id", ondelete="CASCADE"))
    revision: Mapped[int] = mapped_column(Integer)
    sequence: Mapped[int] = mapped_column(Integer)
    kind: Mapped[str] = mapped_column(String(10), default="COLLECT")
    label: Mapped[str] = mapped_column(String(160))
    location: Mapped[Any] = mapped_column(Point)
    demand_kg: Mapped[float] = mapped_column(Float)
    priority: Mapped[float] = mapped_column(Float)
    service_s: Mapped[float] = mapped_column(Float)
    leg_distance_m: Mapped[float] = mapped_column(Float)
    leg_duration_s: Mapped[float] = mapped_column(Float)
    planned_arrival: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    status: Mapped[str] = mapped_column(String(10), default="PENDING")
    arrived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    collected_kg: Mapped[float | None] = mapped_column(Float)
    note: Mapped[str | None] = mapped_column(String(500))

    route: Mapped[Route] = relationship(back_populates="stops")
    items: Mapped[list["RouteStopItem"]] = relationship(lazy="selectin")


class RouteStopItem(Base):
    __tablename__ = "route_stop_items"

    id: Mapped[uuid.UUID] = _id()
    stop_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("route_stops.id", ondelete="CASCADE"))
    report_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("reports.id", ondelete="CASCADE"))
    location_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("collection_locations.id", ondelete="CASCADE"))
    demand_kg: Mapped[float] = mapped_column(Float)
    priority: Mapped[float] = mapped_column(Float)
    reserved: Mapped[bool] = mapped_column(Boolean, default=False)


class RouteIncident(Base):
    """A problem on the road reported by a driver or staff, or detected by the system (stage 5)."""

    __tablename__ = "route_incidents"

    id: Mapped[uuid.UUID] = _id()
    organization_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("organizations.id"))
    service_area_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("service_areas.id"))
    route_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("routes.id", ondelete="CASCADE"))
    kind: Mapped[str] = mapped_column(String(30))
    reported_by_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))
    note: Mapped[str | None] = mapped_column(String(500))
    location: Mapped[Any | None] = mapped_column(Point)
    radius_m: Mapped[float | None] = mapped_column(Float)
    delay_minutes: Mapped[int | None] = mapped_column(Integer)
    load_percent: Mapped[int | None] = mapped_column(Integer)
    report_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("reports.id", ondelete="SET NULL"))
    status: Mapped[str] = mapped_column(String(10), default="OPEN")
    outcome: Mapped[str | None] = mapped_column(String(500))
    created_at: Mapped[datetime] = _created_at()
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    reported_by: Mapped[User | None] = relationship(lazy="joined")


class Notification(Base):
    """One message for one person (in-app inbox, task T14). Written in the same transaction as the
    change it reports. `push_state` follows the phone push (T18, `notifications/push.py`): empty = not handled
    yet, then SENT, FAILED, EXPIRED (too old to be useful) or NO_DEVICE."""

    __tablename__ = "notifications"

    id: Mapped[uuid.UUID] = _id()
    organization_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("organizations.id"))
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    kind: Mapped[str] = mapped_column(String(30))
    title: Mapped[str] = mapped_column(String(120))
    body: Mapped[str] = mapped_column(String(500))
    report_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("reports.id", ondelete="CASCADE"))
    route_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("routes.id", ondelete="CASCADE"))
    created_at: Mapped[datetime] = _created_at()
    read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    push_state: Mapped[str | None] = mapped_column(String(20))
    push_attempts: Mapped[int] = mapped_column(SmallInteger, default=0)
    push_next_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class PushToken(Base):
    """A phone that can receive push messages (its Firebase token). It belongs to a sign-in: signing out,
    or an admin revoking the session, stops the pushes to that phone."""

    __tablename__ = "push_tokens"

    id: Mapped[uuid.UUID] = _id()
    session_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("sessions.id", ondelete="CASCADE"), unique=True)
    token: Mapped[str] = mapped_column(String(4096), unique=True)
    platform: Mapped[str] = mapped_column(String(10))
    created_at: Mapped[datetime] = _created_at()
    updated_at: Mapped[datetime] = _updated_at()


class PickupSchedule(Base):
    """Which days the truck comes to a zone (task T17): weekly on some weekdays (1 = Monday ... 7 = Sunday,
    from `starts_on`, until `ends_on` if set) or once (`starts_on` = `ends_on`). Times are Kathmandu time."""

    __tablename__ = "pickup_schedules"

    id: Mapped[uuid.UUID] = _id()
    organization_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("organizations.id"))
    zone_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("zones.id"))
    waste_type: Mapped[str] = mapped_column(String(20))
    kind: Mapped[str] = mapped_column(String(10))
    weekdays: Mapped[list[int]] = mapped_column(ARRAY(SmallInteger), default=list)
    starts_on: Mapped[date] = mapped_column(Date)
    ends_on: Mapped[date | None] = mapped_column(Date)
    window_start: Mapped[time] = mapped_column(Time)
    window_end: Mapped[time] = mapped_column(Time)
    note: Mapped[str | None] = mapped_column(String(200))
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    version: Mapped[int] = mapped_column(Integer, default=1)
    created_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime] = _created_at()
    updated_at: Mapped[datetime] = _updated_at()

    zone: Mapped[Zone] = relationship(lazy="joined")
    cancellations: Mapped[list["PickupCancellation"]] = relationship(lazy="selectin", cascade="all, delete-orphan", order_by="PickupCancellation.service_date")


class PickupCancellation(Base):
    """One date of a schedule that will not happen, with the reason residents are shown."""

    __tablename__ = "pickup_cancellations"

    id: Mapped[uuid.UUID] = _id()
    schedule_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("pickup_schedules.id", ondelete="CASCADE"))
    service_date: Mapped[date] = mapped_column(Date)
    reason: Mapped[str] = mapped_column(String(200))
    created_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime] = _created_at()


class PickupReminder(Base):
    """Marks that the residents were reminded of one pickup date, so nobody is reminded twice."""

    __tablename__ = "pickup_reminders"

    id: Mapped[uuid.UUID] = _id()
    schedule_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("pickup_schedules.id", ondelete="CASCADE"))
    service_date: Mapped[date] = mapped_column(Date)
    created_at: Mapped[datetime] = _created_at()
