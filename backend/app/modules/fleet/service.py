"""Collection vehicles and their drivers (proposal §5.1.3 municipal: "register and manage collection
vehicles and drivers"; task T3).

A vehicle belongs to one ward, has a capacity in kilograms (the route optimizer's capacity limit)
and optionally a driver (a collector account) and a depot: the start point when the driver is not
sharing GPS, and where the vehicle unloads when it is full. Admins manage every vehicle;
supervisors manage the vehicles of their wards.
"""

import uuid

from fastapi import Request
from sqlalchemy import exists, func, or_, select, update
from sqlalchemy.orm import Session

from ...errors import conflict, field_error, forbidden, not_found
from ...lib.audit import write_audit
from ...lib.authz import AuthContext, area_scope, assert_any_role, has_role
from ...lib.geo import point_sql
from ...lib.request_info import iso
from ...models import RoleAssignment, Route, ServiceArea, User, Vehicle
from .schemas import VehicleIn, VehiclePatch

LIVE = ("PUBLISHED", "IN_PROGRESS")
STAFF = ["ADMIN", "SUPERVISOR"]


def _rows(db: Session, query):
    return db.execute(query.add_columns(func.ST_Y(Vehicle.depot), func.ST_X(Vehicle.depot))).unique().all()


def _dto(v: Vehicle, lat: float | None, lng: float | None, live_route: Route | None) -> dict:
    return {
        "id": str(v.id),
        "registrationNumber": v.registration_number,
        "label": v.label,
        "capacityKg": v.capacity_kg,
        "status": v.status,
        "onRoute": {"id": str(live_route.id), "reference": f"RT-{live_route.number:04d}", "status": live_route.status} if live_route else None,
        "serviceArea": {"id": str(v.service_area.id), "code": v.service_area.code, "name": v.service_area.name},
        "driver": {"id": str(v.driver.id), "displayName": v.driver.display_name, "phone": v.driver.phone} if v.driver else None,
        "depot": {"latitude": lat, "longitude": lng} if lat is not None else None,
        "version": v.version,
        "createdAt": iso(v.created_at),
    }


def _live_routes(db: Session, vehicle_ids: list[uuid.UUID]) -> dict[uuid.UUID, Route]:
    if not vehicle_ids:
        return {}
    routes = db.scalars(select(Route).where(Route.vehicle_id.in_(vehicle_ids), Route.status.in_(LIVE))).unique().all()
    return {r.vehicle_id: r for r in routes}


def list_vehicles(db: Session, auth: AuthContext, service_area_id: uuid.UUID | None) -> list[dict]:
    assert_any_role(auth, STAFF)
    query = select(Vehicle).where(Vehicle.organization_id == auth.organization_id).order_by(Vehicle.registration_number)
    scope = area_scope(auth, STAFF)
    if scope != "ALL":
        query = query.where(Vehicle.service_area_id.in_(scope))
    if service_area_id:
        query = query.where(Vehicle.service_area_id == service_area_id)
    rows = _rows(db, query)
    live = _live_routes(db, [v.id for v, _, _ in rows])
    return [_dto(v, lat, lng, live.get(v.id)) for v, lat, lng in rows]


def get_vehicle(db: Session, auth: AuthContext, vehicle_id: uuid.UUID) -> dict:
    rows = _rows(db, select(Vehicle).where(Vehicle.id == vehicle_id, Vehicle.organization_id == auth.organization_id))
    if not rows or not has_role(auth, STAFF, rows[0][0].service_area_id):
        raise not_found("Vehicle not found.")
    v, lat, lng = rows[0]
    return _dto(v, lat, lng, _live_routes(db, [v.id]).get(v.id))


def drivers(db: Session, auth: AuthContext, service_area_id: uuid.UUID) -> list[dict]:
    """Active collectors who may drive in this ward, with the vehicle each already drives."""
    if not has_role(auth, STAFF, service_area_id):
        raise forbidden("You can only see drivers of your own wards.")
    users = db.scalars(
        select(User)
        .where(User.organization_id == auth.organization_id, User.status == "ACTIVE", _collector_in(service_area_id))
        .order_by(User.display_name)
    ).unique().all()
    ids = [u.id for u in users]
    driving = {v.driver_id: v for v in db.scalars(select(Vehicle).where(Vehicle.driver_id.in_(ids))).unique()} if users else {}
    on_route = {r.driver_id: r for r in db.scalars(select(Route).where(Route.driver_id.in_(ids), Route.status.in_(LIVE))).unique()} if users else {}
    return [
        {
            "id": str(u.id), "displayName": u.display_name, "phone": u.phone,
            "vehicle": {"id": str(driving[u.id].id), "registrationNumber": driving[u.id].registration_number} if u.id in driving else None,
            "onRoute": {"id": str(r.id), "reference": f"RT-{r.number:04d}", "status": r.status} if (r := on_route.get(u.id)) else None,
        }
        for u in users
    ]


def _collector_in(service_area_id: uuid.UUID):
    return exists().where(
        RoleAssignment.user_id == User.id, RoleAssignment.role == "COLLECTOR",
        or_(RoleAssignment.service_area_id.is_(None), RoleAssignment.service_area_id == service_area_id),
    )


def _check_area(db: Session, auth: AuthContext, service_area_id: uuid.UUID) -> None:
    area = db.scalar(select(ServiceArea).where(ServiceArea.id == service_area_id, ServiceArea.organization_id == auth.organization_id))
    if area is None or not area.active:
        raise field_error("serviceAreaId", "Choose an active ward.")
    if not has_role(auth, STAFF, service_area_id):
        raise forbidden("You can only manage vehicles of your own wards.")


def _check_driver(db: Session, auth: AuthContext, driver_id: uuid.UUID, service_area_id: uuid.UUID, vehicle_id: uuid.UUID | None) -> str | None:
    """Checks the driver may drive in this ward. If they drive another truck they move here: answers its registration."""
    driver = db.scalar(
        select(User).where(User.id == driver_id, User.organization_id == auth.organization_id, User.status == "ACTIVE", _collector_in(service_area_id))
    )
    if driver is None:
        raise field_error("driverId", "Choose an active collector who works in this ward.")
    other = db.scalar(select(Vehicle).where(Vehicle.driver_id == driver_id, Vehicle.id != vehicle_id) if vehicle_id else select(Vehicle).where(Vehicle.driver_id == driver_id))
    if other is None:
        return None
    # A collector drives one truck at a time. Choosing one who drives another truck moves them here and leaves
    # that truck without a driver, unless they are out on a route with it now.
    live = _live_routes(db, [other.id]).get(other.id)
    if live:
        raise field_error("driverId", f"{driver.display_name} is out on route RT-{live.number:04d} with {other.registration_number}. "
                                      "Choose another collector, or wait until that route ends.")
    db.execute(update(Vehicle).where(Vehicle.id == other.id).values(driver_id=None, version=Vehicle.version + 1, updated_at=func.now()))
    db.flush()
    return other.registration_number


def _check_registration(db: Session, auth: AuthContext, registration: str, vehicle_id: uuid.UUID | None) -> None:
    query = select(Vehicle.id).where(Vehicle.organization_id == auth.organization_id, func.upper(Vehicle.registration_number) == registration.upper())
    if vehicle_id:
        query = query.where(Vehicle.id != vehicle_id)
    if db.scalar(query):
        raise field_error("registrationNumber", "Another vehicle already has this registration number.")


def create_vehicle(db: Session, request: Request, auth: AuthContext, data: VehicleIn) -> dict:
    assert_any_role(auth, STAFF)
    _check_area(db, auth, data.service_area_id)
    _check_registration(db, auth, data.registration_number, None)
    moved_from = _check_driver(db, auth, data.driver_id, data.service_area_id, None) if data.driver_id else None
    vehicle = Vehicle(
        organization_id=auth.organization_id, service_area_id=data.service_area_id, registration_number=data.registration_number,
        label=data.label, capacity_kg=data.capacity_kg, status=data.status, driver_id=data.driver_id,
        depot=point_sql(data.depot.latitude, data.depot.longitude) if data.depot else None,
    )
    db.add(vehicle)
    db.flush()
    write_audit(
        db, request, organization_id=auth.organization_id, actor_id=auth.user_id, action="vehicle.created", entity_type="vehicle",
        entity_id=vehicle.id, changes={"registration": data.registration_number, "capacityKg": data.capacity_kg}
        | ({"driverMovedFrom": moved_from} if moved_from else {}),
    )
    db.commit()
    return get_vehicle(db, auth, vehicle.id)


def update_vehicle(db: Session, request: Request, auth: AuthContext, vehicle_id: uuid.UUID, data: VehiclePatch) -> dict:
    vehicle = db.scalar(select(Vehicle).where(Vehicle.id == vehicle_id, Vehicle.organization_id == auth.organization_id))
    if vehicle is None or not has_role(auth, STAFF, vehicle.service_area_id):
        raise not_found("Vehicle not found.")
    if vehicle.version != data.expected_version:
        raise conflict("This vehicle was changed by someone else. Reload and try again.", "VERSION_CONFLICT")
    sent = data.model_fields_set
    values: dict = {}
    area_id = data.service_area_id if "service_area_id" in sent and data.service_area_id else vehicle.service_area_id
    live = _live_routes(db, [vehicle.id]).get(vehicle.id)
    if live and (area_id != vehicle.service_area_id or ("driver_id" in sent and data.driver_id != vehicle.driver_id)
                 or ("status" in sent and data.status != "AVAILABLE")):
        raise conflict(
            f"This vehicle is on route RT-{live.number:04d}. Report a breakdown on the route, or finish or cancel it first.", "VEHICLE_ON_ROUTE"
        )
    if area_id != vehicle.service_area_id:
        _check_area(db, auth, area_id)
        values["service_area_id"] = area_id
    if data.registration_number and data.registration_number != vehicle.registration_number:
        _check_registration(db, auth, data.registration_number, vehicle.id)
        values["registration_number"] = data.registration_number
    for name in ("label", "capacity_kg", "status"):
        if name in sent and getattr(data, name) is not None:
            values[name] = getattr(data, name)
    moved_from = None
    if "driver_id" in sent:
        if data.driver_id and data.driver_id != vehicle.driver_id:
            moved_from = _check_driver(db, auth, data.driver_id, area_id, vehicle.id)
        elif data.driver_id:
            _check_driver(db, auth, data.driver_id, area_id, vehicle.id)
        values["driver_id"] = data.driver_id
    elif area_id != vehicle.service_area_id and vehicle.driver_id:
        _check_driver(db, auth, vehicle.driver_id, area_id, vehicle.id)
    if "depot" in sent:
        values["depot"] = point_sql(data.depot.latitude, data.depot.longitude) if data.depot else None
    if not values:
        return get_vehicle(db, auth, vehicle.id)
    result = db.execute(
        update(Vehicle).where(Vehicle.id == vehicle.id, Vehicle.version == vehicle.version)
        .values(**values, version=Vehicle.version + 1, updated_at=func.now())
    )
    if result.rowcount != 1:
        db.rollback()
        raise conflict("This vehicle was changed by someone else. Reload and try again.", "VERSION_CONFLICT")
    write_audit(
        db, request, organization_id=auth.organization_id, actor_id=auth.user_id, action="vehicle.updated", entity_type="vehicle",
        entity_id=vehicle.id, changes={k: (str(v) if isinstance(v, uuid.UUID) else v) for k, v in values.items() if k != "depot"} | ({"depot": "changed"} if "depot" in values else {})
        | ({"driverMovedFrom": moved_from} if moved_from else {}),
    )
    db.commit()
    db.expire_all()
    return get_vehicle(db, auth, vehicle.id)
