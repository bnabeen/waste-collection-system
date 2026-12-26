"""Vehicle location sharing (proposal §5.1.3 driver, supervisor suggestion S-2; task T12 / V5).

Collectors send batches of GPS readings while the route screen is open. Every reading is stored,
with the filter's verdict (`gps_filter.py`), so staff can compare the raw and filtered tracks.
Only accepted readings are used for the live map, for residents and later for route planning.
"""

import logging
import math
import uuid
from datetime import timedelta

import httpx
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from ...config import get_settings
from ...errors import not_found
from ...lib.authz import AuthContext, area_scope, assert_any_role
from ...lib.geo import point_sql
from ...lib.request_info import iso, utcnow
from ...models import CollectionLocation, Notification, Report, RoleAssignment, Route, RouteStop, User, VehiclePosition
from ..notifications.service import notify_user
from ..routing import distances
from . import gps_filter
from .schemas import PositionsIn

log = logging.getLogger("safairoute.tracking")

LIVE_WINDOW = timedelta(minutes=10)  # a vehicle with no accepted fix for 10 minutes is "not sharing"
RESIDENT_WINDOW = timedelta(minutes=5)
# Rough arrival estimate until road routing (OSRM, task T8) exists: straight-line distance × 1.4
# for street detours, at 15 km/h, a typical stop-and-go collection speed. Team assumption.
ROAD_FACTOR = 1.4
AVERAGE_SPEED_MPS = 15 / 3.6
NEAR_M = 200
# The "collection vehicle is nearby" alert goes out when an accepted fix is this close to a pending stop
# (straight line), so residents have a few minutes to bring their waste out. Team assumption.
APPROACH_ALERT_M = 300
MIN_SNAP_MOVE_M = 15  # readings closer than this to the last one say nothing about the road taken
MAX_SNAP_POINTS = 1500
LIVE_ROUTE = ("PUBLISHED", "IN_PROGRESS")


def _reading(p: VehiclePosition, lat: float, lng: float) -> gps_filter.Reading:
    return gps_filter.Reading(lat, lng, p.accuracy_m, p.recorded_at)


def record_positions(db: Session, auth: AuthContext, data: PositionsIn) -> dict:
    assert_any_role(auth, ["COLLECTOR"])
    now = utcnow()
    last = db.execute(
        select(VehiclePosition, func.ST_Y(VehiclePosition.location), func.ST_X(VehiclePosition.location))
        .where(VehiclePosition.collector_id == auth.user_id, VehiclePosition.accepted)
        .order_by(VehiclePosition.recorded_at.desc())
        .limit(1)
    ).first()
    last_reading = _reading(*last) if last else None

    points = sorted(data.points, key=lambda p: p.recorded_at)
    readings = [gps_filter.Reading(p.latitude, p.longitude, p.accuracy_m, p.recorded_at) for p in points]
    verdicts = gps_filter.run(readings, last_reading, now)
    trip_id = uuid.UUID(data.trip_id) if data.trip_id else None
    for p, reason in zip(points, verdicts, strict=True):
        db.add(
            VehiclePosition(
                organization_id=auth.organization_id, collector_id=auth.user_id, trip_id=trip_id,
                location=point_sql(p.latitude, p.longitude), accuracy_m=p.accuracy_m, speed_mps=p.speed_mps,
                heading_deg=p.heading_deg, recorded_at=p.recorded_at, accepted=reason is None, reject_reason=reason,
            )
        )
    fixes = [p for p, reason in zip(points, verdicts, strict=True) if reason is None]
    if fixes:
        _alert_nearby_residents(db, auth, fixes[-1].latitude, fixes[-1].longitude)
    db.commit()
    accepted = sum(r is None for r in verdicts)
    rejected: dict[str, int] = {}
    for r in verdicts:
        if r:
            rejected[r] = rejected.get(r, 0) + 1
    return {"accepted": accepted, "rejected": rejected}


def _alert_nearby_residents(db: Session, auth: AuthContext, lat: float, lng: float) -> int:
    """Vehicle approaching (proposal §4.1, task T18's distance check, in-app for now): when the driver's
    latest accepted fix is within APPROACH_ALERT_M of a pending stop on their live route, every resident
    that stop serves (the reporter of each request, the household of each regular-round location) gets
    one notification for this route. Returns how many were queued (committed by the caller)."""
    route = db.scalar(select(Route).where(Route.driver_id == auth.user_id, Route.status.in_(LIVE_ROUTE)))
    if route is None:
        return 0
    here = point_sql(lat, lng)
    near = db.execute(
        select(RouteStop, func.ST_Distance(func.Geography(RouteStop.location), func.Geography(here)))
        .where(RouteStop.route_id == route.id, RouteStop.kind == "COLLECT", RouteStop.status == "PENDING",
               func.ST_DWithin(func.Geography(RouteStop.location), func.Geography(here), APPROACH_ALERT_M))
    ).all()
    if not near:
        return 0
    already = set(db.scalars(select(Notification.user_id).where(Notification.route_id == route.id, Notification.kind == "VEHICLE_NEAR")).all())
    queued = 0
    for stop, distance in near:
        people: list[tuple[uuid.UUID, uuid.UUID | None]] = []
        for item in stop.items:
            if item.report_id:
                reporter = db.scalar(select(Report.reporter_id).where(Report.id == item.report_id))
                if reporter:
                    people.append((reporter, item.report_id))
            elif item.location_id:
                resident = db.scalar(select(CollectionLocation.resident_id).where(CollectionLocation.id == item.location_id))
                if resident:
                    people.append((resident, None))
        minutes = max(1, math.ceil(distance * ROAD_FACTOR / AVERAGE_SPEED_MPS / 60))
        for user_id, report_id in people:
            if user_id in already:
                continue
            already.add(user_id)
            notify_user(
                db, organization_id=route.organization_id, user_id=user_id, kind="VEHICLE_NEAR",
                title="Collection vehicle is nearby",
                body=f"{route.vehicle.registration_number} is about {round(distance / 10) * 10} m away (about {minutes} min). "
                     "Please bring your waste out now.",
                report_id=report_id, route_id=route.id,
            )
            queued += 1
    return queued


def _collector_scope(auth: AuthContext):
    """Collectors an admin or supervisor may watch: everyone for admins; for supervisors, collectors
    who work in one of their wards or organization-wide."""
    scope = area_scope(auth, ["ADMIN", "SUPERVISOR"])
    if scope == "ALL":
        return None
    return (
        select(RoleAssignment.user_id)
        .where(RoleAssignment.role == "COLLECTOR", or_(RoleAssignment.service_area_id.in_(scope), RoleAssignment.service_area_id.is_(None)))
    )


def _latest_accepted(db: Session, organization_id: uuid.UUID, since, collector_ids=None):
    """The newest accepted reading of each collector since `since` (PostgreSQL DISTINCT ON)."""
    query = (
        select(VehiclePosition, func.ST_Y(VehiclePosition.location), func.ST_X(VehiclePosition.location), User.display_name)
        .join(User, User.id == VehiclePosition.collector_id)
        .where(VehiclePosition.organization_id == organization_id, VehiclePosition.accepted, VehiclePosition.recorded_at > since, User.status == "ACTIVE")
        .order_by(VehiclePosition.collector_id, VehiclePosition.recorded_at.desc())
        .distinct(VehiclePosition.collector_id)
    )
    if collector_ids is not None:
        query = query.where(VehiclePosition.collector_id.in_(collector_ids))
    return db.execute(query).all()


def _position_dto(p: VehiclePosition, lat: float, lng: float) -> dict:
    return {
        "latitude": lat, "longitude": lng, "accuracyM": p.accuracy_m, "speedMps": p.speed_mps,
        "headingDeg": p.heading_deg, "recordedAt": iso(p.recorded_at),
    }


def live_vehicles(db: Session, auth: AuthContext) -> list[dict]:
    assert_any_role(auth, ["ADMIN", "SUPERVISOR"])
    rows = _latest_accepted(db, auth.organization_id, utcnow() - LIVE_WINDOW, _collector_scope(auth))
    return [
        {"collector": {"id": str(p.collector_id), "displayName": name}, "tripId": str(p.trip_id) if p.trip_id else None, "position": _position_dto(p, lat, lng)}
        for p, lat, lng, name in rows
    ]


def collector_track(db: Session, auth: AuthContext, collector_id: uuid.UUID, hours: int) -> dict:
    """Every reading (accepted and dropped) of one collector, oldest first, for the raw-vs-filtered view."""
    collector, rows = _track_rows(db, auth, collector_id, hours)
    return {
        "collector": {"id": str(collector.id), "displayName": collector.display_name},
        "points": [{**_position_dto(p, lat, lng), "accepted": p.accepted, "rejectReason": p.reject_reason} for p, lat, lng in rows],
    }


def collector_road_path(db: Session, auth: AuthContext, collector_id: uuid.UUID, hours: int) -> dict:
    """The kept readings snapped to roads with OSRM map matching (task T19, supervisor suggestion S-2).
    `lines` is empty with a `note` when road matching is not possible; the filtered track still shows."""
    _, rows = _track_rows(db, auth, collector_id, hours)
    trail: list[tuple[float, float, float, int]] = []
    for p, lat, lng in rows:
        t = int(p.recorded_at.timestamp())
        # A parked truck's readings wander around one spot, which would draw false little detours.
        if p.accepted and (not trail or (t > trail[-1][3] and _distance_m(trail[-1][0], trail[-1][1], lat, lng) > max(MIN_SNAP_MOVE_M, p.accuracy_m))):
            trail.append((lat, lng, p.accuracy_m, t))
    trail = trail[-MAX_SNAP_POINTS:]
    osrm_url = get_settings().osrm_url
    if not osrm_url:
        return {"lines": [], "note": "Road matching needs the road-routing service (OSRM), which is not set up."}
    if len(trail) < 2:
        return {"lines": [], "note": "The truck has not moved enough yet to follow it on the roads."}
    try:
        lines = distances.osrm_match(osrm_url, trail)
    except (httpx.HTTPError, ValueError, KeyError) as exc:
        log.warning("OSRM match failed: %s", exc)
        return {"lines": [], "note": "The road-routing service did not answer, so the path is shown as recorded."}
    return {"lines": lines, "note": None if lines else "These readings do not follow any mapped road."}


def _track_rows(db: Session, auth: AuthContext, collector_id: uuid.UUID, hours: int):
    assert_any_role(auth, ["ADMIN", "SUPERVISOR"])
    scope = _collector_scope(auth)
    query = select(User).where(User.id == collector_id, User.organization_id == auth.organization_id)
    if scope is not None:
        query = query.where(User.id.in_(scope))
    collector = db.scalar(query)
    if collector is None:
        raise not_found("Collector not found.")
    rows = db.execute(
        select(VehiclePosition, func.ST_Y(VehiclePosition.location), func.ST_X(VehiclePosition.location))
        .where(VehiclePosition.collector_id == collector_id, VehiclePosition.recorded_at > utcnow() - timedelta(hours=hours))
        .order_by(VehiclePosition.recorded_at)
        .limit(5000)
    ).all()
    return collector, rows


def _distance_m(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    a = gps_filter.Reading(lat1, lng1, 0, utcnow())
    b = gps_filter.Reading(lat2, lng2, 0, utcnow())
    return gps_filter.distance_m(a, b)


def vehicles_for_resident(db: Session, auth: AuthContext) -> dict:
    """Collection vehicles serving the resident's ward that are sharing their location now, nearest
    first, with distance and a rough arrival time to the resident's home. Residents see only the
    latest position (no track) and only while the driver is sharing."""
    assert_any_role(auth, ["RESIDENT"])
    home = db.execute(
        select(CollectionLocation, func.ST_Y(CollectionLocation.location), func.ST_X(CollectionLocation.location))
        .where(CollectionLocation.resident_id == auth.user_id, CollectionLocation.active)
    ).first()
    area_id = home[0].service_area_id if home else next((a.service_area_id for a in auth.assignments if a.role == "RESIDENT"), None)
    if area_id is None:
        return {"home": None, "vehicles": []}
    serving = select(RoleAssignment.user_id).where(
        RoleAssignment.role == "COLLECTOR", or_(RoleAssignment.service_area_id == area_id, RoleAssignment.service_area_id.is_(None))
    )
    vehicles = []
    for p, lat, lng, name in _latest_accepted(db, auth.organization_id, utcnow() - RESIDENT_WINDOW, serving):
        item = {"id": str(p.collector_id), "label": name, "position": _position_dto(p, lat, lng), "distanceM": None, "etaMinutes": None, "near": False}
        if home:
            d = _distance_m(home[1], home[2], lat, lng)
            item["distanceM"] = round(d)
            item["etaMinutes"] = max(1, math.ceil(d * ROAD_FACTOR / AVERAGE_SPEED_MPS / 60))
            item["near"] = d <= NEAR_M
        vehicles.append(item)
    vehicles.sort(key=lambda v: v["distanceM"] if v["distanceM"] is not None else math.inf)
    return {"home": {"latitude": home[1], "longitude": home[2]} if home else None, "vehicles": vehicles}
