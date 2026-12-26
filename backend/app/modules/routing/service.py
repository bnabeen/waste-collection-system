"""Collection routes: planning, publishing, driving and dynamic re-optimization.

Proposal §5.3.1 steps 3–6 and §5.3.3 steps 1–5 (tasks T7, T9, T11, T15, T16):

1. Preprocessing: the vehicle's current GPS position (or its depot), the verified citizen requests
   of the ward that are not on a live route yet, optionally the zone's households for the regular
   door-to-door round, and the vehicle's capacity.
2. Priority: each request's stage 2 score (`reports/priority.py`), recomputed at planning time
   because the waiting-time factor grows with the clock.
3. Demand aggregation: `clustering.cluster`.
4. Route optimization: `distances.matrix` (OSRM or estimate) and `optimizer.solve` (OR-Tools).
   The plan is a PROPOSED route; staff review it (and may reorder or remove stops) and publish it
   to the driver (sysem-design.md FR-RTE-05).
5. Dynamic re-optimization (`reoptimize`): on a new high-priority request, road blockage, vehicle
   breakdown, significant delay or capacity threshold, the remaining stops are re-planned from the
   vehicle's position. Completed, skipped and current (arrived) stops never change. The revised
   route goes straight to the driver, as the proposal says, and staff can still review and modify
   it; each revision is kept with its reason.

Team assumptions (not in the proposal; explain in the report):
* Estimated waste: small 10 kg, medium 25 kg, large 60 kg; a household on the regular round 5 kg.
* Service time at a stop: 60 s plus 45 s per request or household collected there.
* A request is "high priority" for re-routing when its score is at least 50 of 100.
* A vehicle is "significantly delayed" when it reaches a stop more than 15 minutes after the plan.
* A full vehicle (load at or above 90 %) unloads at its depot before continuing, which takes 10 min.
* A live route ends on its own one hour after its shift ends; stops not reached go back to the waiting list.
"""

import json
import logging
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from fastapi import Request
from sqlalchemy import exists, func, or_, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ...config import get_settings
from ...errors import conflict, field_error, forbidden, not_found
from ...lib.audit import write_audit
from ...lib.authz import AuthContext, area_scope, assert_any_role, has_role
from ...lib.geo import point_sql
from ...lib.request_info import iso, utcnow
from ...models import (
    CollectionLocation, Report, ReportEvent, RoleAssignment, Route, RouteIncident, RouteRevision, RouteStop, RouteStopItem, ServiceArea,
    User, Vehicle, VehiclePosition,
)
from ..reports.categories import CATEGORY_LABEL
from ..reports.priority import priority
from ..notifications.service import notify_report, notify_staff, notify_user
from ..reports.service import _missed_nearby, reference
from . import clustering, distances, optimizer
from .schemas import IncidentIn, OrderIn, PlanIn, ReoptimizeIn, SkipIn, StopDoneIn

log = logging.getLogger("safairoute.routing")

STAFF = ["ADMIN", "SUPERVISOR"]
LIVE = ("PUBLISHED", "IN_PROGRESS")
KATHMANDU = ZoneInfo("Asia/Kathmandu")
WASTE_KG = {"SMALL": 10, "MEDIUM": 25, "LARGE": 60}
HOUSEHOLD_KG = 5
SERVICE_BASE_S = 60
SERVICE_PER_ITEM_S = 45
UNLOAD_SERVICE_S = 600
HIGH_PRIORITY_SCORE = 50
DELAY_THRESHOLD = timedelta(minutes=15)
CAPACITY_THRESHOLD_PERCENT = 90
GPS_FRESH = timedelta(minutes=30)
LIVE_POSITION = timedelta(minutes=10)
DEFAULT_SHIFT = timedelta(hours=8)
MAX_SHIFT = timedelta(hours=16)
SHIFT_GRACE = timedelta(hours=1)  # a live route ends on its own this long after its shift (team assumption)
DEFAULT_BLOCKAGE_RADIUS_M = 50
PLANNABLE_REPORTS = ("VERIFIED", "ASSIGNED")

REASON_LABEL = {
    "INITIAL": "First plan",
    "NEW_HIGH_PRIORITY_REQUEST": "New high-priority request",
    "ROAD_BLOCKAGE": "Road blockage",
    "VEHICLE_BREAKDOWN": "Vehicle breakdown",
    "DELAY": "Significant delay",
    "CAPACITY_THRESHOLD": "Vehicle nearly full",
    "MANUAL_EDIT": "Edited by staff",
    "MANUAL_REOPTIMIZE": "Re-optimized by staff",
}


def route_ref(route: Route) -> str:
    return f"RT-{route.number:04d}"


def _settings():
    return get_settings()


# ───────── Step 1–2: demand (what is waiting to be collected) ─────────


def _reserved_reports():
    return select(RouteStopItem.report_id).where(RouteStopItem.reserved, RouteStopItem.report_id.is_not(None))


def _reserved_locations():
    return select(RouteStopItem.location_id).where(RouteStopItem.reserved, RouteStopItem.location_id.is_not(None))


def _report_demands(db: Session, organization_id: uuid.UUID, service_area_id: uuid.UUID, report_ids: list[uuid.UUID] | None = None,
                    include_reserved: bool = False) -> list[clustering.Demand]:
    """Verified, open requests of the ward with their stage 2 priority score, as demands."""
    query = (
        select(Report, func.ST_Y(Report.location), func.ST_X(Report.location), _missed_nearby())
        .where(Report.organization_id == organization_id, Report.service_area_id == service_area_id, Report.status.in_(PLANNABLE_REPORTS))
    )
    if report_ids is not None:
        query = query.where(Report.id.in_(report_ids))
    if not include_reserved:
        query = query.where(Report.id.not_in(_reserved_reports()))
    now = utcnow()
    demands = []
    for r, lat, lng, missed in db.execute(query).unique().all():
        score = priority(
            urgency=r.urgency or 1, verified_at=r.verified_at or r.created_at, now=now, waste_amount=r.waste_amount,
            category=r.category, missed_nearby=missed,
        )[0]
        demands.append(clustering.Demand(
            f"report:{r.id}", lat, lng, WASTE_KG[r.waste_amount], score,
            f"{reference(r.number)} {CATEGORY_LABEL[r.category].lower()}", (r.verified_at or r.created_at).timestamp(),
        ))
    return demands


def _household_demands(db: Session, organization_id: uuid.UUID, service_area_id: uuid.UUID, zone_ids: list[uuid.UUID],
                       location_ids: list[uuid.UUID] | None = None, include_reserved: bool = False) -> list[clustering.Demand]:
    query = (
        select(CollectionLocation, func.ST_Y(CollectionLocation.location), func.ST_X(CollectionLocation.location))
        .where(CollectionLocation.organization_id == organization_id, CollectionLocation.service_area_id == service_area_id,
               CollectionLocation.active)
    )
    if zone_ids:
        query = query.where(CollectionLocation.zone_id.in_(zone_ids))
    if location_ids is not None:
        query = query.where(CollectionLocation.id.in_(location_ids))
    if not include_reserved:
        query = query.where(CollectionLocation.id.not_in(_reserved_locations()))
    return [
        clustering.Demand(f"location:{loc.id}", lat, lng, HOUSEHOLD_KG, 0, loc.label, loc.created_at.timestamp())
        for loc, lat, lng in db.execute(query).unique().all()
    ]


def _demands_of_items(db: Session, route: Route, items: list[RouteStopItem]) -> list[clustering.Demand]:
    """The demands behind existing stops, with priorities recomputed now."""
    report_ids = [i.report_id for i in items if i.report_id]
    location_ids = [i.location_id for i in items if i.location_id]
    out = []
    if report_ids:
        out += _report_demands(db, route.organization_id, route.service_area_id, report_ids, include_reserved=True)
    if location_ids:
        out += _household_demands(db, route.organization_id, route.service_area_id, [], location_ids, include_reserved=True)
    return out


def _parse_key(key: str) -> tuple[str, uuid.UUID]:
    kind, raw = key.split(":", 1)
    return kind, uuid.UUID(raw)


# ───────── Where the vehicle is ─────────


def _driver_position(db: Session, driver_id: uuid.UUID, within: timedelta) -> tuple[float, float, datetime] | None:
    row = db.execute(
        select(func.ST_Y(VehiclePosition.location), func.ST_X(VehiclePosition.location), VehiclePosition.recorded_at)
        .where(VehiclePosition.collector_id == driver_id, VehiclePosition.accepted, VehiclePosition.recorded_at > utcnow() - within)
        .order_by(VehiclePosition.recorded_at.desc()).limit(1)
    ).first()
    return (row[0], row[1], row[2]) if row else None


def _depot(db: Session, vehicle: Vehicle) -> tuple[float, float] | None:
    if vehicle.depot is None:
        return None
    row = db.execute(select(func.ST_Y(Vehicle.depot), func.ST_X(Vehicle.depot)).where(Vehicle.id == vehicle.id)).first()
    return (row[0], row[1]) if row and row[0] is not None else None


def _point(db: Session, geometry_column, where) -> tuple[float, float]:
    row = db.execute(select(func.ST_Y(geometry_column), func.ST_X(geometry_column)).where(where)).first()
    return row[0], row[1]


# ───────── Step 3–4: build a plan ─────────


@dataclass
class PlannedStop:
    cluster: clustering.Cluster
    arrival_s: float
    leg_distance_m: float
    leg_duration_s: float
    service_s: float
    kind: str = "COLLECT"


@dataclass
class Plan:
    stops: list[PlannedStop]
    unassigned: list[dict]
    distance_m: float
    duration_s: float
    load_kg: float
    source: str
    notes: list[str] = field(default_factory=list)


def _service_s(c: clustering.Cluster) -> float:
    return SERVICE_BASE_S + SERVICE_PER_ITEM_S * len(c.members)


def _unassigned(c: clustering.Cluster, reason: str) -> dict:
    return {
        "label": c.label(), "demandKg": round(c.demand_kg, 1), "priority": round(c.priority, 1), "reason": reason,
        "items": [m.key for m in c.members],
        "location": {"latitude": c.point.latitude, "longitude": c.point.longitude},
    }


def _blockages(db: Session, service_area_id: uuid.UUID) -> list[distances.Blockage]:
    rows = db.execute(
        select(func.ST_Y(RouteIncident.location), func.ST_X(RouteIncident.location), RouteIncident.radius_m)
        .where(RouteIncident.service_area_id == service_area_id, RouteIncident.kind == "ROAD_BLOCKAGE", RouteIncident.status == "OPEN")
    ).all()
    return [distances.Blockage(lat, lng, r) for lat, lng, r in rows]


def build_plan(start: tuple[float, float], clusters: list[clustering.Cluster], *, capacity_kg: float, horizon_s: float,
               blockages: list[distances.Blockage]) -> Plan:
    """Stage 4 on prepared clusters: road matrix, blockages, OR-Tools. Pure apart from the OSRM call."""
    settings = _settings()
    unassigned: list[dict] = []
    reachable = []
    for c in clusters:
        if any(distances.inside(b, (c.point.latitude, c.point.longitude)) for b in blockages):
            unassigned.append(_unassigned(c, "Inside a reported road blockage."))
        else:
            reachable.append(c)
    notes: list[str] = []
    if not reachable:
        return Plan([], unassigned, 0, 0, 0, "OSRM" if settings.osrm_url else "ESTIMATE", notes)
    points = [start] + [(c.point.latitude, c.point.longitude) for c in reachable]
    m = distances.matrix(points, settings.osrm_url)
    if m.note:
        notes.append(m.note)
    if blockages:
        slowed = distances.apply_blockages(m, points, blockages)
        notes.append(
            f"{len(blockages)} open road blockage(s): {slowed} leg(s) crossing them were avoided where possible "
            "(checked along the straight line between stops)."
        )
    stops = [optimizer.Stop(c.demand_kg, c.priority, _service_s(c)) for c in reachable]
    solution = optimizer.solve(stops, m.distance_m, m.duration_s, capacity_kg=capacity_kg, horizon_s=horizon_s,
                               time_limit_s=settings.routing_time_limit_s)
    planned, prev = [], 0
    for i, arrival in zip(solution.order, solution.arrival_s, strict=True):
        node = i + 1
        planned.append(PlannedStop(reachable[i], arrival, m.distance_m[prev][node], m.duration_s[prev][node], stops[i].service_s))
        prev = node
    for i in solution.dropped:
        unassigned.append(_unassigned(reachable[i], "Did not fit in the vehicle's remaining capacity or before the shift ends."))
    return Plan(planned, unassigned, solution.distance_m, solution.duration_s, solution.load_kg, m.source, notes)


def _linestring(points: list[tuple[float, float]]):
    if len(points) < 2:
        return None
    return func.ST_GeomFromText("LINESTRING(" + ", ".join(f"{lng} {lat}" for lat, lng in points) + ")", 4326)


def _path(start: tuple[float, float], stop_points: list[tuple[float, float]]):
    """The road line from the start through the stops (OSRM), or straight lines without it."""
    points = [start] + stop_points
    road = distances.osrm_path(_settings().osrm_url, points)
    return _linestring(road or points)


def _write_stops(db: Session, route: Route, revision: int, first_sequence: int, start_time: datetime, plan: Plan, reserved: bool,
                 prefix: list[PlannedStop] | None = None) -> list[RouteStop]:
    written = []
    for n, ps in enumerate((prefix or []) + plan.stops):
        c = ps.cluster
        stop = RouteStop(
            route_id=route.id, revision=revision, sequence=first_sequence + n, kind=ps.kind, label=c.label() if ps.kind == "COLLECT" else c.point.label,
            location=point_sql(c.point.latitude, c.point.longitude), demand_kg=round(c.demand_kg, 1) if ps.kind == "COLLECT" else 0,
            priority=round(c.priority, 1) if ps.kind == "COLLECT" else 0, service_s=ps.service_s, leg_distance_m=ps.leg_distance_m,
            leg_duration_s=ps.leg_duration_s, planned_arrival=start_time + timedelta(seconds=ps.arrival_s), status="PENDING",
        )
        db.add(stop)
        db.flush()
        if ps.kind == "COLLECT":
            for m in c.members:
                kind, ref_id = _parse_key(m.key)
                db.add(RouteStopItem(
                    stop_id=stop.id, report_id=ref_id if kind == "report" else None, location_id=ref_id if kind == "location" else None,
                    demand_kg=m.demand_kg, priority=round(m.priority, 1), reserved=reserved,
                ))
        written.append(stop)
    db.flush()
    return written


def _revision(db: Session, route: Route, revision: int, reason: str, start: tuple[float, float], start_source: str, plan: Plan,
              actor_id: uuid.UUID | None, incident_id: uuid.UUID | None, extra_notes: list[str] | None = None) -> None:
    db.add(RouteRevision(
        route_id=route.id, revision=revision, reason=reason, incident_id=incident_id, created_by_id=actor_id,
        start=point_sql(*start), start_source=start_source, distance_m=round(plan.distance_m, 1), duration_s=round(plan.duration_s, 1),
        load_kg=round(plan.load_kg, 1), distance_source=plan.source, unassigned=plan.unassigned, notes=(extra_notes or []) + plan.notes,
    ))


# ───────── Report status follows the route (citizen sees progress, §5.3.1 step 6) ─────────


def _report_step(db: Session, actor_id: uuid.UUID | None, report_ids: list[uuid.UUID], *, event_type: str, message: str,
                 to_status: str | None = None, values: dict | None = None, only_from: tuple[str, ...] = PLANNABLE_REPORTS) -> None:
    if not report_ids:
        return
    reports = db.scalars(select(Report).where(Report.id.in_(report_ids), Report.status.in_(only_from))).unique().all()
    for r in reports:
        changes = dict(values or {})
        if to_status:
            changes["status"] = to_status
        db.execute(update(Report).where(Report.id == r.id).values(**changes, version=Report.version + 1, updated_at=func.now()))
        db.add(ReportEvent(report_id=r.id, actor_id=actor_id, event_type=event_type, from_status=r.status,
                           to_status=to_status or r.status, public_message=message))
        notify_report(db, r, event_type, message)


def _report_ids(stops: list[RouteStop]) -> list[uuid.UUID]:
    return [i.report_id for s in stops for i in s.items if i.report_id]


# ───────── Loading and permissions ─────────


def _lock(db: Session, auth: AuthContext, route_id: uuid.UUID) -> Route:
    route = db.scalar(select(Route).where(Route.id == route_id, Route.organization_id == auth.organization_id).with_for_update(of=Route))
    if route is None or not (has_role(auth, STAFF, route.service_area_id) or route.driver_id == auth.user_id):
        raise not_found("Route not found.")
    return route


def _staff_only(auth: AuthContext, route: Route) -> None:
    if not has_role(auth, STAFF, route.service_area_id):
        raise forbidden("Only the municipality can change this route.")


def _check_version(route: Route, expected: int) -> None:
    if route.version != expected:
        raise conflict("This route was changed by someone else. Reload and try again.", "VERSION_CONFLICT")


def _bump(db: Session, route: Route, **values) -> None:
    db.execute(update(Route).where(Route.id == route.id).values(**values, version=Route.version + 1, updated_at=func.now()))


def _current_stops(db: Session, route_id: uuid.UUID) -> list[RouteStop]:
    return list(db.scalars(
        select(RouteStop).where(RouteStop.route_id == route_id, RouteStop.status != "REPLACED").order_by(RouteStop.sequence)
    ).all())


# ───────── Planning ─────────


def demand_preview(db: Session, auth: AuthContext, service_area_id: uuid.UUID, include_households: bool, radius_m: int) -> dict:
    """Stage 3 on its own, for the map: what is waiting to be collected and how it would be grouped."""
    if not has_role(auth, STAFF, service_area_id):
        raise forbidden("You can only plan routes for your own wards.")
    demands = _report_demands(db, auth.organization_id, service_area_id)
    if include_households:
        demands += _household_demands(db, auth.organization_id, service_area_id, [])
    groups = clustering.cluster(demands, radius_m)
    return {
        "demands": [{"key": d.key, "label": d.label, "latitude": d.latitude, "longitude": d.longitude, "demandKg": d.demand_kg,
                     "priority": round(d.priority, 1)} for d in demands],
        "clusters": [{"label": g.label(), "latitude": g.point.latitude, "longitude": g.point.longitude, "demandKg": round(g.demand_kg, 1),
                      "priority": round(g.priority, 1), "radiusM": round(g.radius_m, 1), "items": [m.key for m in g.members]} for g in groups],
        "blockages": [{"latitude": b.latitude, "longitude": b.longitude, "radiusM": b.radius_m} for b in _blockages(db, service_area_id)],
    }


def plan_route(db: Session, request: Request, auth: AuthContext, data: PlanIn) -> dict:
    if not has_role(auth, STAFF, data.service_area_id):
        raise forbidden("You can only plan routes for your own wards.")
    area = db.scalar(select(ServiceArea).where(ServiceArea.id == data.service_area_id, ServiceArea.organization_id == auth.organization_id))
    if area is None or not area.active:
        raise field_error("serviceAreaId", "Choose an active ward.")
    vehicle = db.scalar(select(Vehicle).where(Vehicle.id == data.vehicle_id, Vehicle.organization_id == auth.organization_id))
    if vehicle is None or vehicle.service_area_id != area.id:
        raise field_error("vehicleId", "Choose a vehicle of this ward.")
    if vehicle.status != "AVAILABLE":
        raise field_error("vehicleId", "This vehicle is not available (maintenance or out of service).")
    if vehicle.driver_id is None:
        raise field_error("vehicleId", "This vehicle has no driver. Assign a driver first.")
    end_expired_routes(db, auth.organization_id)
    live = db.scalar(select(Route).where(Route.vehicle_id == vehicle.id, Route.status.in_(LIVE)))
    if live:
        raise conflict(f"This vehicle is already on route {route_ref(live)}.", "VEHICLE_ON_ROUTE")

    now = utcnow()
    shift_start = max(data.shift_start or now, now - timedelta(minutes=5))
    shift_end = data.shift_end or shift_start + DEFAULT_SHIFT
    if shift_end - shift_start > MAX_SHIFT:
        raise field_error("shiftEnd", "A shift can be at most 16 hours.")
    if shift_end <= shift_start:
        raise field_error("shiftEnd", "The shift must end in the future.")

    gps = _driver_position(db, vehicle.driver_id, GPS_FRESH) if shift_start <= now + GPS_FRESH else None
    depot = _depot(db, vehicle)
    if gps:
        start, start_source = (gps[0], gps[1]), "GPS"
    elif depot:
        start, start_source = depot, "DEPOT"
    else:
        raise conflict("No start point: the driver is not sharing their location and the vehicle has no depot. Set a depot on the vehicle.",
                       "NO_START_POINT")

    demands = _report_demands(db, auth.organization_id, area.id)
    if data.include_households:
        demands += _household_demands(db, auth.organization_id, area.id, data.zone_ids)
    if not demands:
        raise conflict("Nothing to collect: there are no verified requests waiting in this ward, and no households were included.",
                       "NO_DEMAND")
    clusters = clustering.cluster(demands, data.cluster_radius_m, max_demand_kg=vehicle.capacity_kg)
    plan = build_plan(start, clusters, capacity_kg=vehicle.capacity_kg, horizon_s=(shift_end - shift_start).total_seconds(),
                      blockages=_blockages(db, area.id))

    route = Route(
        organization_id=auth.organization_id, service_area_id=area.id, vehicle_id=vehicle.id, driver_id=vehicle.driver_id,
        status="PROPOSED", revision=1, shift_start=shift_start, shift_end=shift_end, capacity_kg=vehicle.capacity_kg,
        settings={"clusterRadiusM": data.cluster_radius_m, "includeHouseholds": data.include_households,
                  "zoneIds": [str(z) for z in data.zone_ids]},
        created_by_id=auth.user_id, path=_path(start, [(s.cluster.point.latitude, s.cluster.point.longitude) for s in plan.stops]),
    )
    db.add(route)
    db.flush()
    _write_stops(db, route, 1, 1, shift_start, plan, reserved=False)
    _revision(db, route, 1, "INITIAL", start, start_source, plan, auth.user_id, None)
    write_audit(
        db, request, organization_id=auth.organization_id, actor_id=auth.user_id, action="route.planned", entity_type="route",
        entity_id=route.id, changes={"vehicle": vehicle.registration_number, "stops": len(plan.stops), "unassigned": len(plan.unassigned),
                                     "distanceM": round(plan.distance_m), "source": plan.source},
    )
    db.commit()
    return get_route(db, auth, route.id)


def publish_route(db: Session, request: Request, auth: AuthContext, route_id: uuid.UUID, expected_version: int,
                  driver_id: uuid.UUID | None = None) -> dict:
    """Send a proposal to its driver. `driver_id` lets staff hand today's route to another collector of the ward
    (the truck's usual driver stays recorded on the vehicle)."""
    end_expired_routes(db, auth.organization_id)
    route = _lock(db, auth, route_id)
    _staff_only(auth, route)
    _check_version(route, expected_version)
    if route.status != "PROPOSED":
        raise conflict("Only a proposed route can be published.", "INVALID_STATUS")
    vehicle = db.scalar(select(Vehicle).where(Vehicle.id == route.vehicle_id).with_for_update(of=Vehicle))
    if vehicle.status != "AVAILABLE":
        raise conflict("This vehicle is no longer available. Generate a new plan with another vehicle.", "STALE_PLAN")
    planned_driver = route.driver_id
    driver_id = driver_id or route.driver_id
    driver = db.scalar(select(User).where(
        User.id == driver_id, User.organization_id == auth.organization_id, User.status == "ACTIVE",
        exists().where(RoleAssignment.user_id == User.id, RoleAssignment.role == "COLLECTOR",
                       or_(RoleAssignment.service_area_id.is_(None), RoleAssignment.service_area_id == route.service_area_id)),
    ))
    if driver is None:
        raise field_error("driverId", "Choose an active collector who works in this ward.")
    busy = db.scalar(select(Route).where(Route.driver_id == driver.id, Route.status.in_(LIVE)))
    if busy:
        raise field_error("driverId", f"{driver.display_name} is already on route {route_ref(busy)}. Choose another collector.")
    stops = _current_stops(db, route.id)
    if not stops:
        raise conflict("This plan has no stops to publish.", "EMPTY_ROUTE")
    try:
        with db.begin_nested():
            db.execute(update(RouteStopItem).where(RouteStopItem.stop_id.in_([s.id for s in stops])).values(reserved=True))
            _bump(db, route, status="PUBLISHED", published_at=func.now(), driver_id=driver.id)
    except IntegrityError as exc:
        text = str(exc.orig)
        if "routes_live" in text:
            raise conflict("This vehicle or driver is already on another live route.", "VEHICLE_ON_ROUTE") from None
        raise conflict("Some requests in this plan were put on another route meanwhile. Generate a new plan.", "STALE_PLAN") from None
    day = route.shift_start.strftime("%d %b")
    _report_step(db, auth.user_id, _report_ids(stops), event_type="ROUTE_ASSIGNED", to_status="ASSIGNED",
                 values={"assigned_to_id": driver.id}, message=f"Added to collection route {route_ref(route)} on {day}.")
    collect = sum(1 for s in stops if s.kind == "COLLECT")
    starts = route.shift_start.astimezone(KATHMANDU)
    notify_user(
        db, organization_id=route.organization_id, user_id=driver.id, kind="ROUTE_SENT", title=f"New route {route_ref(route)}",
        body=f"{collect} stop{'s' if collect != 1 else ''} with {route.vehicle.registration_number}, from {starts.strftime('%H:%M')} on "
             f"{starts.strftime('%d %b')}. Open the Route tab to start.",
        route_id=route.id,
    )
    changes = {"stops": len(stops), "driver": driver.display_name}
    if driver.id != planned_driver:
        changes["plannedDriverId"] = str(planned_driver)
    write_audit(db, request, organization_id=auth.organization_id, actor_id=auth.user_id, action="route.published", entity_type="route",
                entity_id=route.id, changes=changes)
    db.commit()
    return get_route(db, auth, route.id)


def cancel_route(db: Session, request: Request, auth: AuthContext, route_id: uuid.UUID, expected_version: int) -> dict:
    """Discard a proposal, or stop a live route. Requests not yet collected go back to the waiting list."""
    route = _lock(db, auth, route_id)
    _staff_only(auth, route)
    _check_version(route, expected_version)
    if route.status not in ("PROPOSED", *LIVE):
        raise conflict("This route has already ended.", "INVALID_STATUS")
    pending = [s for s in _current_stops(db, route.id) if s.status in ("PENDING", "ARRIVED")]
    if route.status in LIVE:
        _release(db, pending)
        _report_step(db, auth.user_id, _report_ids(pending), event_type="ROUTE_CANCELLED",
                     message="The collection route was changed. This will be added to another route.")
        notify_user(db, organization_id=route.organization_id, user_id=route.driver_id, kind="ROUTE_CANCELLED",
                    title=f"Route {route_ref(route)} stopped", body="The municipality stopped this route. Do not go to the remaining stops.",
                    route_id=route.id)
    _bump(db, route, status="CANCELLED", completed_at=func.now())
    write_audit(db, request, organization_id=auth.organization_id, actor_id=auth.user_id, action="route.cancelled", entity_type="route",
                entity_id=route.id, changes={"from": route.status, "pendingStops": len(pending)})
    db.commit()
    return get_route(db, auth, route.id)


def end_expired_routes(db: Session, organization_id: uuid.UUID) -> None:
    """End live routes whose shift is over (plus SHIFT_GRACE). Without this a route left open overnight stays
    "live": it keeps the driver and truck busy (no new route can be sent to them), new requests assigned to
    the driver are re-planned into it and fall out again because the shift is over, and the driver's app
    shows an old route with no stops. Requests not collected go back to the waiting list. Commits if it
    ended any route; called before reading or changing routes."""
    expired = db.scalars(select(Route).where(Route.organization_id == organization_id, Route.status.in_(LIVE),
                                             Route.shift_end < utcnow() - SHIFT_GRACE)
                         .with_for_update(of=Route, skip_locked=True)).unique().all()
    for route in expired:
        stops = _current_stops(db, route.id)
        left = [s for s in stops if s.status in ("PENDING", "ARRIVED")]
        worked = any(s.status in ("COMPLETED", "SKIPPED") for s in stops)
        _release(db, left)
        _report_step(db, None, _report_ids(left), event_type="ROUTE_DEFERRED",
                     message="The collection route ended before reaching this. It will be added to the next route.")
        _bump(db, route, status="COMPLETED" if worked else "CANCELLED", completed_at=func.now())
        notify_staff(
            db, organization_id=route.organization_id, service_area_id=route.service_area_id, kind="ROUTE_DONE",
            title=f"Route {route_ref(route)} ended with its shift",
            body=(f"{len(left)} stop{'s' if len(left) != 1 else ''} not reached went back to the waiting list." if left
                  else "Its shift is over, so the driver and truck are free for a new route."),
            route_id=route.id,
        )
        log.info("route %s ended at shift end (%d stops not reached)", route_ref(route), len(left))
    if expired:
        db.commit()


def _release(db: Session, stops: list[RouteStop]) -> None:
    if stops:
        db.execute(update(RouteStopItem).where(RouteStopItem.stop_id.in_([s.id for s in stops])).values(reserved=False))


# ───────── Driver: working through the stops ─────────


def _stop(db: Session, route: Route, stop_id: uuid.UUID) -> RouteStop:
    stop = db.scalar(select(RouteStop).where(RouteStop.id == stop_id, RouteStop.route_id == route.id))
    if stop is None:
        raise not_found("Stop not found.")
    if stop.status == "REPLACED":
        raise conflict("The route was updated and this stop changed. Reload the route.", "ROUTE_UPDATED")
    if route.status not in LIVE:
        raise conflict("This route is not active.", "INVALID_STATUS")
    return stop


def _start_if_needed(db: Session, route: Route) -> None:
    if route.status == "PUBLISHED":
        _bump(db, route, status="IN_PROGRESS", started_at=func.now())
        route.status = "IN_PROGRESS"


def _finish_if_done(db: Session, route: Route) -> None:
    open_left = db.scalar(select(func.count()).select_from(RouteStop).where(RouteStop.route_id == route.id, RouteStop.status.in_(("PENDING", "ARRIVED"))))
    if open_left == 0:
        _bump(db, route, status="COMPLETED", completed_at=func.now())
        counts = dict(db.execute(
            select(RouteStop.status, func.count()).where(RouteStop.route_id == route.id, RouteStop.kind == "COLLECT",
                                                         RouteStop.status.in_(("COMPLETED", "SKIPPED"))).group_by(RouteStop.status)
        ).all())
        done, skipped = counts.get("COMPLETED", 0), counts.get("SKIPPED", 0)
        notify_staff(
            db, organization_id=route.organization_id, service_area_id=route.service_area_id, kind="ROUTE_DONE",
            title=f"Route {route_ref(route)} finished",
            body=f"{done} stop{'s' if done != 1 else ''} collected" + (f", {skipped} skipped and waiting for the next route." if skipped else "."),
            route_id=route.id,
        )


def start_route(db: Session, request: Request, auth: AuthContext, route_id: uuid.UUID) -> dict:
    route = _lock(db, auth, route_id)
    if route.status != "PUBLISHED":
        raise conflict("Only a published route can be started.", "INVALID_STATUS")
    _start_if_needed(db, route)
    write_audit(db, request, organization_id=auth.organization_id, actor_id=auth.user_id, action="route.started", entity_type="route", entity_id=route.id)
    db.commit()
    return get_route(db, auth, route.id)


def arrive(db: Session, request: Request, auth: AuthContext, route_id: uuid.UUID, stop_id: uuid.UUID) -> dict:
    route = _lock(db, auth, route_id)
    stop = _stop(db, route, stop_id)
    if stop.status != "PENDING":
        raise conflict("This stop is already marked.", "INVALID_STATUS")
    _start_if_needed(db, route)
    stop.status, stop.arrived_at = "ARRIVED", utcnow()
    write_audit(db, request, organization_id=auth.organization_id, actor_id=auth.user_id, action="route.stop_arrived", entity_type="route_stop", entity_id=stop.id)
    db.commit()
    return get_route(db, auth, route.id)


def complete(db: Session, request: Request, auth: AuthContext, route_id: uuid.UUID, stop_id: uuid.UUID, data: StopDoneIn) -> dict:
    route = _lock(db, auth, route_id)
    stop = _stop(db, route, stop_id)
    if stop.status not in ("PENDING", "ARRIVED"):
        raise conflict("This stop is already done.", "INVALID_STATUS")
    _start_if_needed(db, route)
    now = utcnow()
    stop.status, stop.completed_at = "COMPLETED", now
    stop.arrived_at = stop.arrived_at or now
    stop.collected_kg = data.collected_kg if data.collected_kg is not None else (stop.demand_kg if stop.kind == "COLLECT" else None)
    stop.note = data.note
    _release(db, [stop])
    _report_step(db, auth.user_id, _report_ids([stop]), event_type="COLLECTED", to_status="CLOSED", values={"closed_at": func.now()},
                 message="Collected by the collection team.")
    db.flush()
    _finish_if_done(db, route)
    write_audit(db, request, organization_id=auth.organization_id, actor_id=auth.user_id, action="route.stop_completed", entity_type="route_stop",
                entity_id=stop.id, changes={"collectedKg": stop.collected_kg})
    db.commit()
    return get_route(db, auth, route.id)


def skip(db: Session, request: Request, auth: AuthContext, route_id: uuid.UUID, stop_id: uuid.UUID, data: SkipIn) -> dict:
    route = _lock(db, auth, route_id)
    stop = _stop(db, route, stop_id)
    if stop.status not in ("PENDING", "ARRIVED"):
        raise conflict("This stop is already done.", "INVALID_STATUS")
    _start_if_needed(db, route)
    stop.status, stop.completed_at, stop.note = "SKIPPED", utcnow(), data.reason
    _release(db, [stop])
    _report_step(db, auth.user_id, _report_ids([stop]), event_type="ROUTE_SKIPPED",
                 message=f"The team could not collect here this time ({data.reason}). It will be added to the next route.")
    notify_staff(
        db, organization_id=route.organization_id, service_area_id=route.service_area_id, kind="STOP_SKIPPED",
        title=f"Stop skipped on {route_ref(route)}", body=f"Stop {stop.sequence}, {stop.label}: {data.reason}",
        route_id=route.id, actor_id=auth.user_id,
    )
    db.flush()
    _finish_if_done(db, route)
    write_audit(db, request, organization_id=auth.organization_id, actor_id=auth.user_id, action="route.stop_skipped", entity_type="route_stop",
                entity_id=stop.id, changes={"reason": data.reason})
    db.commit()
    return get_route(db, auth, route.id)


# ───────── Step 5: dynamic re-optimization ─────────


def _load_since_unload(stops: list[RouteStop]) -> float:
    load = 0.0
    for s in stops:
        if s.status != "COMPLETED":
            continue
        if s.kind == "UNLOAD":
            load = 0.0
        else:
            load += s.collected_kg if s.collected_kg is not None else s.demand_kg
    return load


def reoptimize(db: Session, route: Route, reason: str, *, actor_id: uuid.UUID | None, incident: RouteIncident | None = None,
               extra_demands: list[clustering.Demand] | None = None, delay_s: float = 0, load_kg: float | None = None,
               order: list[uuid.UUID] | None = None) -> dict:
    """Re-plan the remaining stops of a live (or proposed) route. The caller holds the route lock and commits.

    Completed, skipped and arrived stops stay. Pending stops are replaced by a new revision planned
    from where the vehicle is now. `order` (staff edit) keeps the given order instead of optimizing.
    Returns a short summary for the incident outcome and the API answer.
    """
    stops = _current_stops(db, route.id)
    done = [s for s in stops if s.status in ("COMPLETED", "SKIPPED", "ARRIVED")]
    pending = [s for s in stops if s.status == "PENDING"]
    live = route.status in LIVE
    now = utcnow()
    notes: list[str] = []

    # Where the vehicle is and when it can move on.
    arrived = next((s for s in done if s.status == "ARRIVED"), None)
    ready_at = max(now, route.shift_start) + timedelta(seconds=delay_s)
    gps = _driver_position(db, route.driver_id, GPS_FRESH) if live else None
    if arrived:
        start, start_source = _point(db, RouteStop.location, RouteStop.id == arrived.id), "LAST_STOP"
        ready_at += timedelta(seconds=arrived.service_s)
    elif gps:
        start, start_source = (gps[0], gps[1]), "GPS"
    elif any(s.status == "COMPLETED" for s in done):
        last = [s for s in done if s.status == "COMPLETED"][-1]
        start, start_source = _point(db, RouteStop.location, RouteStop.id == last.id), "LAST_STOP"
    else:
        latest = route.revisions[-1] if route.revisions else None
        start = _point(db, RouteRevision.start, RouteRevision.id == latest.id) if latest else _depot(db, route.vehicle)
        start_source = latest.start_source if latest else "DEPOT"
    if delay_s:
        notes.append(f"Planned from {round(delay_s / 60)} minutes from now because of the reported delay.")

    # What is still to collect: the pending stops' demands plus anything new.
    old_items = [i for s in pending for i in s.items]
    demands = _demands_of_items(db, route, old_items)
    if extra_demands:
        known = {d.key for d in demands}
        demands += [d for d in extra_demands if d.key not in known]
    kept_keys = {d.key for d in demands}

    # Replace the pending stops (history stays: they are marked REPLACED).
    if pending:
        db.execute(update(RouteStop).where(RouteStop.id.in_([s.id for s in pending])).values(status="REPLACED"))
        _release(db, pending)
        db.flush()

    vehicle_at = start  # before any unload trip
    load = _load_since_unload(stops) if load_kg is None else load_kg
    capacity_left = max(0.0, route.capacity_kg - load)
    prefix: list[PlannedStop] = []
    offset_s = 0.0
    depot = _depot(db, route.vehicle)
    if load >= route.capacity_kg * CAPACITY_THRESHOLD_PERCENT / 100 and demands:
        if depot:
            leg = distances.matrix([start, depot], _settings().osrm_url)
            depot_demand = clustering.Demand("depot", depot[0], depot[1], 0, 0, "Unload at depot")
            prefix.append(PlannedStop(clustering.Cluster([depot_demand]), leg.duration_s[0][1], leg.distance_m[0][1], leg.duration_s[0][1],
                                      UNLOAD_SERVICE_S, kind="UNLOAD"))
            offset_s = leg.duration_s[0][1] + UNLOAD_SERVICE_S
            start, capacity_left = depot, float(route.capacity_kg)
            notes.append(f"The vehicle is {round(100 * load / route.capacity_kg)} % full, so it unloads at the depot first.")
        else:
            notes.append("The vehicle is nearly full and has no depot set, so only what still fits is planned.")

    horizon = (route.shift_end - ready_at).total_seconds() - offset_s
    radius = (route.settings or {}).get("clusterRadiusM", clustering.DEFAULT_RADIUS_M)
    if order is not None:
        # Staff edit: keep each listed stop as it was (same members), in the given order.
        by_id = {s.id: s for s in pending}
        clusters = []
        for sid in order:
            members = {f"report:{i.report_id}" if i.report_id else f"location:{i.location_id}" for i in by_id[sid].items}
            clusters.append(clustering.Cluster([d for d in demands if d.key in members]))
        clusters = [c for c in clusters if c.members]
        plan = _evaluate_order(start, clusters, horizon)
        removed = [d.key for d in demands if not any(d.key in {m.key for m in c.members} for c in clusters)]
        for key in removed:
            d = next(x for x in demands if x.key == key)
            plan.unassigned.append(_unassigned(clustering.Cluster([d]), "Removed from the route by staff."))
    elif horizon <= 0:
        clusters = clustering.cluster(demands, radius, max_demand_kg=route.capacity_kg)
        plan = Plan([], [_unassigned(c, "The shift ends before this can be reached.") for c in clusters], 0, 0, 0,
                    "OSRM" if _settings().osrm_url else "ESTIMATE")
    else:
        clusters = clustering.cluster(demands, radius, max_demand_kg=route.capacity_kg)
        plan = build_plan(start, clusters, capacity_kg=capacity_left, horizon_s=horizon, blockages=_blockages(db, route.service_area_id))

    # Shift the new stops' arrival times after the unload trip.
    for ps in plan.stops:
        ps.arrival_s += offset_s
    if prefix:
        plan.distance_m += prefix[0].leg_distance_m
        plan.duration_s += offset_s
    new_revision = route.revision + 1
    next_sequence = (max((s.sequence for s in stops), default=0)) + 1
    _write_stops(db, route, new_revision, next_sequence, ready_at, plan, reserved=live, prefix=prefix)
    _revision(db, route, new_revision, reason, vehicle_at, start_source, plan, actor_id, incident.id if incident else None, notes)
    path_points = [(p.cluster.point.latitude, p.cluster.point.longitude) for p in prefix + plan.stops]
    _bump(db, route, revision=new_revision, path=_path(vehicle_at, path_points))
    route.revision = new_revision

    # Citizens: requests newly added are assigned; requests that no longer fit wait for the next route.
    if live:
        new_reports = [_parse_key(d.key)[1] for d in (extra_demands or []) if d.key.startswith("report:") and d.key in kept_keys
                       and not any(u for u in plan.unassigned if d.key in u["items"])]
        _report_step(db, actor_id, new_reports, event_type="ROUTE_ASSIGNED", to_status="ASSIGNED", values={"assigned_to_id": route.driver_id},
                     message=f"Added to collection route {route_ref(route)}, which is on the road now.")
        deferred = [_parse_key(k)[1] for u in plan.unassigned for k in u["items"] if k.startswith("report:")]
        deferred = [r for r in deferred if r not in new_reports]
        _report_step(db, actor_id, deferred, event_type="ROUTE_DEFERRED",
                     message="This could not fit in today's route after a change on the road. It will be added to the next route.")
    summary = (f"Revision {new_revision} ({REASON_LABEL[reason].lower()}): {len(plan.stops)} stop(s) re-planned"
               + (f", {len(plan.unassigned)} left for the next route" if plan.unassigned else "") + ".")
    # The driver sees their own changes at once; a change made by staff or by the system gets a notification.
    if live and actor_id != route.driver_id:
        notify_user(db, organization_id=route.organization_id, user_id=route.driver_id, kind="ROUTE_CHANGED",
                    title=f"Route {route_ref(route)} changed", body=f"{REASON_LABEL[reason]}: {len(plan.stops)} stop{'s' if len(plan.stops) != 1 else ''} left in the new order. "
                    "Check the Route tab before the next stop.", route_id=route.id)
    db.flush()
    if live:
        _finish_if_done(db, route)  # nothing left to collect (e.g. the shift is over): the route ends, it does not stay live and empty
    return {"revision": new_revision, "stops": len(plan.stops), "unassigned": len(plan.unassigned), "summary": summary,
            "left": [k for u in plan.unassigned for k in u["items"]]}


def _evaluate_order(start: tuple[float, float], clusters: list[clustering.Cluster], horizon_s: float) -> Plan:
    """A staff-chosen order: distances and arrival times without optimizing (step 5: "reviewed or
    modified by authorized municipal staff")."""
    settings = _settings()
    if not clusters:
        return Plan([], [], 0, 0, 0, "OSRM" if settings.osrm_url else "ESTIMATE")
    points = [start] + [(c.point.latitude, c.point.longitude) for c in clusters]
    m = distances.matrix(points, settings.osrm_url)
    stops = [optimizer.Stop(c.demand_kg, c.priority, _service_s(c)) for c in clusters]
    sol = optimizer.evaluate(list(range(len(clusters))), stops, m.distance_m, m.duration_s)
    planned, prev = [], 0
    for i, arrival in zip(sol.order, sol.arrival_s, strict=True):
        planned.append(PlannedStop(clusters[i], arrival, m.distance_m[prev][i + 1], m.duration_s[prev][i + 1], stops[i].service_s))
        prev = i + 1
    notes = [m.note] if m.note else []
    if sol.duration_s > horizon_s:
        notes.append("This order finishes after the shift ends.")
    return Plan(planned, [], sol.distance_m, sol.duration_s, sol.load_kg, m.source, notes)


def _new_incident(db: Session, route: Route | None, service_area_id: uuid.UUID, auth_user: uuid.UUID | None, kind: str, **values) -> RouteIncident:
    incident = RouteIncident(
        organization_id=route.organization_id if route else values.pop("organization_id"), service_area_id=service_area_id,
        route_id=route.id if route else None, kind=kind, reported_by_id=auth_user, **values,
    )
    db.add(incident)
    db.flush()
    return incident


def report_incident(db: Session, request: Request, auth: AuthContext, route_id: uuid.UUID, data: IncidentIn) -> dict:
    """Driver or staff report a problem; the route reacts (proposal §5.3.1 step 4, §5.3.3 step 5)."""
    route = _lock(db, auth, route_id)
    if route.status not in LIVE:
        raise conflict("Problems can be reported only on an active route.", "INVALID_STATUS")
    values: dict = {"note": data.note}
    if data.kind == "ROAD_BLOCKAGE":
        location = data.location
        if location is None:
            gps = _driver_position(db, route.driver_id, LIVE_POSITION)
            if gps is None:
                raise field_error("location", "Mark where the road is blocked (or turn on location sharing).")
            values["location"] = point_sql(gps[0], gps[1])
        else:
            values["location"] = point_sql(location.latitude, location.longitude)
        values["radius_m"] = data.radius_m or DEFAULT_BLOCKAGE_RADIUS_M
    elif data.kind == "DELAY":
        if not data.delay_minutes:
            raise field_error("delayMinutes", "Say how many minutes the vehicle is held up.")
        values["delay_minutes"] = data.delay_minutes
    elif data.kind == "CAPACITY_THRESHOLD":
        if data.load_percent is None:
            raise field_error("loadPercent", "Say how full the vehicle is (0–100 %).")
        values["load_percent"] = data.load_percent
    incident = _new_incident(db, route, route.service_area_id, auth.user_id, data.kind, **values)

    if data.kind == "ROAD_BLOCKAGE":
        outcomes = []
        for other in db.scalars(select(Route).where(Route.service_area_id == route.service_area_id, Route.status.in_(LIVE)).with_for_update(of=Route)).unique():
            outcomes.append(f"{route_ref(other)}: " + reoptimize(db, other, "ROAD_BLOCKAGE", actor_id=auth.user_id, incident=incident)["summary"])
        incident.outcome = " ".join(outcomes)[:500]
    elif data.kind == "VEHICLE_BREAKDOWN":
        incident.outcome = _breakdown(db, auth, route, incident)[:500]
        incident.status, incident.resolved_at = "RESOLVED", utcnow()
    elif data.kind == "DELAY":
        incident.outcome = reoptimize(db, route, "DELAY", actor_id=auth.user_id, incident=incident, delay_s=data.delay_minutes * 60)["summary"]
        incident.status, incident.resolved_at = "RESOLVED", utcnow()
    elif data.kind == "CAPACITY_THRESHOLD":
        load = route.capacity_kg * data.load_percent / 100
        incident.outcome = reoptimize(db, route, "CAPACITY_THRESHOLD", actor_id=auth.user_id, incident=incident, load_kg=load)["summary"]
        incident.status, incident.resolved_at = "RESOLVED", utcnow()
    else:
        incident.outcome = "Recorded for the municipality. The route is unchanged."
    notify_staff(
        db, organization_id=route.organization_id, service_area_id=route.service_area_id, kind="INCIDENT",
        title=f"Problem on {route_ref(route)}: {REASON_LABEL.get(data.kind, 'Other problem')}",
        body=" ".join(p for p in (data.note, incident.outcome) if p), route_id=route.id, actor_id=auth.user_id,
    )
    write_audit(db, request, organization_id=auth.organization_id, actor_id=auth.user_id, action="route.incident", entity_type="route",
                entity_id=route.id, changes={"kind": data.kind, "incident": str(incident.id)})
    db.commit()
    return {"incident": _incident_dto(db, incident), "route": get_route(db, auth, route.id)}


def _breakdown(db: Session, auth: AuthContext, route: Route, incident: RouteIncident) -> str:
    """The vehicle cannot continue: end its route and hand the remaining collection points to another
    available vehicle of the ward (nearest first), whose driver gets a new published route."""
    stops = _current_stops(db, route.id)
    remaining = [s for s in stops if s.status in ("PENDING", "ARRIVED")]
    demands = _demands_of_items(db, route, [i for s in remaining for i in s.items])
    if remaining:
        db.execute(update(RouteStop).where(RouteStop.id.in_([s.id for s in remaining])).values(status="SKIPPED", note="Vehicle breakdown"))
        _release(db, remaining)
    db.execute(update(Vehicle).where(Vehicle.id == route.vehicle_id).values(status="MAINTENANCE", version=Vehicle.version + 1, updated_at=func.now()))
    _bump(db, route, status="CANCELLED", completed_at=func.now(),
          settings={**(route.settings or {}), "endedBy": "VEHICLE_BREAKDOWN", "incidentId": str(incident.id)})
    db.flush()
    if not demands:
        return f"{route_ref(route)} ended; nothing was left to collect."

    busy = select(Route.vehicle_id).where(Route.status.in_(LIVE))
    candidates = db.scalars(
        select(Vehicle).where(Vehicle.service_area_id == route.service_area_id, Vehicle.status == "AVAILABLE", Vehicle.driver_id.is_not(None),
                              Vehicle.id != route.vehicle_id, Vehicle.id.not_in(busy))
    ).unique().all()
    here = _point(db, RouteRevision.start, RouteRevision.id == route.revisions[-1].id)
    gps = _driver_position(db, route.driver_id, GPS_FRESH)
    if gps:
        here = (gps[0], gps[1])

    def start_of(v: Vehicle):
        g = _driver_position(db, v.driver_id, GPS_FRESH)
        if g:
            return (g[0], g[1]), "GPS"
        d = _depot(db, v)
        return (d, "DEPOT") if d else (None, None)

    options = [(v, *start_of(v)) for v in candidates]
    options = [o for o in options if o[1] is not None]
    if not options:
        ids = _report_ids(remaining)
        _report_step(db, auth.user_id, ids, event_type="ROUTE_DEFERRED",
                     message="The collection vehicle broke down. This will be added to the next route.")
        return f"{route_ref(route)} ended. No other vehicle is available, so {len(demands)} request(s)/household(s) wait for the next route."
    vehicle, start, source = min(options, key=lambda o: clustering.haversine_m(here[0], here[1], o[1][0], o[1][1]))
    now = utcnow()
    clusters = clustering.cluster(demands, (route.settings or {}).get("clusterRadiusM", clustering.DEFAULT_RADIUS_M), max_demand_kg=vehicle.capacity_kg)
    shift_end = max(route.shift_end, now + timedelta(hours=1))
    plan = build_plan(start, clusters, capacity_kg=vehicle.capacity_kg, horizon_s=(shift_end - now).total_seconds(),
                      blockages=_blockages(db, route.service_area_id))
    handover = Route(
        organization_id=route.organization_id, service_area_id=route.service_area_id, vehicle_id=vehicle.id, driver_id=vehicle.driver_id,
        status="PUBLISHED", revision=1, shift_start=now, shift_end=shift_end, capacity_kg=vehicle.capacity_kg,
        settings={**(route.settings or {}), "takenOverFrom": str(route.id)}, created_by_id=auth.user_id, published_at=now,
        path=_path(start, [(s.cluster.point.latitude, s.cluster.point.longitude) for s in plan.stops]),
    )
    db.add(handover)
    db.flush()
    _write_stops(db, handover, 1, 1, now, plan, reserved=True)
    _revision(db, handover, 1, "VEHICLE_BREAKDOWN", start, source, plan, auth.user_id, incident.id,
              [f"Takes over from {route_ref(route)} after its vehicle broke down."])
    moved = [_parse_key(m.key)[1] for s in plan.stops for m in s.cluster.members if m.key.startswith("report:")]
    _report_step(db, auth.user_id, moved, event_type="ROUTE_ASSIGNED", to_status="ASSIGNED", values={"assigned_to_id": vehicle.driver_id},
                 message=f"The first vehicle broke down; another vehicle will collect this (route {route_ref(handover)}).")
    left = [_parse_key(k)[1] for u in plan.unassigned for k in u["items"] if k.startswith("report:")]
    _report_step(db, auth.user_id, left, event_type="ROUTE_DEFERRED",
                 message="The collection vehicle broke down. This will be added to the next route.")
    db.flush()
    return (f"{route_ref(route)} ended; {vehicle.registration_number} takes over {len(plan.stops)} stop(s) as {route_ref(handover)}"
            + (f", {len(plan.unassigned)} left for the next route." if plan.unassigned else "."))


def resolve_incident(db: Session, request: Request, auth: AuthContext, incident_id: uuid.UUID) -> dict:
    """Staff: mark a problem as resolved. Clearing a road blockage re-plans the ward's live routes."""
    incident = db.scalar(select(RouteIncident).where(RouteIncident.id == incident_id, RouteIncident.organization_id == auth.organization_id))
    if incident is None or not has_role(auth, STAFF, incident.service_area_id):
        raise not_found("Incident not found.")
    if incident.status == "RESOLVED":
        raise conflict("This problem is already resolved.", "INVALID_STATUS")
    incident.status, incident.resolved_at = "RESOLVED", utcnow()
    db.flush()
    if incident.kind == "ROAD_BLOCKAGE":
        outcomes = []
        for route in db.scalars(select(Route).where(Route.service_area_id == incident.service_area_id, Route.status.in_(LIVE)).with_for_update(of=Route)).unique():
            outcomes.append(f"{route_ref(route)}: " + reoptimize(db, route, "ROAD_BLOCKAGE", actor_id=auth.user_id, incident=incident)["summary"])
        incident.outcome = ((incident.outcome or "") + " Cleared. " + " ".join(outcomes))[:500]
    write_audit(db, request, organization_id=auth.organization_id, actor_id=auth.user_id, action="route.incident_resolved", entity_type="route_incident",
                entity_id=incident.id, changes={"kind": incident.kind})
    db.commit()
    return _incident_dto(db, incident)


def manual_reoptimize(db: Session, request: Request, auth: AuthContext, route_id: uuid.UUID, data: ReoptimizeIn) -> dict:
    route = _lock(db, auth, route_id)
    _staff_only(auth, route)
    _check_version(route, data.expected_version)
    if route.status not in ("PROPOSED", *LIVE):
        raise conflict("This route has already ended.", "INVALID_STATUS")
    extra = []
    if data.include_new_requests:
        extra = _report_demands(db, route.organization_id, route.service_area_id)
    result = reoptimize(db, route, "MANUAL_REOPTIMIZE", actor_id=auth.user_id, extra_demands=extra)
    write_audit(db, request, organization_id=auth.organization_id, actor_id=auth.user_id, action="route.reoptimized", entity_type="route",
                entity_id=route.id, changes=result)
    db.commit()
    return get_route(db, auth, route.id)


def reorder(db: Session, request: Request, auth: AuthContext, route_id: uuid.UUID, data: OrderIn) -> dict:
    route = _lock(db, auth, route_id)
    _staff_only(auth, route)
    _check_version(route, data.expected_version)
    if route.status not in ("PROPOSED", *LIVE):
        raise conflict("This route has already ended.", "INVALID_STATUS")
    pending = {s.id for s in _current_stops(db, route.id) if s.status == "PENDING"}
    if len(set(data.stop_ids)) != len(data.stop_ids) or not set(data.stop_ids) <= pending:
        raise field_error("stopIds", "List only the stops that are still to be done, each once.")
    result = reoptimize(db, route, "MANUAL_EDIT", actor_id=auth.user_id, order=list(data.stop_ids))
    write_audit(db, request, organization_id=auth.organization_id, actor_id=auth.user_id, action="route.edited", entity_type="route",
                entity_id=route.id, changes=result)
    db.commit()
    return get_route(db, auth, route.id)


# ───────── Automatic triggers (called by other modules after their own commit) ─────────


def on_report_verified(db: Session, request: Request, auth: AuthContext, report_id: uuid.UUID) -> dict | None:
    """A newly verified request with a high priority score is added to the nearest live route of its
    ward that has room for it (stage 5: "new high-priority collection request")."""
    report = db.scalar(select(Report).where(Report.id == report_id))
    if report is None:
        return None
    demand = next(iter(_report_demands(db, report.organization_id, report.service_area_id, [report.id])), None)
    if demand is None or demand.priority < HIGH_PRIORITY_SCORE:
        return None
    end_expired_routes(db, report.organization_id)
    routes = db.scalars(select(Route).where(Route.service_area_id == report.service_area_id, Route.status.in_(LIVE)).with_for_update(of=Route)).unique().all()
    best, best_d = None, None
    for r in routes:
        stops = _current_stops(db, r.id)
        planned = sum(s.demand_kg for s in stops if s.status == "PENDING")
        if _load_since_unload(stops) + planned + demand.demand_kg > r.capacity_kg and _depot(db, r.vehicle) is None:
            continue
        gps = _driver_position(db, r.driver_id, GPS_FRESH)
        where = (gps[0], gps[1]) if gps else _point(db, RouteRevision.start, RouteRevision.id == r.revisions[-1].id)
        d = clustering.haversine_m(where[0], where[1], demand.latitude, demand.longitude)
        if best_d is None or d < best_d:
            best, best_d = r, d
    if best is None:
        return None
    incident = _new_incident(db, best, best.service_area_id, auth.user_id, "NEW_HIGH_PRIORITY_REQUEST", report_id=report.id,
                             note=f"{reference(report.number)} scored {demand.priority:.0f} of 100.")
    result = reoptimize(db, best, "NEW_HIGH_PRIORITY_REQUEST", actor_id=auth.user_id, incident=incident, extra_demands=[demand])
    incident.outcome, incident.status, incident.resolved_at = result["summary"], "RESOLVED", utcnow()
    write_audit(db, request, organization_id=auth.organization_id, actor_id=auth.user_id, action="route.reoptimized", entity_type="route",
                entity_id=best.id, changes={"reason": "NEW_HIGH_PRIORITY_REQUEST", "report": str(report.id)})
    db.commit()
    return {"route": {"id": str(best.id), "reference": route_ref(best)}, "summary": result["summary"]}


def on_report_assigned(db: Session, request: Request, auth: AuthContext, report_id: uuid.UUID) -> dict:
    """Staff assigned a request to a collector. If that collector is out on a live route, the request is
    added to it now (a staff edit, re-planned like any other change), so it shows in the driver's app.
    Otherwise it waits for the next route. The answer says which, in words the portal can show."""
    report = db.scalar(select(Report).where(Report.id == report_id))
    if report is None or report.assigned_to_id is None:
        return {"added": False, "reason": "NOT_ASSIGNED", "message": None}
    name = report.assigned_to.display_name if report.assigned_to else "The collector"
    on = route_of_reports(db, [report.id]).get(report.id)
    if on is None:
        end_expired_routes(db, report.organization_id)
    else:
        return {"added": False, "reason": "ALREADY_ON_ROUTE", "route": {"id": on["id"], "reference": on["reference"]},
                "message": f"It is already on route {on['reference']}."}
    route = db.scalar(select(Route).where(Route.driver_id == report.assigned_to_id, Route.status.in_(LIVE)).with_for_update(of=Route))
    if route is None:
        return {"added": False, "reason": "NO_LIVE_ROUTE",
                "message": f"{name} has no route out now, so it is not on their phone yet. Plan a route to send it."}
    demand = next(iter(_report_demands(db, report.organization_id, report.service_area_id, [report.id])), None)
    if demand is None:
        return {"added": False, "reason": "NOT_PLANNABLE", "message": "It could not be added to a route."}
    stops = _current_stops(db, route.id)
    planned = sum(s.demand_kg for s in stops if s.status == "PENDING")
    if _load_since_unload(stops) + planned + demand.demand_kg > route.capacity_kg and _depot(db, route.vehicle) is None:
        return {"added": False, "reason": "ROUTE_FULL", "route": {"id": str(route.id), "reference": route_ref(route)},
                "message": f"Route {route_ref(route)} has no room left for it. Plan another route to send it."}
    result = reoptimize(db, route, "MANUAL_EDIT", actor_id=auth.user_id, extra_demands=[demand])
    write_audit(db, request, organization_id=auth.organization_id, actor_id=auth.user_id, action="route.reoptimized", entity_type="route",
                entity_id=route.id, changes={"reason": "REPORT_ASSIGNED", "report": str(report.id)})
    db.commit()
    if demand.key in result["left"]:
        return {"added": False, "reason": "ROUTE_FULL", "route": {"id": str(route.id), "reference": route_ref(route)},
                "message": f"Route {route_ref(route)} cannot reach it before its shift ends or has no room left. Plan another route to send it."}
    return {"added": True, "reason": "ADDED", "route": {"id": str(route.id), "reference": route_ref(route)}, "summary": result["summary"],
            "message": f"Added to {name}\u2019s route {route_ref(route)}. It is on their phone now."}


def check_delay(db: Session, collector_id: uuid.UUID) -> None:
    """After new GPS readings: if the driver's next stop is more than 15 minutes late against the plan,
    re-plan the rest of the route (stage 5: "significant collection delay")."""
    route = db.scalar(select(Route).where(Route.driver_id == collector_id, Route.status == "IN_PROGRESS").with_for_update(of=Route))
    if route is None:
        return
    if route.shift_end < utcnow() - SHIFT_GRACE:
        db.rollback()
        end_expired_routes(db, route.organization_id)
        return
    stops = _current_stops(db, route.id)
    if any(s.status == "ARRIVED" for s in stops):
        return  # the crew is working at a stop; they are not driving late
    nxt = next((s for s in stops if s.status == "PENDING"), None)
    now = utcnow()
    if nxt is None or now - nxt.planned_arrival < DELAY_THRESHOLD:
        db.rollback()
        return
    recent = db.scalar(select(func.max(RouteRevision.created_at)).where(RouteRevision.route_id == route.id))
    if recent and now - recent < DELAY_THRESHOLD:
        db.rollback()
        return
    late = round((now - nxt.planned_arrival).total_seconds() / 60)
    incident = _new_incident(db, route, route.service_area_id, None, "DELAY", delay_minutes=min(600, max(1, late)),
                             note=f"Detected from GPS: {late} minutes behind the plan at {nxt.label}.")
    result = reoptimize(db, route, "DELAY", actor_id=None, incident=incident)
    incident.outcome, incident.status, incident.resolved_at = result["summary"], "RESOLVED", now
    db.commit()


# ───────── Reading ─────────


def _incident_dto(db: Session, i: RouteIncident) -> dict:
    lat = lng = None
    if i.location is not None:
        lat, lng = _point(db, RouteIncident.location, RouteIncident.id == i.id)
    return {
        "id": str(i.id), "kind": i.kind, "status": i.status, "note": i.note, "outcome": i.outcome,
        "location": {"latitude": lat, "longitude": lng} if lat is not None else None, "radiusM": i.radius_m,
        "delayMinutes": i.delay_minutes, "loadPercent": i.load_percent, "routeId": str(i.route_id) if i.route_id else None,
        "reportedBy": {"id": str(i.reported_by.id), "displayName": i.reported_by.display_name} if i.reported_by else None,
        "createdAt": iso(i.created_at), "resolvedAt": iso(i.resolved_at),
    }


def _summary(route: Route, stops: list[RouteStop]) -> dict:
    collect = [s for s in stops if s.kind == "COLLECT"]
    latest = route.revisions[-1] if route.revisions else None
    return {
        "id": str(route.id), "reference": route_ref(route), "status": route.status, "revision": route.revision,
        "serviceArea": {"id": str(route.service_area.id), "code": route.service_area.code, "name": route.service_area.name},
        "vehicle": {"id": str(route.vehicle.id), "registrationNumber": route.vehicle.registration_number, "label": route.vehicle.label,
                    "capacityKg": route.capacity_kg},
        "driver": {"id": str(route.driver.id), "displayName": route.driver.display_name},
        "shiftStart": iso(route.shift_start), "shiftEnd": iso(route.shift_end),
        "progress": {
            "total": len(collect), "completed": sum(s.status == "COMPLETED" for s in collect),
            "skipped": sum(s.status == "SKIPPED" for s in collect), "pending": sum(s.status in ("PENDING", "ARRIVED") for s in collect),
        },
        "plannedDistanceM": round(sum(s.leg_distance_m for s in stops)) if stops else 0,
        "distanceSource": latest.distance_source if latest else None,
        "unassignedCount": len(latest.unassigned) if latest else 0,
        "createdAt": iso(route.created_at), "publishedAt": iso(route.published_at), "startedAt": iso(route.started_at),
        "completedAt": iso(route.completed_at), "version": route.version,
    }


def list_routes(db: Session, auth: AuthContext, service_area_id: uuid.UUID | None, status: str | None, limit: int) -> list[dict]:
    assert_any_role(auth, STAFF)
    end_expired_routes(db, auth.organization_id)
    query = select(Route).where(Route.organization_id == auth.organization_id).order_by(Route.created_at.desc()).limit(limit)
    scope = area_scope(auth, STAFF)
    if scope != "ALL":
        query = query.where(Route.service_area_id.in_(scope))
    if service_area_id:
        query = query.where(Route.service_area_id == service_area_id)
    if status == "LIVE":
        query = query.where(Route.status.in_(LIVE))
    elif status:
        query = query.where(Route.status == status)
    routes = db.scalars(query).unique().all()
    return [_summary(r, _current_stops(db, r.id)) for r in routes]


def collection_log(db: Session, auth: AuthContext, service_area_id: uuid.UUID | None, days: int, limit: int) -> list[dict]:
    """Staff: what the collection teams did, newest first. One entry per collection stop that was collected or
    skipped in the last `days` days, with the truck, driver, weight and the citizen reports it closed."""
    assert_any_role(auth, STAFF)
    since = utcnow() - timedelta(days=days)
    query = (
        select(RouteStop).join(Route, RouteStop.route_id == Route.id)
        .where(Route.organization_id == auth.organization_id, RouteStop.kind == "COLLECT",
               RouteStop.status.in_(("COMPLETED", "SKIPPED")), RouteStop.completed_at >= since)
        .order_by(RouteStop.completed_at.desc()).limit(limit)
    )
    scope = area_scope(auth, STAFF)
    if scope != "ALL":
        query = query.where(Route.service_area_id.in_(scope))
    if service_area_id:
        query = query.where(Route.service_area_id == service_area_id)
    stops = db.scalars(query).unique().all()
    report_ids = [i.report_id for s in stops for i in s.items if i.report_id]
    reports = {r.id: r for r in db.scalars(select(Report).where(Report.id.in_(report_ids))).unique().all()} if report_ids else {}
    out = []
    for s in stops:
        r = s.route
        out.append({
            "id": str(s.id), "status": s.status, "at": iso(s.completed_at), "arrivedAt": iso(s.arrived_at),
            "label": s.label, "sequence": s.sequence,
            "route": {"id": str(r.id), "reference": route_ref(r)},
            "serviceArea": {"id": str(r.service_area.id), "name": r.service_area.name},
            "vehicle": {"id": str(r.vehicle.id), "registrationNumber": r.vehicle.registration_number},
            "driver": {"id": str(r.driver.id), "displayName": r.driver.display_name},
            "plannedKg": round(s.demand_kg, 1), "collectedKg": s.collected_kg, "note": s.note,
            "reports": [
                {"id": str(rep.id), "reference": reference(rep.number), "category": rep.category}
                for i in s.items if i.report_id and (rep := reports.get(i.report_id))
            ],
            "households": sum(1 for i in s.items if i.location_id),
        })
    return out


def _report_brief(db: Session, ids: list[uuid.UUID], staff: bool) -> dict[uuid.UUID, dict]:
    if not ids:
        return {}
    rows = db.execute(select(Report).where(Report.id.in_(ids))).unique().scalars().all()
    return {
        r.id: {
            "id": str(r.id), "reference": reference(r.number), "category": r.category, "description": r.description,
            "wasteAmount": r.waste_amount, "status": r.status, **({"reporterPhone": r.reporter.phone} if staff else {}),
        }
        for r in rows
    }


def get_route(db: Session, auth: AuthContext, route_id: uuid.UUID) -> dict:
    route = db.scalar(select(Route).where(Route.id == route_id, Route.organization_id == auth.organization_id))
    staff = route is not None and has_role(auth, STAFF, route.service_area_id)
    if route is None or not (staff or route.driver_id == auth.user_id):
        raise not_found("Route not found.")
    db.refresh(route)
    stops = _current_stops(db, route.id)
    coords = {sid: (lat, lng) for sid, lat, lng in db.execute(
        select(RouteStop.id, func.ST_Y(RouteStop.location), func.ST_X(RouteStop.location)).where(RouteStop.route_id == route.id)
    ).all()}
    reports = _report_brief(db, [i.report_id for s in stops for i in s.items if i.report_id], staff)
    locations = {loc.id: loc for loc in db.scalars(select(CollectionLocation).where(
        CollectionLocation.id.in_([i.location_id for s in stops for i in s.items if i.location_id])
    )).unique()} if stops else {}
    path = db.scalar(select(func.ST_AsGeoJSON(Route.path)).where(Route.id == route.id))
    revisions = []
    for rev in route.revisions:
        slat, slng = _point(db, RouteRevision.start, RouteRevision.id == rev.id)
        revisions.append({
            "revision": rev.revision, "reason": rev.reason, "reasonLabel": REASON_LABEL[rev.reason], "createdAt": iso(rev.created_at),
            "start": {"latitude": slat, "longitude": slng, "source": rev.start_source}, "distanceM": round(rev.distance_m),
            "durationS": round(rev.duration_s), "loadKg": rev.load_kg, "distanceSource": rev.distance_source,
            "unassigned": rev.unassigned, "notes": rev.notes, "incidentId": str(rev.incident_id) if rev.incident_id else None,
        })
    incidents = db.scalars(
        select(RouteIncident).where(or_(RouteIncident.route_id == route.id, (RouteIncident.service_area_id == route.service_area_id)
                                        & (RouteIncident.kind == "ROAD_BLOCKAGE") & (RouteIncident.status == "OPEN")))
        .order_by(RouteIncident.created_at.desc())
    ).unique().all()
    live = _driver_position(db, route.driver_id, LIVE_POSITION) if route.status in LIVE else None
    data = _summary(route, stops)
    data.update({
        "settings": route.settings,
        "stops": [{
            "id": str(s.id), "sequence": n + 1, "kind": s.kind, "label": s.label, "status": s.status, "revision": s.revision,
            "location": {"latitude": coords[s.id][0], "longitude": coords[s.id][1]}, "demandKg": s.demand_kg, "priority": s.priority,
            "serviceS": s.service_s, "legDistanceM": round(s.leg_distance_m), "legDurationS": round(s.leg_duration_s),
            "plannedArrival": iso(s.planned_arrival), "arrivedAt": iso(s.arrived_at), "completedAt": iso(s.completed_at),
            "collectedKg": s.collected_kg, "note": s.note,
            "items": [
                {"kind": "REPORT", "demandKg": i.demand_kg, "priority": i.priority, "report": reports.get(i.report_id)} if i.report_id else
                {"kind": "HOUSEHOLD", "demandKg": i.demand_kg, "priority": i.priority,
                 "household": {"id": str(i.location_id), "label": locations[i.location_id].label if i.location_id in locations else "Household"}}
                for i in s.items
            ],
        } for n, s in enumerate(stops)],
        "path": [[lat, lng] for lng, lat in json.loads(path)["coordinates"]] if path else [],
        "revisions": revisions,
        "incidents": [_incident_dto(db, i) for i in incidents],
        "vehiclePosition": {"latitude": live[0], "longitude": live[1], "recordedAt": iso(live[2])} if live else None,
    })
    return data


def my_route(db: Session, auth: AuthContext) -> dict | None:
    """Driver: their live route (published or in progress). With none, the route they completed today
    (Asia/Kathmandu), so the app can still show the finished shift and its history."""
    assert_any_role(auth, ["COLLECTOR"])
    end_expired_routes(db, auth.organization_id)
    route = db.scalar(select(Route).where(Route.driver_id == auth.user_id, Route.status.in_(LIVE)))
    if route is None:
        today_start = datetime.now(KATHMANDU).replace(hour=0, minute=0, second=0, microsecond=0)
        route = db.scalar(
            select(Route).where(Route.driver_id == auth.user_id, Route.status == "COMPLETED", Route.completed_at >= today_start)
            .order_by(Route.completed_at.desc()).limit(1)
        )
    return get_route(db, auth, route.id) if route else None


def route_of_reports(db: Session, report_ids: list[uuid.UUID]) -> dict[uuid.UUID, dict]:
    """The live route each report is on (for the Reports page)."""
    if not report_ids:
        return {}
    rows = db.execute(
        select(RouteStopItem.report_id, Route).join(RouteStop, RouteStop.id == RouteStopItem.stop_id).join(Route, Route.id == RouteStop.route_id)
        .where(RouteStopItem.report_id.in_(report_ids), RouteStopItem.reserved)
    ).unique().all()
    return {rid: {"id": str(r.id), "reference": route_ref(r), "status": r.status} for rid, r in rows}
