"""Reports and statistics (task T20; proposal §5.1.3, municipal functions)."""

from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import text
from test_reports import API, resident, staff
from test_routes import BASE, World, refs

from app.db import SessionLocal
from app.modules.analytics.service import MIN_MOVE_M, stop_outcome, track_length_m
from app.modules.schedules.service import today


def summary(client, auth, **params) -> dict:
    res = client.get(f"{API}/analytics/summary", headers=auth, params=params)
    assert res.status_code == 200, res.text
    return res.json()


def test_an_empty_period_shows_zeros_and_no_made_up_rates(client, ctx):
    admin = staff(ctx, client, "boss@test.local", "ADMIN", None)
    s = summary(client, admin)
    assert s["period"]["to"] == today().isoformat() and len(s["daily"]) == 30
    assert s["collection"] == {"collected": 0, "skipped": 0, "notReached": 0, "pending": 0, "cancelled": 0,
                               "completionRate": None, "collectedKg": 0, "onTimeRate": None}
    assert s["routes"]["total"] == 0 and s["vehicles"] == [] and s["areas"] == []
    assert s["reports"]["medianHoursToClose"] is None


def test_a_worked_route_shows_in_every_part_of_the_statistics(client, ctx):
    w = World(ctx, client)
    w.request(100)
    w.request(-300, category="MISSED_COLLECTION")
    waiting = w.request(0, 300, verify=False)
    proposal = w.plan()
    assert summary(client, w.admin)["routes"]["total"] == 0  # not sent to a driver yet
    route = w.publish(proposal)
    s = summary(client, w.admin)
    assert s["collection"]["pending"] == 2 and s["collection"]["completionRate"] is None and s["routes"]["live"] == 1

    first, second = w.get(route["id"])["stops"]
    client.post(f"{API}/routes/{route['id']}/stops/{first['id']}/arrive", headers=w.driver)
    client.post(f"{API}/routes/{route['id']}/stops/{first['id']}/complete", headers=w.driver, json={"collectedKg": 40})
    client.post(f"{API}/routes/{route['id']}/stops/{second['id']}/skip", headers=w.driver, json={"reason": "Gate locked"})

    s = summary(client, w.admin)
    assert s["collection"] | {"onTimeRate": 0} == {"collected": 1, "skipped": 1, "notReached": 0, "pending": 0, "cancelled": 0,
                                                   "completionRate": 0.5, "collectedKg": 40, "onTimeRate": 0}
    assert s["collection"]["onTimeRate"] == 1
    assert s["routes"]["completed"] == 1 and s["routes"]["live"] == 0 and s["routes"]["plannedDistanceM"] > 0
    assert s["reports"]["sent"] == 3 and s["reports"]["requests"] == 2 and s["reports"]["complaints"] == 1
    assert s["reports"]["closed"] == 1 and s["reports"]["openNow"] == 2  # the skipped one and the one not verified
    assert waiting["status"] == "SUBMITTED" and s["reports"]["medianHoursToClose"] == 0
    by_category = {c["category"]: c for c in s["reports"]["byCategory"]}
    assert by_category["ADDITIONAL_COLLECTION"]["sent"] == 2
    assert sum(c["closed"] for c in by_category.values()) == 1

    [vehicle], [area] = s["vehicles"], s["areas"]
    assert vehicle["registrationNumber"] == w.vehicle["registrationNumber"]
    assert (vehicle["stopsCollected"], vehicle["stopsMissed"], vehicle["collectedKg"], vehicle["averageLoad"]) == (1, 1, 40, 0.02)
    assert (area["name"], area["reportsSent"], area["reportsClosed"], area["openNow"], area["routes"]) == ("Ward A", 3, 1, 2, 1)
    # The daily rows add up to the totals.
    for key, total in (("collected", 1), ("skipped", 1), ("notReached", 0), ("collectedKg", 40), ("reportsSent", 3), ("reportsClosed", 1)):
        assert sum(d[key] for d in s["daily"]) == total
    # Another period has none of it, but reports open now are still open.
    old = (today() - timedelta(days=60)).isoformat()
    past = summary(client, w.admin, **{"from": old, "to": old})
    assert len(past["daily"]) == 1 and past["routes"]["total"] == 0 and past["reports"]["sent"] == 0 and past["reports"]["openNow"] == 2


def test_gps_distance_counts_the_kept_readings_while_the_route_ran(client, ctx):
    w = World(ctx, client)
    w.request(100)
    route = w.publish(w.plan())
    client.post(f"{API}/routes/{route['id']}/start", headers=w.driver)
    start = datetime.now(UTC) - timedelta(minutes=10)
    with SessionLocal() as db:
        db.execute(text("UPDATE routes SET started_at = :t"), {"t": start})
        for i, (north, kept) in enumerate([(0, True), (100, True), (9000, False), (200, True)]):
            db.execute(text("""INSERT INTO vehicle_positions (organization_id, collector_id, location, accuracy_m, recorded_at, received_at, accepted)
                               SELECT organization_id, driver_id, ST_SetSRID(ST_MakePoint(:lng, :lat), 4326), 5, :t, now(), :kept FROM routes"""),
                       {"lng": BASE[1], "lat": BASE[0] + north / 111_195, "t": start + timedelta(minutes=i + 1), "kept": kept})
        db.commit()
    s = summary(client, w.admin)
    assert s["routes"]["gpsDistanceM"] == pytest.approx(200, abs=2) == s["vehicles"][0]["gpsDistanceM"]
    assert s["vehicles"][0]["workMinutes"] == 10


def test_a_breakdown_does_not_count_against_the_completion_rate(client, ctx):
    w = World(ctx, client)
    w.request(100)
    route = w.publish(w.plan())
    client.post(f"{API}/routes/{route['id']}/start", headers=w.driver)
    assert w.incident(route["id"], kind="VEHICLE_BREAKDOWN").status_code in (200, 201)
    s = summary(client, w.admin)
    assert s["collection"]["skipped"] == 0 and s["collection"]["cancelled"] == 1 and s["collection"]["completionRate"] is None


def test_supervisors_see_only_their_ward_and_others_nothing(client, ctx):
    w = World(ctx, client)
    w.request(100)
    route = w.publish(w.plan())
    assert refs(route["stops"][0])
    sup_b = staff(ctx, client, "sup-b@test.local", "SUPERVISOR", ctx.ward_b)
    s = summary(client, sup_b)
    assert s["routes"]["total"] == 0 and s["reports"]["sent"] == 0 and s["reports"]["openNow"] == 0
    assert summary(client, sup_b, serviceAreaId=ctx.ward_a)["routes"]["total"] == 0  # asking for another ward gives nothing
    assert summary(client, w.admin, serviceAreaId=ctx.ward_a)["routes"]["total"] == 1
    assert summary(client, w.admin, serviceAreaId=ctx.ward_b)["routes"]["total"] == 0
    for who in (w.driver, resident(client, phone="9822222222")):
        assert client.get(f"{API}/analytics/summary", headers=who).status_code == 403


def test_the_period_is_checked(client, ctx):
    admin = staff(ctx, client, "boss@test.local", "ADMIN", None)
    for params, field in (({"from": "2026-12-10", "to": "2026-12-01"}, "to"), ({"from": "2025-01-01", "to": "2026-12-01"}, "from"), ({"from": "soon"}, "from")):
        res = client.get(f"{API}/analytics/summary", headers=admin, params=params)
        assert res.status_code == 422 and res.json()["error"]["details"][0]["field"] == field


def test_stop_outcomes_and_track_length():
    assert stop_outcome("COMPLETED", "CANCELLED", False) == "collected"
    assert stop_outcome("SKIPPED", "COMPLETED", False) == "skipped"
    assert stop_outcome("SKIPPED", "COMPLETED", True) == "cancelled"
    assert stop_outcome("PENDING", "COMPLETED", False) == "notReached"
    assert stop_outcome("PENDING", "CANCELLED", False) == "cancelled"
    assert stop_outcome("ARRIVED", "IN_PROGRESS", False) == "pending"
    metre = 1 / 111_195
    jitter = [(27.0 + (i % 2) * (MIN_MOVE_M - 5) * metre, 85.0, 5.0) for i in range(50)]
    assert track_length_m(jitter) == 0 == track_length_m([])
    assert track_length_m([(27.0, 85.0, 5), (27.0 + 100 * metre, 85.0, 5)]) == pytest.approx(100, abs=0.5)
