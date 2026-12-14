"""GPS accuracy filtering for driver location sharing (supervisor suggestion S-2; task T12 / V5).

Phone GPS can be off by tens of metres, especially between buildings, and sometimes jumps to a
wrong place for a moment. Each reading is checked against the last *accepted* one:

1. POOR_ACCURACY   - the phone itself says the fix is worse than MAX_ACCURACY_M (30 m).
2. FUTURE_TIME     - the reading's time is more than 2 minutes ahead of the server clock.
3. STALE           - the reading is more than an hour old (an old queue; useless for live tracking).
4. OUT_OF_ORDER    - not newer than the last accepted reading (duplicate or late delivery).
5. IMPOSSIBLE_JUMP - reaching it from the last accepted point would need more than MAX_SPEED_MPS
                     (25 m/s = 90 km/h, above any waste truck in town). The two accuracy radii are
                     subtracted from the distance first, so normal GPS wobble is not called a jump.

Thresholds are the team's choice (the proposal names the problem in §4.2, not the numbers). The
module is pure, so it can be unit-tested; the phone applies rule 1 too, to save data.
"""

import math
from dataclasses import dataclass
from datetime import datetime, timedelta

MAX_ACCURACY_M = 30.0
MAX_SPEED_MPS = 25.0
MAX_CLOCK_AHEAD = timedelta(minutes=2)
MAX_AGE = timedelta(hours=1)
EARTH_RADIUS_M = 6_371_000


@dataclass(frozen=True)
class Reading:
    latitude: float
    longitude: float
    accuracy_m: float
    recorded_at: datetime


def distance_m(a: Reading, b: Reading) -> float:
    """Great-circle (haversine) distance in metres."""
    lat1, lat2 = math.radians(a.latitude), math.radians(b.latitude)
    dlat, dlng = lat2 - lat1, math.radians(b.longitude - a.longitude)
    h = math.sin(dlat / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin(dlng / 2) ** 2
    return 2 * EARTH_RADIUS_M * math.asin(math.sqrt(h))


def check(reading: Reading, last_accepted: Reading | None, now: datetime) -> str | None:
    """None if the reading is accepted, otherwise the reason it is dropped."""
    if reading.accuracy_m > MAX_ACCURACY_M:
        return "POOR_ACCURACY"
    if reading.recorded_at > now + MAX_CLOCK_AHEAD:
        return "FUTURE_TIME"
    if reading.recorded_at < now - MAX_AGE:
        return "STALE"
    if last_accepted is None:
        return None
    seconds = (reading.recorded_at - last_accepted.recorded_at).total_seconds()
    if seconds <= 0:
        return "OUT_OF_ORDER"
    moved = max(0.0, distance_m(last_accepted, reading) - last_accepted.accuracy_m - reading.accuracy_m)
    if moved / max(seconds, 1.0) > MAX_SPEED_MPS:
        return "IMPOSSIBLE_JUMP"
    return None


def run(readings: list[Reading], last_accepted: Reading | None, now: datetime) -> list[str | None]:
    """Filter a batch in time order; each accepted reading becomes the reference for the next."""
    results = []
    for r in readings:
        reason = check(r, last_accepted, now)
        if reason is None:
            last_accepted = r
        results.append(reason)
    return results
