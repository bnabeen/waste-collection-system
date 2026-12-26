"""Driver GPS sharing with accuracy filtering (S-2; task T12 / V5) and the resident's vehicle view."""

from datetime import UTC, datetime, timedelta
from types import SimpleNamespace

import httpx
import pytest
from test_reports import API, IN_A, resident, staff

from app.modules.routing import distances
from app.modules.tracking import service as tracking
from app.modules.tracking.gps_filter import Reading, check, distance_m, run

NOW = datetime(2026, 12, 14, 8, 0, tzinfo=UTC)
LAT, LNG = 27.6750, 85.3340  # Zone A1


def at(seconds: float, north_m: float = 0, accuracy: float = 8) -> Reading:
    return Reading(LAT + north_m / 111_195, LNG, accuracy, NOW + timedelta(seconds=seconds))


# ───────── The filter (pure function) ─────────


def test_distance_is_haversine_metres():
    assert distance_m(at(0), at(0, north_m=100)) == pytest.approx(100, abs=0.5)


def test_each_filter_rule():
    last = at(0)
    assert check(at(5, 20), last, NOW + timedelta(seconds=5)) is None  # 4 m/s, a slow truck
    assert check(at(5, 20, accuracy=45), last, NOW) == "POOR_ACCURACY"
    assert check(at(600), last, NOW) == "FUTURE_TIME"
    assert check(at(-7200), None, NOW) == "STALE"
    assert check(at(0, 5), last, NOW) == "OUT_OF_ORDER"
    # 400 m in 5 s is 80 m/s (288 km/h): a GPS jump, not driving.
    assert check(at(5, 400), last, NOW + timedelta(seconds=5)) == "IMPOSSIBLE_JUMP"


def test_wobble_inside_the_accuracy_radius_is_not_a_jump():
    # 30 m apart in 1 s looks like 108 km/h, but both fixes are ±15 m, so it is within the error.
    assert check(at(1, 30, accuracy=15), at(0, accuracy=15), NOW + timedelta(seconds=1)) is None


def test_a_jump_does_not_become_the_new_reference():
    # A walk north with one bad jump in the middle: after the jump is dropped, the walk continues normally.
    walk = [at(0), at(5, 7), at(10, 600), at(15, 21), at(20, 28)]
    assert run(walk, None, NOW + timedelta(seconds=20)) == [None, None, "IMPOSSIBLE_JUMP", None, None]


# ───────── Through the API ─────────


def point(seconds_ago: float, north_m: float = 0, accuracy: float = 8) -> dict:
    return {
        "latitude": LAT + north_m / 111_195, "longitude": LNG, "accuracyM": accuracy,
        "recordedAt": (datetime.now(UTC) - timedelta(seconds=seconds_ago)).isoformat(),
    }


def test_collector_sends_raw_points_and_staff_see_raw_and_filtered(client, ctx):
    driver = staff(ctx, client, "driver@test.local", "COLLECTOR", ctx.ward_a)
    admin = staff(ctx, client, "boss@test.local", "ADMIN", None)
    batch = [point(20, 0), point(15, 10), point(10, 900), point(5, 45, accuracy=60), point(1, 30)]
    res = client.post(f"{API}/tracking/positions", headers=driver, json={"points": batch})
    assert res.status_code == 200, res.text
    assert res.json() == {"accepted": 3, "rejected": {"IMPOSSIBLE_JUMP": 1, "POOR_ACCURACY": 1}}

    live = client.get(f"{API}/tracking/live", headers=admin).json()["items"]
    assert len(live) == 1 and live[0]["collector"]["displayName"] == "driver@test.local"
    assert live[0]["position"]["latitude"] == batch[-1]["latitude"]  # newest accepted, not the jump

    driver_id = live[0]["collector"]["id"]
    track = client.get(f"{API}/tracking/collectors/{driver_id}/positions", headers=admin).json()["points"]
    assert [p["rejectReason"] for p in track] == [None, None, "IMPOSSIBLE_JUMP", "POOR_ACCURACY", None]

    # A later batch is checked against the last accepted point from the earlier one.
    again = client.post(f"{API}/tracking/positions", headers=driver, json={"points": [point(30, 0)]})
    assert again.json() == {"accepted": 0, "rejected": {"OUT_OF_ORDER": 1}}


def test_only_collectors_send_and_only_staff_watch(client, ctx):
    citizen = resident(client)
    assert client.post(f"{API}/tracking/positions", headers=citizen, json={"points": [point(1)]}).status_code == 403
    assert client.get(f"{API}/tracking/live", headers=citizen).status_code == 403
    res = client.post(f"{API}/tracking/positions", headers=staff(ctx, client, "d@test.local", "COLLECTOR", ctx.ward_a), json={"points": []})
    assert res.status_code == 422

    # A supervisor of Ward B does not see a Ward A collector.
    driver = staff(ctx, client, "driver@test.local", "COLLECTOR", ctx.ward_a)
    client.post(f"{API}/tracking/positions", headers=driver, json={"points": [point(1)]})
    sup_b = staff(ctx, client, "sup-b@test.local", "SUPERVISOR", ctx.ward_b)
    assert client.get(f"{API}/tracking/live", headers=sup_b).json()["items"] == []


def test_resident_sees_vehicles_of_their_ward_with_distance_and_eta(client, ctx):
    citizen = resident(client, location=IN_A)  # home in Zone A1
    assert client.get(f"{API}/tracking/my-vehicles", headers=citizen).json()["vehicles"] == []

    in_ward = staff(ctx, client, "driver-a@test.local", "COLLECTOR", ctx.ward_a)
    other_ward = staff(ctx, client, "driver-b@test.local", "COLLECTOR", ctx.ward_b)
    # Home is IN_A; the Ward A truck is about 500 m north of it.
    near = {"latitude": IN_A["latitude"] + 500 / 111_195, "longitude": IN_A["longitude"], "accuracyM": 6, "recordedAt": datetime.now(UTC).isoformat()}
    client.post(f"{API}/tracking/positions", headers=in_ward, json={"points": [near]})
    client.post(f"{API}/tracking/positions", headers=other_ward, json={"points": [{**near, "longitude": 85.342}]})

    body = client.get(f"{API}/tracking/my-vehicles", headers=citizen).json()
    assert body["home"] == IN_A
    [truck] = body["vehicles"]
    assert truck["label"] == "driver-a@test.local"
    assert abs(truck["distanceM"] - 500) <= 2
    assert truck["etaMinutes"] == 3  # 500 m × 1.4 at 15 km/h ≈ 2.8 min
    assert truck["near"] is False
    assert "accepted" not in truck["position"]  # residents get no track and no filter details


# ───────── Snapping the trail to roads (T19, supervisor suggestion S-2) ─────────


def test_road_path_says_why_when_there_is_no_road_service(client, ctx):
    driver = staff(ctx, client, "driver@test.local", "COLLECTOR", ctx.ward_a)
    admin = staff(ctx, client, "boss@test.local", "ADMIN", None)
    client.post(f"{API}/tracking/positions", headers=driver, json={"points": [point(20, 0), point(10, 60)]})
    driver_id = client.get(f"{API}/tracking/live", headers=admin).json()["items"][0]["collector"]["id"]
    path = f"{API}/tracking/collectors/{driver_id}/road-path"
    body = client.get(path, headers=admin).json()
    assert body["lines"] == [] and "not set up" in body["note"]
    assert client.get(path, headers=driver).status_code == 403
    sup_b = staff(ctx, client, "sup-b@test.local", "SUPERVISOR", ctx.ward_b)
    assert client.get(path, headers=sup_b).status_code == 404


def test_road_path_sends_only_kept_readings_that_moved(client, ctx, monkeypatch):
    driver = staff(ctx, client, "driver@test.local", "COLLECTOR", ctx.ward_a)
    admin = staff(ctx, client, "boss@test.local", "ADMIN", None)
    client.post(f"{API}/tracking/positions", headers=driver, json={"points": [point(40, 0), point(30, 5), point(20, 900), point(10, 60)]})
    driver_id = client.get(f"{API}/tracking/live", headers=admin).json()["items"][0]["collector"]["id"]
    asked = []

    def match(url, points):
        asked.append(points)
        return [[(27.0, 85.0), (27.1, 85.1)]]

    monkeypatch.setattr(tracking.distances, "osrm_match", match)
    monkeypatch.setattr(tracking, "get_settings", lambda: SimpleNamespace(osrm_url="http://osrm.test"))
    body = client.get(f"{API}/tracking/collectors/{driver_id}/road-path", headers=admin).json()
    assert body == {"lines": [[[27.0, 85.0], [27.1, 85.1]]], "note": None}
    assert len(asked[0]) == 2  # not the 5 m wobble, not the 900 m jump

    def down(url, points):
        raise httpx.ConnectError("refused")

    monkeypatch.setattr(tracking.distances, "osrm_match", down)
    body = client.get(f"{API}/tracking/collectors/{driver_id}/road-path", headers=admin).json()
    assert body["lines"] == [] and "did not answer" in body["note"]


def test_long_trails_are_matched_in_pieces_that_share_a_reading(monkeypatch):
    calls = []

    def get(url, params, timeout):
        n = len(params["timestamps"].split(";"))
        calls.append((n, params["timestamps"].split(";")[0], params["timestamps"].split(";")[-1]))
        return httpx.Response(200, json={"code": "Ok", "matchings": [{"geometry": {"coordinates": [[85.0, 27.0], [85.1, 27.1]]}}]},
                              request=httpx.Request("GET", url))

    monkeypatch.setattr(distances.httpx, "get", get)
    lines = distances.osrm_match("http://osrm.test/", [(27 + i / 1000, 85.0, 5.0, i) for i in range(150)])
    assert calls == [(100, "0", "99"), (51, "99", "149")] and lines[0] == [(27.0, 85.0), (27.1, 85.1)]
    monkeypatch.setattr(distances.httpx, "get", lambda url, params, timeout: httpx.Response(400, json={"code": "NoMatch"}, request=httpx.Request("GET", url)))
    assert distances.osrm_match("http://osrm.test", [(27, 85, 5, 0), (27.1, 85, 5, 9)]) == []
