"""Algorithm stage 4: route optimization (proposal §5.3.3 step 4; task T9).

    "Use the current vehicle location as the starting point. Calculate road-based distances and
     travel times between collection zones. Consider vehicle capacity, collection time windows,
     route distance, travel time, and request priority. Generate an optimized sequence of
     collection zones using a vehicle-routing optimization algorithm."

The vehicle-routing model is solved with Google OR-Tools (named in the defence slides):

* Node 0 is the vehicle's current position, nodes 1..n are the collection points, and a dummy end
  node with zero cost lets the route finish at its last stop (the proposal does not say where a
  route ends; an unload trip is added by stage 5 when the vehicle is full).
* Cost: travel time in seconds (×10, so priority costs below can be whole numbers).
* Capacity dimension: each point's demand (kg) against the vehicle's remaining capacity.
* Time dimension: travel time plus service time at each point; each point may have a time window
  (earliest, latest), and nothing may finish after the shift ends (the horizon).
* Priority, two ways (team design, the proposal only says "request priority"):
  1. Every point may be left out, but leaving one out costs 10,000,000 + 100,000 × priority, far
     more than any route, so points are dropped only when capacity or time make it impossible,
     and then the lowest-priority ones first.
  2. A soft cost on the arrival time, (priority ÷ 20) per second, pulls urgent points earlier in the
     route, traded against extra travel.
* Search: cheapest-arc first solution, then guided local search for a fixed time. If the solver finds
  no solution in that time (for example on a busy server), `greedy()` builds the route instead:
  highest priority first, nearest first on equal priority, within capacity, time windows and the shift.

This module is pure (no database, no clock) so it can be unit-tested.
"""

import logging
from dataclasses import dataclass, field

from ortools.constraint_solver import pywrapcp, routing_enums_pb2

COST_SCALE = 10
DROP_BASE = 10_000_000
DROP_PER_PRIORITY_POINT = 100_000
PRIORITY_DIVISOR = 20

log = logging.getLogger(__name__)


@dataclass(frozen=True)
class Stop:
    demand_kg: float
    priority: float  # 0–100
    service_s: float
    earliest_s: float = 0  # time window, seconds after the route starts
    latest_s: float | None = None


@dataclass
class Solution:
    order: list[int]  # indexes into the stops list, in visiting order
    arrival_s: list[float]  # arrival time at each visited stop, seconds after the start
    dropped: list[int] = field(default_factory=list)
    distance_m: float = 0
    duration_s: float = 0  # until service at the last stop ends
    load_kg: float = 0


def evaluate(order: list[int], stops: list[Stop], distance_m: list[list[float]], duration_s: list[list[float]]) -> Solution:
    """Distance and arrival times of a given order (node 0 = start, stop i = node i + 1). Used for
    manual edits by staff, which are kept as given rather than re-optimized."""
    t, dist, prev, arrivals = 0.0, 0.0, 0, []
    for i in order:
        node = i + 1
        t += duration_s[prev][node]
        dist += distance_m[prev][node]
        t = max(t, stops[i].earliest_s)
        arrivals.append(t)
        t += stops[i].service_s
        prev = node
    return Solution(list(order), arrivals, [], dist, t if order else 0, sum(stops[i].demand_kg for i in order))


def solve(
    stops: list[Stop], distance_m: list[list[float]], duration_s: list[list[float]], *, capacity_kg: float,
    horizon_s: float, time_limit_s: float = 2.0,
) -> Solution:
    """Best visiting order found within `time_limit_s`. The matrices are (n + 1) × (n + 1), row 0 = start."""
    n = len(stops)
    if n == 0:
        return Solution([], [])
    end = n + 1
    manager = pywrapcp.RoutingIndexManager(n + 2, 1, [0], [end])
    routing = pywrapcp.RoutingModel(manager)
    horizon = max(1, int(horizon_s))

    def travel(i: int, j: int) -> int:
        return 0 if j == end or i == end else int(round(duration_s[i][j]))

    def service(i: int) -> int:
        return int(round(stops[i - 1].service_s)) if 1 <= i <= n else 0

    def cost_cb(a: int, b: int) -> int:
        return travel(manager.IndexToNode(a), manager.IndexToNode(b)) * COST_SCALE

    def time_cb(a: int, b: int) -> int:
        i, j = manager.IndexToNode(a), manager.IndexToNode(b)
        return service(i) + travel(i, j)

    def demand_cb(a: int) -> int:
        i = manager.IndexToNode(a)
        return int(round(stops[i - 1].demand_kg)) if 1 <= i <= n else 0

    routing.SetArcCostEvaluatorOfAllVehicles(routing.RegisterTransitCallback(cost_cb))
    routing.AddDimensionWithVehicleCapacity(
        routing.RegisterUnaryTransitCallback(demand_cb), 0, [max(0, int(capacity_kg))], True, "Load"
    )
    routing.AddDimension(routing.RegisterTransitCallback(time_cb), horizon, horizon, True, "Time")
    time = routing.GetDimensionOrDie("Time")

    for i, stop in enumerate(stops):
        index = manager.NodeToIndex(i + 1)
        latest = horizon if stop.latest_s is None else min(horizon, int(stop.latest_s))
        earliest = min(int(stop.earliest_s), latest)
        time.CumulVar(index).SetRange(earliest, latest)
        coefficient = int(round(stop.priority / PRIORITY_DIVISOR))
        if coefficient > 0:
            time.SetCumulVarSoftUpperBound(index, 0, coefficient)
        routing.AddDisjunction([index], DROP_BASE + int(round(stop.priority * DROP_PER_PRIORITY_POINT)))

    params = pywrapcp.DefaultRoutingSearchParameters()
    params.first_solution_strategy = routing_enums_pb2.FirstSolutionStrategy.PATH_CHEAPEST_ARC
    params.local_search_metaheuristic = routing_enums_pb2.LocalSearchMetaheuristic.GUIDED_LOCAL_SEARCH
    params.time_limit.FromMilliseconds(max(100, int(time_limit_s * 1000)))
    solution = routing.SolveWithParameters(params)
    if solution is None:
        # Never answer "drop everything" just because the search ran out of time.
        log.warning("OR-Tools found no route (status %s); using the greedy fallback.", routing.status())
        return greedy(stops, distance_m, duration_s, capacity_kg=capacity_kg, horizon_s=horizon_s)

    order, arrivals = [], []
    index = routing.Start(0)
    while not routing.IsEnd(index):
        node = manager.IndexToNode(index)
        if 1 <= node <= n:
            order.append(node - 1)
            arrivals.append(float(solution.Value(time.CumulVar(index))))
        index = solution.Value(routing.NextVar(index))
    visited = set(order)
    result = evaluate(order, stops, distance_m, duration_s)
    # Keep the solver's arrival times (they include any waiting for a time window).
    result.arrival_s = arrivals
    result.dropped = [i for i in range(n) if i not in visited]
    if order:
        result.duration_s = max(result.duration_s, arrivals[-1] + stops[order[-1]].service_s)
    return result


def greedy(
    stops: list[Stop], distance_m: list[list[float]], duration_s: list[list[float]], *, capacity_kg: float, horizon_s: float,
) -> Solution:
    """Fallback when OR-Tools finds nothing: repeatedly visit the highest-priority stop that still fits
    (capacity, its time window, finishing service before the shift ends); nearest first on equal priority."""
    order: list[int] = []
    t, load, prev = 0.0, 0.0, 0
    left = set(range(len(stops)))
    while True:
        best = None
        for i in left:
            s = stops[i]
            arrive = max(t + duration_s[prev][i + 1], s.earliest_s)
            fits = load + s.demand_kg <= capacity_kg and (s.latest_s is None or arrive <= s.latest_s) and arrive + s.service_s <= horizon_s
            if fits and (best is None or (-s.priority, duration_s[prev][i + 1]) < (-stops[best].priority, duration_s[prev][best + 1])):
                best = i
        if best is None:
            break
        t = max(t + duration_s[prev][best + 1], stops[best].earliest_s) + stops[best].service_s
        load += stops[best].demand_kg
        prev = best + 1
        order.append(best)
        left.remove(best)
    result = evaluate(order, stops, distance_m, duration_s)
    result.dropped = sorted(left)
    return result
