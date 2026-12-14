"""Collection zones (proposal §5.1.3: "Manage & update collection wards and collection zones").

Rules:
- a zone's boundary must be a valid polygon,
- active zones must not overlap, so every point belongs to at most one zone,
- a ward's outline is recomputed from its zones after every change.
"""

import json
import uuid

from fastapi import Request
from sqlalchemy import func, select, text, update
from sqlalchemy.orm import Session

from ...errors import AppError, conflict, field_error, not_found
from ...lib.audit import write_audit
from ...lib.authz import AuthContext, area_scope
from ...lib.geo import find_zone, multipolygon_sql, refresh_ward_boundary
from ...models import CollectionLocation, ServiceArea, Zone
from .schemas import ZoneCreateIn, ZoneUpdateIn, zone_dto


def _check_boundary(db: Session, boundary_sql, organization_id: uuid.UUID, ignore_zone_id: uuid.UUID | None = None) -> None:
    if not db.scalar(select(func.ST_IsValid(boundary_sql))):
        raise field_error("boundary", "The boundary crosses itself or is not a valid shape.")
    # Interiors intersect (touching edges is allowed).
    query = select(Zone.code).where(
        Zone.organization_id == organization_id,
        Zone.active.is_(True),
        func.ST_Relate(Zone.boundary, boundary_sql, "T********"),
    )
    if ignore_zone_id:
        query = query.where(Zone.id != ignore_zone_id)
    clash = db.scalars(query).all()
    if clash:
        raise AppError(409, "ZONE_OVERLAP", f"This boundary overlaps zone {', '.join(sorted(clash))}.", [{"field": "boundary", "message": "Zones must not overlap."}])


def _dto(db: Session, zone: Zone) -> dict:
    row = db.execute(
        select(
            func.ST_AsGeoJSON(Zone.boundary, 6),
            func.ST_Area(func.Geography(Zone.boundary)),
            select(func.count()).select_from(CollectionLocation).where(CollectionLocation.zone_id == Zone.id, CollectionLocation.active.is_(True)).scalar_subquery(),
        ).where(Zone.id == zone.id)
    ).one()
    return zone_dto(zone, json.loads(row[0]), row[1], row[2])


def list_zones(db: Session, auth: AuthContext, service_area_id: uuid.UUID | None, include_inactive: bool) -> list[dict]:
    query = select(Zone).where(Zone.organization_id == auth.organization_id).order_by(Zone.code)
    if service_area_id:
        query = query.where(Zone.service_area_id == service_area_id)
    if not include_inactive:
        query = query.where(Zone.active.is_(True))
    scope = area_scope(auth, ["ADMIN", "SUPERVISOR"])
    if scope != "ALL":
        query = query.where(Zone.service_area_id.in_(scope))
    return [_dto(db, z) for z in db.scalars(query).all()]


def create_zone(db: Session, request: Request, auth: AuthContext, data: ZoneCreateIn) -> dict:
    ward = db.scalar(
        select(ServiceArea).where(ServiceArea.id == data.service_area_id, ServiceArea.organization_id == auth.organization_id, ServiceArea.active.is_(True))
    )
    if ward is None:
        raise field_error("serviceAreaId", "Select a valid ward.")
    if db.scalar(select(Zone.id).where(Zone.organization_id == auth.organization_id, Zone.code == data.code)):
        raise conflict(f"Zone code {data.code} is already used.", "DUPLICATE")
    boundary = multipolygon_sql(data.boundary)
    _check_boundary(db, boundary, auth.organization_id)

    zone = Zone(organization_id=auth.organization_id, service_area_id=ward.id, code=data.code, name=data.name, boundary=boundary)
    db.add(zone)
    db.flush()
    _reassign_locations(db, auth.organization_id)
    refresh_ward_boundary(db, ward.id)
    write_audit(db, request, organization_id=auth.organization_id, actor_id=auth.user_id, action="zone.created", entity_type="zone", entity_id=zone.id, changes={"code": zone.code, "ward": ward.code})
    db.commit()
    db.refresh(zone)
    return _dto(db, zone)


def update_zone(db: Session, request: Request, auth: AuthContext, zone_id: uuid.UUID, data: ZoneUpdateIn) -> dict:
    zone = db.scalar(select(Zone).where(Zone.id == zone_id, Zone.organization_id == auth.organization_id))
    if zone is None:
        raise not_found("Zone not found.")
    if zone.version != data.expected_version:
        raise conflict("This zone was changed by someone else. Reload and try again.", "VERSION_CONFLICT")

    values: dict = {}
    changes: dict = {}
    if data.name is not None and data.name != zone.name:
        values["name"] = data.name
        changes["name"] = {"from": zone.name, "to": data.name}
    becomes_active = data.active if data.active is not None else zone.active
    if data.boundary is not None:
        values["boundary"] = multipolygon_sql(data.boundary)
        changes["boundary"] = "changed"
    if data.active is not None and data.active != zone.active:
        values["active"] = data.active
        changes["active"] = data.active
    if becomes_active and ("boundary" in values or values.get("active") is True):
        _check_boundary(db, values.get("boundary", zone.boundary), auth.organization_id, ignore_zone_id=zone.id)
    if not values:
        return _dto(db, zone)

    result = db.execute(
        update(Zone)
        .where(Zone.id == zone.id, Zone.version == data.expected_version)
        .values(version=Zone.version + 1, updated_at=func.now(), **values)
    )
    if result.rowcount != 1:
        db.rollback()
        raise conflict("This zone was changed by someone else. Reload and try again.", "VERSION_CONFLICT")
    if "boundary" in values or "active" in values:
        _reassign_locations(db, auth.organization_id)
        refresh_ward_boundary(db, zone.service_area_id)
    write_audit(db, request, organization_id=auth.organization_id, actor_id=auth.user_id, action="zone.updated", entity_type="zone", entity_id=zone.id, changes=changes)
    db.commit()
    db.refresh(zone)
    return _dto(db, zone)


def _reassign_locations(db: Session, organization_id: uuid.UUID) -> None:
    """After zones change, put every active location back into the zone that now contains it.

    A location whose point is no longer inside any zone keeps its ward and gets no zone.
    (A resident's own ward is not changed here; the resident updates it with PUT /me/location.)
    """
    db.flush()
    db.execute(
        text(
            """
            UPDATE collection_locations cl
            SET zone_id = z.id,
                service_area_id = COALESCE(z.service_area_id, cl.service_area_id)
            FROM collection_locations target
            LEFT JOIN LATERAL (
                SELECT zones.id, zones.service_area_id
                FROM zones JOIN service_areas sa ON sa.id = zones.service_area_id
                WHERE zones.organization_id = :org AND zones.active AND sa.active
                  AND ST_Covers(zones.boundary, target.location)
                ORDER BY ST_Area(zones.boundary)
                LIMIT 1
            ) AS z ON true
            WHERE cl.id = target.id AND target.organization_id = :org AND target.active
            """
        ),
        {"org": organization_id},
    )


def locate(db: Session, latitude: float, longitude: float) -> dict:
    """Which zone and ward a point is in (used by registration before sign-in)."""
    zone = find_zone(db, latitude, longitude)
    if zone is None:
        raise AppError(404, "OUTSIDE_SERVICE_AREA", "This location is outside the area we serve.")
    ward = zone.service_area
    return {
        "zone": {"id": str(zone.id), "code": zone.code, "name": zone.name},
        "serviceArea": {"id": str(ward.id), "code": ward.code, "name": ward.name},
    }
