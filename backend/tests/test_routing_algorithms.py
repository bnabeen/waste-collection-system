"""Algorithm stages 3 and 4 and the distance matrix as pure functions (tasks T7, T8, T9).

These double as the unit test cases for the report's testing chapter: each test states the rule.
"""

import pytest

from app.modules.routing import distances
from app.modules.routing.clustering import Demand, cluster, haversine_m
from app.modules.routing import optimizer
from app.modules.routing.optimizer import Stop, evaluate, greedy, solve

LAT, LNG = 27.697516, 85.3674499  # Aksharaa School, the test area's centre
M_LAT = 1 / 111_195  # degrees of latitude per metre


def north(metres: float, east: float = 0) -> tuple[float, float]:
    return LAT + metres * M_LAT, LNG + east * M_LAT / 0.8858  # cos(27.7°) ≈ 0.8858


def demand(key: str, metres_north: float, kg: float = 25, priority: float = 50, east: float = 0, order: float = 0) -> Demand:
    lat, lng = north(metres_north, east)
    return Demand(key, lat, lng, kg, priority, key, order)


# ───────── Stage 3: demand aggregation ─────────


def test_nearby_requests_form_one_collection_point_with_their_total_demand():
    groups = cluster([demand("a", 0), demand("b", 30), demand("c", 60), demand("far", 500)], radius_m=75)
    assert sorted(len(g.members) for g in groups) == [1, 3]
    big = next(g for g in groups if len(g.members) == 3)
    assert big.demand_kg == 75
    # The vehicle stops at a real request: the member nearest the weighted centre (b, at 30 m).
    assert big.point.key == "b"
    assert big.label() == "b + 2 nearby"


def test_cluster_priority_is_its_most_urgent_member_and_urgent_requests_seed_clusters():
    # "urgent" is 70 m from "low1" but 140 m from "low2": seeded first, it keeps low1 and leaves low2.
    groups = cluster([demand("low1", 70, priority=10), demand("urgent", 0, priority=90), demand("low2", 140, priority=10)], radius_m=75)
    assert groups[0].priority == 90
    assert {m.key for m in groups[0].members} == {"urgent", "low1"}
    assert [m.key for m in groups[1].members] == ["low2"]


def test_a_cluster_never_exceeds_what_one_vehicle_can_carry():
    groups = cluster([demand(f"d{i}", i * 5, kg=40) for i in range(5)], radius_m=75, max_demand_kg=100)
    assert all(g.demand_kg <= 100 for g in groups)
    assert sum(len(g.members) for g in groups) == 5


def test_clustering_is_stable():
    ds = [demand(f"d{i}", i * 20, priority=50, order=i) for i in range(6)]
    assert [[m.key for m in g.members] for g in cluster(ds)] == [[m.key for m in g.members] for g in cluster(list(reversed(ds)))]


# ───────── Distances (T8) ─────────


def test_estimate_uses_detour_factor_and_collection_speed():
    m = distances.estimate([north(0), north(1000)])
    assert m.source == "ESTIMATE"
    assert m.distance_m[0][1] == pytest.approx(1400, rel=0.01)  # 1 km straight line × 1.4
    assert m.duration_s[0][1] == pytest.approx(1400 / (15 / 3.6), rel=0.01)  # at 15 km/h


def test_without_a_routing_service_the_matrix_is_estimated():
    assert distances.matrix([north(0), north(100)], None).source == "ESTIMATE"


def test_unreachable_osrm_falls_back_to_the_estimate_with_a_note():
    m = distances.matrix([north(0), north(100)], "http://127.0.0.1:9")  # nothing listens on port 9
    assert m.source == "ESTIMATE" and "did not answer" in m.note


def test_a_road_blockage_slows_only_the_legs_that_cross_it():
    points = [north(0), north(400), north(0, east=400)]
    m = distances.estimate(points)
    before = [row[:] for row in m.duration_s]
    block = distances.Blockage(*north(200), radius_m=30)
    assert distances.apply_blockages(m, points, [block]) == 2  # start→north and back
    assert m.duration_s[0][1] == pytest.approx(before[0][1] * 10)
    assert m.duration_s[0][2] == pytest.approx(before[0][2])
    assert distances.inside(block, north(210)) and not distances.inside(block, north(260))


# ───────── Stage 4: route optimization ─────────


def plan(points, stops, **kw):
    m = distances.estimate(points)
    kw.setdefault("capacity_kg", 1000)
    kw.setdefault("horizon_s", 8 * 3600)
    return solve(stops, m.distance_m, m.duration_s, time_limit_s=0.3, **kw), m


def test_route_starts_at_the_vehicle_and_visits_points_in_a_sensible_order():
    # Vehicle at 0 m; points at 300, 100, 200 m north: the best order is 100 → 200 → 300.
    points = [north(0), north(300), north(100), north(200)]
    sol, m = plan(points, [Stop(10, 0, 60)] * 3)
    assert sol.order == [1, 2, 0]
    assert sol.dropped == []
    assert sol.distance_m == pytest.approx(m.distance_m[0][2] + m.distance_m[2][3] + m.distance_m[3][1])
    assert sol.arrival_s == sorted(sol.arrival_s)


def test_capacity_drops_the_lowest_priority_point_first():
    points = [north(0), north(100), north(200), north(300)]
    stops = [Stop(400, 80, 60), Stop(400, 10, 60), Stop(400, 50, 60)]
    sol, _ = plan(points, stops, capacity_kg=900)
    assert sol.dropped == [1]
    assert sol.load_kg == 800


def test_if_the_solver_finds_nothing_the_greedy_fallback_still_plans_a_route(monkeypatch):
    # A solver timeout must not empty the route: highest priority first, within capacity.
    monkeypatch.setattr(optimizer.pywrapcp.RoutingModel, "SolveWithParameters", lambda self, params: None)
    points = [north(0), north(100), north(200), north(300)]
    stops = [Stop(400, 10, 60), Stop(400, 80, 60), Stop(400, 50, 60)]
    sol, _ = plan(points, stops, capacity_kg=900)
    assert sol.order == [1, 2] and sol.dropped == [0]
    assert sol.load_kg == 800 and sol.arrival_s == sorted(sol.arrival_s)


def test_greedy_respects_time_windows_and_the_shift():
    points = [north(0), north(100), north(5000)]
    m = distances.estimate(points)
    sol = greedy([Stop(10, 90, 60, latest_s=5), Stop(10, 50, 60)], m.distance_m, m.duration_s, capacity_kg=1000, horizon_s=600)
    assert sol.order == [] and sol.dropped == [0, 1]  # the first window has closed; the second is too far for the shift


def test_shift_end_drops_points_that_cannot_be_reached_in_time():
    points = [north(0), north(100), north(5000)]
    sol, _ = plan(points, [Stop(10, 50, 60), Stop(10, 50, 60)], horizon_s=600)
    assert sol.order == [0] and sol.dropped == [1]


def test_time_windows_are_respected():
    points = [north(0), north(100), north(-400)]
    # The far point must be reached within 150 s, so it goes first even though the other is nearer.
    sol, _ = plan(points, [Stop(10, 0, 60), Stop(10, 0, 60, latest_s=150)])
    assert sol.order == [1, 0]
    assert sol.arrival_s[0] <= 150
    # A point that may only be served from 20 minutes after the start is not served earlier.
    sol, _ = plan(points[:2], [Stop(10, 0, 60, earliest_s=1200)])
    assert sol.arrival_s == [1200]


def test_high_priority_is_visited_earlier_when_the_detour_is_small():
    # Two points the same distance away in opposite directions: the urgent one goes first.
    points = [north(0), north(150), north(-150)]
    sol, _ = plan(points, [Stop(10, 5, 60), Stop(10, 95, 60)])
    assert sol.order[0] == 1
    sol2, _ = plan(points, [Stop(10, 95, 60), Stop(10, 5, 60)])
    assert sol2.order[0] == 0


def test_evaluate_keeps_a_manual_order():
    points = [north(0), north(300), north(100)]
    m = distances.estimate(points)
    sol = evaluate([0, 1], [Stop(10, 0, 60), Stop(10, 0, 60)], m.distance_m, m.duration_s)
    assert sol.order == [0, 1]
    assert sol.distance_m == pytest.approx(m.distance_m[0][1] + m.distance_m[1][2])


def test_haversine():
    assert haversine_m(*north(0), *north(1000)) == pytest.approx(1000, rel=0.001)
