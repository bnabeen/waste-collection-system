"""Algorithm stage 3: demand aggregation (proposal §5.3.3 step 3; task T7).

    "Identify requests located within nearby geographical areas. Group related requests into a
     common collection zone or demand cluster. Calculate the total or estimated demand of each
     cluster. Use the clusters as operational collection points for route planning."

The proposal does not fix a clustering method, so this one is the team's (explain it in the report):

1. Sort the demands by priority, highest first (ties: oldest first, then id, so the result is stable).
2. The highest-priority demand that is not yet in a cluster starts a new cluster (its "seed").
3. Every other free demand within `radius_m` of the seed joins it, nearest first, as long as the
   cluster's total demand stays within `max_demand_kg` (one vehicle must be able to take it).
4. The collection point is the member nearest the demand-weighted centre, so the vehicle stops at
   a real request location on the street, not at an average point that may be inside a building.

A cluster's priority is its highest member priority: grouping must never make an urgent request
wait longer. Seeding by priority means urgent requests are never absorbed into a low-priority group
far from them. The radius (75 m by default) is about what a collection crew walks from one stop.

This module is pure (no database, no clock) so it can be unit-tested.
"""

import math
from dataclasses import dataclass, field

EARTH_RADIUS_M = 6_371_000
DEFAULT_RADIUS_M = 75


def haversine_m(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    """Great-circle distance in metres."""
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lng2 - lng1)
    h = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * EARTH_RADIUS_M * math.asin(math.sqrt(min(1.0, h)))


@dataclass(frozen=True)
class Demand:
    """One thing to collect: a verified citizen request or a household on the zone's regular round."""

    key: str  # "report:<uuid>" or "location:<uuid>"
    latitude: float
    longitude: float
    demand_kg: float
    priority: float  # 0–100 (stage 2 score); households on the regular round use 0
    label: str
    order: float = 0  # tie-breaker, e.g. verification time as a timestamp (older first)


@dataclass
class Cluster:
    members: list[Demand] = field(default_factory=list)

    @property
    def demand_kg(self) -> float:
        return sum(m.demand_kg for m in self.members)

    @property
    def priority(self) -> float:
        return max(m.priority for m in self.members)

    @property
    def centre(self) -> tuple[float, float]:
        """Demand-weighted centre (latitude, longitude)."""
        total = self.demand_kg or len(self.members)
        weight = (lambda m: m.demand_kg) if self.demand_kg else (lambda m: 1)
        return (
            sum(m.latitude * weight(m) for m in self.members) / total,
            sum(m.longitude * weight(m) for m in self.members) / total,
        )

    @property
    def point(self) -> Demand:
        """The member nearest the centre: where the vehicle stops."""
        lat, lng = self.centre
        return min(self.members, key=lambda m: (haversine_m(lat, lng, m.latitude, m.longitude), m.key))

    @property
    def radius_m(self) -> float:
        """Farthest member from the collection point (how far the crew walks)."""
        p = self.point
        return max(haversine_m(p.latitude, p.longitude, m.latitude, m.longitude) for m in self.members)

    def label(self) -> str:
        first = self.point.label
        return first if len(self.members) == 1 else f"{first} + {len(self.members) - 1} nearby"


def cluster(demands: list[Demand], radius_m: float = DEFAULT_RADIUS_M, max_demand_kg: float | None = None) -> list[Cluster]:
    """Group demands into collection points (see the module notes). Clusters come out highest priority first."""
    ordered = sorted(demands, key=lambda d: (-d.priority, d.order, d.key))
    free = {d.key: d for d in ordered}
    clusters: list[Cluster] = []
    for seed in ordered:
        if seed.key not in free:
            continue
        del free[seed.key]
        group = Cluster([seed])
        nearby = sorted(
            ((haversine_m(seed.latitude, seed.longitude, d.latitude, d.longitude), d) for d in free.values()),
            key=lambda pair: (pair[0], pair[1].key),
        )
        for distance, d in nearby:
            if distance > radius_m:
                break
            if max_demand_kg is not None and group.demand_kg + d.demand_kg > max_demand_kg:
                continue
            group.members.append(d)
            del free[d.key]
        clusters.append(group)
    return clusters
