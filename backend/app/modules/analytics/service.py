"""Reports and statistics (task T20; proposal §5.1.3 municipal: "statistics related to collection
activities, requests, complaints, routes, and vehicle performance"; sysem-design.md §17).

Everything is computed from the stored routes and reports when asked; nothing is estimated or cached.
Definitions (one set for the cards, the chart, the tables and the CSV export):

- **Period**: Kathmandu dates, both ends included. A route and its stops belong to the day its shift
  starts. A report belongs to the day it was sent; a closed report also counts on the day it was closed.
- **Routes**: only those sent to a driver. Proposals never sent are left out.
- **Stops**: collection stops of a route's current plan (unload stops and stops replaced by a re-plan are left out):
  `collected`, `skipped` (by the driver, with a reason), `notReached` (still open when the shift ended),
  `pending` (route still running), `cancelled` (staff stopped the route, or a breakdown handed them over).
- **Completion rate** = collected / (collected + skipped + notReached). Pending and cancelled stops
  are not failures, so they are not in it. None (shown as "—") when there is nothing to divide by.
- **On time**: collected stops reached at most 15 minutes after their planned arrival.
- **GPS distance**: measured along the driver's kept GPS readings while the route ran. Parts driven
  without GPS are missing, so it can be lower than the real distance.
"""

import uuid
from collections import defaultdict
from datetime import date, datetime, time, timedelta
from statistics import median
from zoneinfo import ZoneInfo

from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from ...errors import field_error
from ...lib.authz import AuthContext, area_scope, assert_any_role
from ...lib.request_info import iso, utcnow
from ...models import Report, Route, RouteRevision, RouteStop, ServiceArea
from ..reports.categories import CATEGORY_LABEL, OPEN_STATUSES
from ..routing import service as routing
from ..routing.clustering import haversine_m

KATHMANDU = ZoneInfo("Asia/Kathmandu")
STAFF = ["ADMIN", "SUPERVISOR"]
DEFAULT_DAYS = 30
MAX_DAYS = 366
ON_TIME = timedelta(minutes=15)
# GPS distance: a parked truck's readings wander a few metres, so a move counts only beyond this.
MIN_MOVE_M = 15
GPS_BUCKET_S = 20
STOP_KEYS = ("collected", "skipped", "notReached", "pending", "cancelled")


def _day(d: datetime) -> date:
    return d.astimezone(KATHMANDU).date()


def _rate(part: int, whole: int) -> float | None:
    return round(part / whole, 4) if whole else None


def stop_outcome(stop_status: str, route_status: str, handed_over: bool) -> str:
    """Which of STOP_KEYS a stop counts as (see the module notes)."""
    if stop_status == "COMPLETED":
        return "collected"
    if stop_status == "SKIPPED":
        return "cancelled" if handed_over else "skipped"
    return {"COMPLETED": "notReached", "CANCELLED": "cancelled"}.get(route_status, "pending")


def track_length_m(points: list[tuple[float, float, float]]) -> float:
    """Length of a GPS track of (latitude, longitude, accuracy) in metres. The reference point moves only
    when the truck has clearly moved (more than the reading's own error), so standing still adds nothing."""
    total, last = 0.0, None
    for lat, lng, accuracy in points:
        if last is None:
            last = (lat, lng)
            continue
        moved = haversine_m(last[0], last[1], lat, lng)
        if moved > max(MIN_MOVE_M, accuracy):
            total += moved
            last = (lat, lng)
    return total


def _gps_distances(db: Session, route_ids: list[uuid.UUID]) -> dict[uuid.UUID, float]:
    """Metres driven per route, from the driver's kept readings between start and end (one per 20 s)."""
    if not route_ids:
        return {}
    rows = db.execute(text(f"""
        SELECT DISTINCT ON (r.id, floor(extract(epoch FROM p.recorded_at) / {GPS_BUCKET_S}))
               r.id, ST_Y(p.location) AS lat, ST_X(p.location) AS lng, p.accuracy_m
        FROM routes r
        JOIN vehicle_positions p ON p.collector_id = r.driver_id AND p.accepted
             AND p.recorded_at >= r.started_at AND p.recorded_at <= COALESCE(r.completed_at, now())
        WHERE r.id = ANY(:ids) AND r.started_at IS NOT NULL
        ORDER BY r.id, floor(extract(epoch FROM p.recorded_at) / {GPS_BUCKET_S}), p.recorded_at
    """), {"ids": route_ids}).all()
    tracks: dict[uuid.UUID, list[tuple[float, float, float]]] = defaultdict(list)
    for route_id, lat, lng, accuracy in rows:
        tracks[route_id].append((lat, lng, accuracy))
    return {k: track_length_m(v) for k, v in tracks.items()}


def _period(start: date | None, end: date | None) -> tuple[date, date]:
    end = end or _day(utcnow())
    start = start or end - timedelta(days=DEFAULT_DAYS - 1)
    if end < start:
        raise field_error("to", "The last day cannot be before the first day.")
    if (end - start).days >= MAX_DAYS:
        raise field_error("from", "Choose a period of at most one year.")
    return start, end


def summary(db: Session, auth: AuthContext, start: date | None, end: date | None, service_area_id: uuid.UUID | None) -> dict:
    assert_any_role(auth, STAFF)
    start, end = _period(start, end)
    routing.end_expired_routes(db, auth.organization_id)  # so stops of a forgotten route count as not reached
    since = datetime.combine(start, time.min, KATHMANDU)
    until = datetime.combine(end + timedelta(days=1), time.min, KATHMANDU)

    scope = area_scope(auth, STAFF)

    def mine(query, area_column):
        if scope != "ALL":
            query = query.where(area_column.in_(scope))
        return query.where(area_column == service_area_id) if service_area_id else query

    # ───── Routes and stops ─────
    routes = db.scalars(mine(
        select(Route).where(Route.organization_id == auth.organization_id, Route.published_at.is_not(None),
                            Route.shift_start >= since, Route.shift_start < until), Route.service_area_id)).unique().all()
    route_ids = [r.id for r in routes]
    stops_of: dict[uuid.UUID, list] = defaultdict(list)
    if route_ids:
        for s in db.execute(
            select(RouteStop.route_id, RouteStop.kind, RouteStop.status, RouteStop.note, RouteStop.leg_distance_m, RouteStop.collected_kg,
                   RouteStop.arrived_at, RouteStop.planned_arrival)
            .where(RouteStop.route_id.in_(route_ids), RouteStop.status != "REPLACED")
        ):
            stops_of[s.route_id].append(s)
    gps = _gps_distances(db, route_ids)

    days = {start + timedelta(days=i): {"collected": 0, "skipped": 0, "notReached": 0, "collectedKg": 0.0, "reportsSent": 0, "reportsClosed": 0}
            for i in range((end - start).days + 1)}
    stops = dict.fromkeys(STOP_KEYS, 0)
    vehicles: dict[uuid.UUID, dict] = {}
    areas: dict[uuid.UUID, dict] = {}

    def area_row(area: ServiceArea) -> dict:
        return areas.setdefault(area.id, {
            "id": str(area.id), "name": area.name, "reportsSent": 0, "reportsClosed": 0, "openNow": 0, "routes": 0,
            "stopsCollected": 0, "stopsMissed": 0, "collectedKg": 0.0,
        })

    on_time = timed = 0
    planned_m = gps_m = total_kg = 0.0
    for r in routes:
        handed_over = (r.settings or {}).get("endedBy") == "VEHICLE_BREAKDOWN"
        area, day = area_row(r.service_area), days[_day(r.shift_start)]
        v = vehicles.setdefault(r.vehicle_id, {
            "id": str(r.vehicle_id), "registrationNumber": r.vehicle.registration_number, "label": r.vehicle.label, "routes": 0,
            "stopsCollected": 0, "stopsMissed": 0, "collectedKg": 0.0, "plannedDistanceM": 0.0, "gpsDistanceM": 0.0, "workMinutes": 0.0, "loads": [],
        })
        kg = 0.0
        for s in stops_of[r.id]:
            planned_m += s.leg_distance_m
            v["plannedDistanceM"] += s.leg_distance_m
            if s.kind != "COLLECT":
                continue
            outcome = stop_outcome(s.status, r.status, handed_over and s.note == "Vehicle breakdown")
            stops[outcome] += 1
            if outcome in day:
                day[outcome] += 1
            if outcome == "collected":
                kg += s.collected_kg or 0
                area["stopsCollected"] += 1
                v["stopsCollected"] += 1
                if s.arrived_at:
                    timed += 1
                    on_time += s.arrived_at <= s.planned_arrival + ON_TIME
            elif outcome in ("skipped", "notReached"):
                area["stopsMissed"] += 1
                v["stopsMissed"] += 1
        total_kg += kg
        day["collectedKg"] += kg
        area["collectedKg"] += kg
        area["routes"] += 1
        v["collectedKg"] += kg
        v["routes"] += 1
        v["gpsDistanceM"] += gps.get(r.id, 0)
        gps_m += gps.get(r.id, 0)
        if r.started_at:
            v["workMinutes"] += max(0.0, ((r.completed_at or utcnow()) - r.started_at).total_seconds() / 60)
            if r.capacity_kg:
                v["loads"].append(kg / r.capacity_kg)

    replans = db.execute(
        select(RouteRevision.reason, func.count()).where(RouteRevision.route_id.in_(route_ids), RouteRevision.revision > 1)
        .group_by(RouteRevision.reason).order_by(func.count().desc(), RouteRevision.reason)
    ).all() if route_ids else []

    # ───── Citizen requests and reports ─────
    base = select(Report.category, Report.status, Report.created_at, Report.closed_at, Report.service_area_id).where(Report.organization_id == auth.organization_id)
    sent = db.execute(mine(base.where(Report.created_at >= since, Report.created_at < until), Report.service_area_id)).all()
    closed = db.execute(mine(base.where(Report.status == "CLOSED", Report.closed_at >= since, Report.closed_at < until), Report.service_area_id)).all()
    open_now = dict(db.execute(mine(
        select(Report.service_area_id, func.count()).where(Report.organization_id == auth.organization_id, Report.status.in_(OPEN_STATUSES))
        .group_by(Report.service_area_id), Report.service_area_id)).all())
    area_ids = {r.service_area_id for r in [*sent, *closed]} | set(open_now)
    names = {a.id: a for a in db.scalars(select(ServiceArea).where(ServiceArea.id.in_(area_ids)))} if area_ids else {}
    categories = {c: {"category": c, "label": label, "sent": 0, "closed": 0, "rejected": 0, "open": 0} for c, label in CATEGORY_LABEL.items()}
    for r in sent:
        days[_day(r.created_at)]["reportsSent"] += 1
        area_row(names[r.service_area_id])["reportsSent"] += 1
        c = categories[r.category]
        c["sent"] += 1
        c["closed" if r.status == "CLOSED" else "rejected" if r.status == "REJECTED" else "open"] += 1
    for r in closed:
        days[_day(r.closed_at)]["reportsClosed"] += 1
        area_row(names[r.service_area_id])["reportsClosed"] += 1
    for area_id, count in open_now.items():
        area_row(names[area_id])["openNow"] = count
    hours = [(r.closed_at - r.created_at).total_seconds() / 3600 for r in closed]

    due = stops["collected"] + stops["skipped"] + stops["notReached"]
    return {
        "period": {"from": start.isoformat(), "to": end.isoformat(), "timeZone": "Asia/Kathmandu"},
        "asOf": iso(utcnow()),
        "collection": {
            **stops, "completionRate": _rate(stops["collected"], due), "collectedKg": round(total_kg, 1), "onTimeRate": _rate(on_time, timed),
        },
        "routes": {
            "total": len(routes), "completed": sum(r.status == "COMPLETED" for r in routes), "cancelled": sum(r.status == "CANCELLED" for r in routes),
            "live": sum(r.status in routing.LIVE for r in routes), "plannedDistanceM": round(planned_m), "gpsDistanceM": round(gps_m),
            "replans": [{"reason": reason, "label": routing.REASON_LABEL.get(reason, reason), "count": n} for reason, n in replans],
        },
        "reports": {
            "sent": len(sent), "requests": categories["ADDITIONAL_COLLECTION"]["sent"], "complaints": len(sent) - categories["ADDITIONAL_COLLECTION"]["sent"],
            "closed": len(closed), "openNow": sum(open_now.values()), "medianHoursToClose": round(median(hours), 1) if hours else None,
            "byCategory": sorted(categories.values(), key=lambda c: -c["sent"]),
        },
        "daily": [{"date": d.isoformat(), **{k: round(v, 1) for k, v in row.items()}} for d, row in days.items()],
        "vehicles": [
            {**{k: v[k] for k in ("id", "registrationNumber", "label", "routes", "stopsCollected", "stopsMissed")},
             "collectedKg": round(v["collectedKg"], 1), "plannedDistanceM": round(v["plannedDistanceM"]), "gpsDistanceM": round(v["gpsDistanceM"]),
             "workMinutes": round(v["workMinutes"]), "averageLoad": round(sum(v["loads"]) / len(v["loads"]), 4) if v["loads"] else None}
            for v in sorted(vehicles.values(), key=lambda v: v["registrationNumber"])
        ],
        "areas": [{**a, "collectedKg": round(a["collectedKg"], 1)} for a in sorted(areas.values(), key=lambda a: a["name"])],
    }
