"""Road distances and travel times between points (proposal §5.3.3 step 4; task T8).

    "Calculate road-based distances and travel times between collection zones."

The defence slides name OSRM (Open Source Routing Machine) on OpenStreetMap roads. When `OSRM_URL`
is set, the matrix comes from OSRM's `table` service and the route line from its `route` service.
Without OSRM (or if it does not answer), an estimate is used and the plan says so
(`source = "ESTIMATE"`): straight-line distance × 1.4 for street detours at 15 km/h, the same
stop-and-go collection speed the resident's arrival estimate uses (team assumptions).

Road blockages reported by drivers (stage 5) are applied here: a leg whose straight line passes
within a blockage's radius is made much slower (×10), so the optimizer goes around it whenever
another order exists; a collection point inside a blockage is not reachable at all. OSRM cannot be
told about a temporary blockage, so this check uses the straight line between the two points:
an approximation, stated in the plan's assumptions.
"""

import logging
import math
from dataclasses import dataclass

import httpx

from .clustering import haversine_m

log = logging.getLogger("safairoute.routing")

ROAD_FACTOR = 1.4
AVERAGE_SPEED_MPS = 15 / 3.6
BLOCKAGE_SLOWDOWN = 10
OSRM_TIMEOUT_S = 8

LatLng = tuple[float, float]  # (latitude, longitude)


@dataclass(frozen=True)
class Blockage:
    latitude: float
    longitude: float
    radius_m: float


@dataclass
class Matrix:
    distance_m: list[list[float]]
    duration_s: list[list[float]]
    source: str  # "OSRM" or "ESTIMATE"
    note: str | None = None


def estimate(points: list[LatLng]) -> Matrix:
    n = len(points)
    dist = [[0.0] * n for _ in range(n)]
    dur = [[0.0] * n for _ in range(n)]
    for i, a in enumerate(points):
        for j, b in enumerate(points):
            if i != j:
                d = haversine_m(a[0], a[1], b[0], b[1]) * ROAD_FACTOR
                dist[i][j] = d
                dur[i][j] = d / AVERAGE_SPEED_MPS
    return Matrix(dist, dur, "ESTIMATE")


def _coords(points: list[LatLng]) -> str:
    # OSRM wants longitude,latitude pairs separated by semicolons.
    return ";".join(f"{lng:.6f},{lat:.6f}" for lat, lng in points)


def osrm_table(base_url: str, points: list[LatLng]) -> Matrix:
    url = f"{base_url.rstrip('/')}/table/v1/driving/{_coords(points)}"
    res = httpx.get(url, params={"annotations": "distance,duration"}, timeout=OSRM_TIMEOUT_S)
    res.raise_for_status()
    body = res.json()
    if body.get("code") != "Ok":
        raise ValueError(f"OSRM answered {body.get('code')}")
    fallback = estimate(points)
    dist, dur = body["distances"], body["durations"]
    # A pair OSRM cannot connect (null) falls back to the estimate for that pair.
    for i in range(len(points)):
        for j in range(len(points)):
            if dist[i][j] is None or dur[i][j] is None:
                dist[i][j], dur[i][j] = fallback.distance_m[i][j], fallback.duration_s[i][j]
    return Matrix(dist, dur, "OSRM")


def matrix(points: list[LatLng], osrm_url: str | None) -> Matrix:
    """OSRM when configured and reachable, otherwise the estimate (with a note saying why)."""
    if not osrm_url:
        return estimate(points)
    try:
        return osrm_table(osrm_url, points)
    except (httpx.HTTPError, ValueError, KeyError) as exc:
        log.warning("OSRM table failed, using the estimate: %s", exc)
        m = estimate(points)
        m.note = "The road-routing service did not answer, so distances are estimated."
        return m


def osrm_path(osrm_url: str | None, points: list[LatLng]) -> list[LatLng] | None:
    """The road line through `points` in order (OSRM `route`), or None without OSRM."""
    if not osrm_url or len(points) < 2:
        return None
    try:
        res = httpx.get(
            f"{osrm_url.rstrip('/')}/route/v1/driving/{_coords(points)}",
            params={"overview": "full", "geometries": "geojson"}, timeout=OSRM_TIMEOUT_S,
        )
        res.raise_for_status()
        coords = res.json()["routes"][0]["geometry"]["coordinates"]
        return [(lat, lng) for lng, lat in coords]
    except (httpx.HTTPError, ValueError, KeyError, IndexError) as exc:
        log.warning("OSRM route failed, drawing straight lines: %s", exc)
        return None


MATCH_CHUNK = 100  # OSRM's default limit of points per `match` request


def osrm_match(osrm_url: str, points: list[tuple[float, float, float, int]]) -> list[list[LatLng]]:
    """Snap a GPS trail of (latitude, longitude, accuracy m, unix time) to the roads it was driven on (OSRM `match`,
    task T19). Returns road lines; there is a break where OSRM found no believable road between two readings.
    Raises when OSRM does not answer."""
    lines: list[list[LatLng]] = []
    # Pieces share one reading, so the line has no hole where a long trail is split.
    for i in range(0, max(1, len(points) - 1), MATCH_CHUNK - 1):
        piece = points[i:i + MATCH_CHUNK]
        if len(piece) < 2:
            break
        res = httpx.get(
            f"{osrm_url.rstrip('/')}/match/v1/driving/{_coords([(lat, lng) for lat, lng, _, _ in piece])}",
            params={"overview": "full", "geometries": "geojson", "tidy": "true", "gaps": "split",
                    "timestamps": ";".join(str(t) for *_, t in piece),
                    # How far the true place may be from the reading; at least 10 m, since roads are drawn as thin lines.
                    "radiuses": ";".join(f"{max(10.0, a):.0f}" for _, _, a, _ in piece)},
            timeout=OSRM_TIMEOUT_S,
        )
        body = res.json()
        if body.get("code") == "NoMatch":
            continue
        res.raise_for_status()
        lines += [[(lat, lng) for lng, lat in m["geometry"]["coordinates"]] for m in body["matchings"]]
    return lines


# ───────── Road blockages ─────────


def _segment_distance_m(p: LatLng, a: LatLng, b: LatLng) -> float:
    """Distance from point p to segment a–b, on a local flat projection (fine over a few km)."""
    lat0 = math.radians(p[0])
    def xy(q: LatLng) -> tuple[float, float]:
        return (math.radians(q[1]) * math.cos(lat0) * 6_371_000, math.radians(q[0]) * 6_371_000)
    (px, py), (ax, ay), (bx, by) = xy(p), xy(a), xy(b)
    dx, dy = bx - ax, by - ay
    length2 = dx * dx + dy * dy
    t = 0.0 if length2 == 0 else max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / length2))
    return math.hypot(px - (ax + t * dx), py - (ay + t * dy))


def inside(blockage: Blockage, point: LatLng) -> bool:
    return haversine_m(blockage.latitude, blockage.longitude, point[0], point[1]) <= blockage.radius_m


def apply_blockages(m: Matrix, points: list[LatLng], blockages: list[Blockage]) -> int:
    """Slow down every leg that crosses a blockage. Returns how many legs were affected."""
    affected = 0
    for i, a in enumerate(points):
        for j, b in enumerate(points):
            if i == j:
                continue
            if any(_segment_distance_m((bl.latitude, bl.longitude), a, b) <= bl.radius_m for bl in blockages):
                m.duration_s[i][j] *= BLOCKAGE_SLOWDOWN
                affected += 1
    return affected
