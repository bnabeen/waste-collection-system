"""Collection locations: the points a collection vehicle serves (sysem-design.md §11.3, FR-CFG-04).

A resident's home location is created when they register with their location (proposal §5.3.1
step 1: "the system identifies the appropriate collection zone based on the registered location"),
and they can move it later. Staff can also add locations that belong to no account.
"""

import uuid

from fastapi import Request
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ...errors import AppError, conflict, field_error
from ...lib.audit import write_audit
from ...lib.authz import AuthContext, area_scope
from ...lib.geo import find_zone, point_sql
from ...models import CollectionLocation, User, Zone


def outside_service_area(field: str = "location") -> AppError:
    return field_error(field, "This location is outside the area we serve.")


def location_dto(db: Session, loc: CollectionLocation) -> dict:
    lat, lng = db.execute(select(func.ST_Y(loc.location), func.ST_X(loc.location))).one()
    return {
        "id": str(loc.id),
        "label": loc.label,
        "address": loc.address,
        "latitude": lat,
        "longitude": lng,
        "zone": {"id": str(loc.zone.id), "code": loc.zone.code, "name": loc.zone.name} if loc.zone else None,
        "serviceArea": {"id": str(loc.service_area.id), "code": loc.service_area.code, "name": loc.service_area.name},
        "resident": {"id": str(loc.resident.id), "displayName": loc.resident.display_name} if loc.resident else None,
        "active": loc.active,
        "version": loc.version,
    }


def add_home_location(
    db: Session, *, user: User, zone: Zone, latitude: float, longitude: float, address: str | None
) -> CollectionLocation:
    """Create a resident's home location in the given zone (the caller found the zone)."""
    loc = CollectionLocation(
        organization_id=user.organization_id,
        service_area_id=zone.service_area_id,
        zone_id=zone.id,
        resident_id=user.id,
        label=f"Home of {user.display_name}"[:120],
        address=address,
        location=point_sql(latitude, longitude),
    )
    db.add(loc)
    return loc


def list_locations(
    db: Session, auth: AuthContext, *, service_area_id: uuid.UUID | None, zone_id: uuid.UUID | None, limit: int
) -> list[dict]:
    query = (
        select(CollectionLocation)
        .where(CollectionLocation.organization_id == auth.organization_id, CollectionLocation.active.is_(True))
        .order_by(CollectionLocation.created_at.desc())
        .limit(limit)
    )
    if service_area_id:
        query = query.where(CollectionLocation.service_area_id == service_area_id)
    if zone_id:
        query = query.where(CollectionLocation.zone_id == zone_id)
    scope = area_scope(auth, ["ADMIN", "SUPERVISOR"])
    if scope != "ALL":
        query = query.where(CollectionLocation.service_area_id.in_(scope))
    return [location_dto(db, loc) for loc in db.scalars(query).all()]


def create_location(
    db: Session, request: Request, auth: AuthContext, *, label: str, address: str | None, latitude: float, longitude: float
) -> dict:
    """Staff add a collection point (for example a shared bin spot) that belongs to no account."""
    zone = find_zone(db, latitude, longitude, auth.organization_id)
    if zone is None:
        raise outside_service_area()
    loc = CollectionLocation(
        organization_id=auth.organization_id,
        service_area_id=zone.service_area_id,
        zone_id=zone.id,
        label=label,
        address=address,
        location=point_sql(latitude, longitude),
    )
    db.add(loc)
    db.flush()
    write_audit(db, request, organization_id=auth.organization_id, actor_id=auth.user_id, action="location.created", entity_type="collection_location", entity_id=loc.id, changes={"zone": zone.code})
    db.commit()
    db.refresh(loc)
    return location_dto(db, loc)


def _home(db: Session, user_id: uuid.UUID) -> CollectionLocation | None:
    return db.scalar(select(CollectionLocation).where(CollectionLocation.resident_id == user_id, CollectionLocation.active.is_(True)))


def get_my_location(db: Session, auth: AuthContext) -> dict | None:
    loc = _home(db, auth.user_id)
    return location_dto(db, loc) if loc else None


def set_my_location(
    db: Session, request: Request, auth: AuthContext, *, latitude: float, longitude: float, address: str | None
) -> dict:
    """A resident sets or moves their home location. If it is in another ward, their ward changes too."""
    zone = find_zone(db, latitude, longitude, auth.organization_id)
    if zone is None:
        raise outside_service_area()
    user = db.get_one(User, auth.user_id)
    resident_roles = [a for a in user.role_assignments if a.role == "RESIDENT"]
    if not resident_roles:
        raise conflict("Only residents have a home collection location.", "INVALID_STATE")

    loc = _home(db, user.id)
    if loc is None:
        loc = add_home_location(db, user=user, zone=zone, latitude=latitude, longitude=longitude, address=address)
    else:
        loc.location = point_sql(latitude, longitude)
        loc.zone_id = zone.id
        loc.service_area_id = zone.service_area_id
        loc.address = address
        loc.version += 1

    ward_changed = any(a.service_area_id != zone.service_area_id for a in resident_roles)
    for assignment in resident_roles:
        assignment.service_area_id = zone.service_area_id
        assignment.scope_kind = "SERVICE_AREA"
    if ward_changed:
        user.version += 1
    db.flush()
    write_audit(
        db,
        request,
        organization_id=auth.organization_id,
        actor_id=auth.user_id,
        action="location.home_set",
        entity_type="collection_location",
        entity_id=loc.id,
        changes={"zone": zone.code, "wardChanged": ward_changed},
    )
    db.commit()
    db.refresh(loc)
    return location_dto(db, loc)


