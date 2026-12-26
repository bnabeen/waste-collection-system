"""Vehicles, route planning, the driver's stops and dynamic re-optimization through the API
(tasks T3, T7, T9, T11, T15, T16; proposal §5.3.1 steps 3–6, §5.3.3 steps 3–5)."""

from datetime import UTC, datetime, timedelta

from sqlalchemy import text
from test_reports import API, now_iso, resident, staff

from app.db import SessionLocal

M = 1 / 111_195  # degrees of latitude per metre
BASE = (27.6740, 85.3340)  # inside Zone A1 (Ward A)


def at(north_m: float = 0, east_m: float = 0) -> dict:
    return {"latitude": BASE[0] + north_m * M, "longitude": BASE[1] + east_m * M / 0.886}


class World:
    """Ward A with an admin, a driver with a vehicle (depot at BASE) and helpers to make requests."""

    def __init__(self, ctx, client, capacity=2000, driver_email="driver@test.local", registration="BA 1 KHA 1001"):
        self.ctx, self.client = ctx, client
        self.admin = staff(ctx, client, "boss@test.local", "ADMIN", None)
        self.driver = staff(ctx, client, driver_email, "COLLECTOR", ctx.ward_a)
        self.vehicle = self.add_vehicle(driver_email, registration, capacity)
        self.residents = 0

    def add_vehicle(self, driver_email, registration, capacity, depot=None):
        driver_id = self.user_id(driver_email)
        res = self.client.post(f"{API}/vehicles", headers=self.admin, json={
            "registrationNumber": registration, "label": "Tipper", "capacityKg": capacity, "serviceAreaId": self.ctx.ward_a,
            "driverId": driver_id, "depot": depot or at(),
        })
        assert res.status_code == 201, res.text
        return res.json()["vehicle"]

    @staticmethod
    def user_id(email):
        with SessionLocal() as db:
            return str(db.scalar(text("SELECT id FROM users WHERE email = :e"), {"e": email}))

    def request(self, north_m=0, east_m=0, urgency=3, amount="MEDIUM", category="ADDITIONAL_COLLECTION", verify=True) -> dict:
        self.residents += 1
        who = resident(self.client, phone=f"98{self.residents:08d}", location=at(north_m, east_m))
        body = {"category": category, "description": "Please collect the waste here.", "wasteAmount": amount,
                "location": {**at(north_m, east_m), "accuracyM": 5}, "capturedAt": now_iso()}
        res = self.client.post(f"{API}/reports", headers=who, json=body)
        assert res.status_code == 201, res.text
        report = res.json()["report"]
        report["auth"] = who
        if verify:
            res = self.client.post(f"{API}/reports/{report['id']}/verify", headers=self.admin, json={"urgency": urgency, "expectedVersion": 1})
            assert res.status_code == 200, res.text
            report["verifyAnswer"] = res.json()
        return report

    def plan(self, vehicle=None, **extra) -> dict:
        res = self.client.post(f"{API}/routes/plan", headers=self.admin, json={
            "serviceAreaId": self.ctx.ward_a, "vehicleId": (vehicle or self.vehicle)["id"], "includeHouseholds": False, **extra,
        })
        assert res.status_code == 201, res.text
        return res.json()["route"]

    def publish(self, route) -> dict:
        res = self.client.post(f"{API}/routes/{route['id']}/publish", headers=self.admin, json={"expectedVersion": route["version"]})
        assert res.status_code == 200, res.text
        return res.json()["route"]

    def get(self, route_id, who=None) -> dict:
        res = self.client.get(f"{API}/routes/{route_id}", headers=who or self.admin)
        assert res.status_code == 200, res.text
        return res.json()["route"]

    def report(self, report_id) -> dict:
        return self.client.get(f"{API}/reports/{report_id}", headers=self.admin).json()["report"]

    def incident(self, route_id, who=None, **body):
        return self.client.post(f"{API}/routes/{route_id}/incidents", headers=who or self.driver, json=body)


def refs(stop) -> set[str]:
    return {i["report"]["reference"] for i in stop["items"] if i["kind"] == "REPORT"}


# ───────── Vehicles (T3) ─────────


def test_admin_registers_a_vehicle_with_driver_and_depot(client, ctx):
    w = World(ctx, client)
    v = w.vehicle
    assert v["registrationNumber"] == "BA 1 KHA 1001" and v["capacityKg"] == 2000 and v["status"] == "AVAILABLE"
    assert v["driver"]["displayName"] == "driver@test.local" and v["depot"] == at()
    # Same registration again is refused per field.
    res = client.post(f"{API}/vehicles", headers=w.admin, json={"registrationNumber": "ba 1 kha 1001", "label": "Copy", "capacityKg": 500,
                                                                 "serviceAreaId": ctx.ward_a})
    assert res.status_code == 422 and res.json()["error"]["details"][0]["field"] == "registrationNumber"
    # A collector of another ward cannot drive a Ward A vehicle.
    staff(ctx, client, "b-driver@test.local", "COLLECTOR", ctx.ward_b)
    res = client.post(f"{API}/vehicles", headers=w.admin, json={"registrationNumber": "BA 3", "label": "Third", "capacityKg": 500,
                                                                 "serviceAreaId": ctx.ward_a, "driverId": w.user_id("b-driver@test.local")})
    assert res.status_code == 422
    # Optimistic locking on edits.
    res = client.patch(f"{API}/vehicles/{v['id']}", headers=w.admin, json={"capacityKg": 1500, "expectedVersion": 1})
    assert res.status_code == 200 and res.json()["vehicle"]["capacityKg"] == 1500
    res = client.patch(f"{API}/vehicles/{v['id']}", headers=w.admin, json={"capacityKg": 1400, "expectedVersion": 1})
    assert res.status_code == 409


def test_choosing_a_driver_who_drives_another_truck_moves_them(client, ctx):
    w = World(ctx, client)
    res = client.post(f"{API}/vehicles", headers=w.admin, json={"registrationNumber": "BA 2", "label": "Second", "capacityKg": 500,
                                                                 "serviceAreaId": ctx.ward_a, "driverId": w.user_id("driver@test.local")})
    assert res.status_code == 201, res.text
    assert res.json()["vehicle"]["driver"]["displayName"] == "driver@test.local"
    old = client.get(f"{API}/vehicles/{w.vehicle['id']}", headers=w.admin).json()["vehicle"]
    assert old["driver"] is None and old["version"] == 2


def test_a_driver_out_on_a_route_cannot_be_moved_to_another_truck(client, ctx):
    w = World(ctx, client)
    w.request(100)
    route = w.publish(w.plan())
    res = client.post(f"{API}/vehicles", headers=w.admin, json={"registrationNumber": "BA 2", "label": "Second", "capacityKg": 500,
                                                                 "serviceAreaId": ctx.ward_a, "driverId": w.user_id("driver@test.local")})
    assert res.status_code == 422 and res.json()["error"]["details"][0]["field"] == "driverId"
    assert route["reference"] in res.json()["error"]["details"][0]["message"]


def test_supervisors_see_only_their_wards_vehicles(client, ctx):
    w = World(ctx, client)
    sup_b = staff(ctx, client, "sup-b@test.local", "SUPERVISOR", ctx.ward_b)
    assert client.get(f"{API}/vehicles", headers=sup_b).json()["items"] == []
    assert client.get(f"{API}/vehicles/{w.vehicle['id']}", headers=sup_b).status_code == 404
    assert client.get(f"{API}/vehicles", headers=w.driver).status_code == 403


# ───────── Planning: stages 3 and 4 ─────────


def test_plan_groups_nearby_requests_and_orders_them_from_the_vehicle(client, ctx):
    w = World(ctx, client)
    near = [w.request(100), w.request(130), w.request(160)]  # within 75 m of each other → one collection point
    far = w.request(-300)
    preview = client.get(f"{API}/routes/demand", headers=w.admin, params={"serviceAreaId": ctx.ward_a, "includeHouseholds": False}).json()
    assert len(preview["demands"]) == 4 and len(preview["clusters"]) == 2

    route = w.plan()
    assert route["status"] == "PROPOSED" and route["revision"] == 1 and route["distanceSource"] == "ESTIMATE"
    assert len(route["stops"]) == 2
    assert {len(s["items"]) for s in route["stops"]} == {1, 3}
    group = next(s for s in route["stops"] if len(s["items"]) == 3)
    assert refs(group) == {r["reference"] for r in near}
    assert group["demandKg"] == 75  # three medium requests × 25 kg
    assert route["revisions"][0]["reason"] == "INITIAL" and route["revisions"][0]["start"]["source"] == "DEPOT"
    assert len(route["path"]) == 3  # depot → two stops (straight lines without OSRM)
    times = [s["plannedArrival"] for s in route["stops"]]
    assert times == sorted(times)
    # A proposal reserves nothing: the reports are still only verified.
    assert w.report(far["id"])["status"] == "VERIFIED"


def test_publishing_assigns_the_requests_to_the_driver_and_reserves_them(client, ctx):
    w = World(ctx, client)
    r1 = w.request(100)
    route = w.publish(w.plan())
    assert route["status"] == "PUBLISHED"
    report = w.report(r1["id"])
    assert report["status"] == "ASSIGNED" and report["assignedTo"]["displayName"] == "driver@test.local"
    assert report["route"]["reference"] == route["reference"]
    assert report["history"][-1]["message"].startswith(f"Added to collection route {route['reference']}")
    # The same request cannot go on a second route, and the vehicle cannot have two live routes.
    staff(ctx, client, "driver2@test.local", "COLLECTOR", ctx.ward_a)
    v2 = w.add_vehicle("driver2@test.local", "BA 2 KHA 2002", 2000)
    res = client.post(f"{API}/routes/plan", headers=w.admin, json={"serviceAreaId": ctx.ward_a, "vehicleId": v2["id"], "includeHouseholds": False})
    assert res.status_code == 409 and res.json()["error"]["code"] == "NO_DEMAND"
    res = client.post(f"{API}/routes/plan", headers=w.admin, json={"serviceAreaId": ctx.ward_a, "vehicleId": w.vehicle["id"]})
    assert res.status_code == 409 and res.json()["error"]["code"] == "VEHICLE_ON_ROUTE"


def test_staff_choose_which_collector_drives_when_sending(client, ctx):
    w = World(ctx, client)
    r1 = w.request(100)
    staff(ctx, client, "spare@test.local", "COLLECTOR", ctx.ward_a)
    staff(ctx, client, "other-ward@test.local", "COLLECTOR", ctx.ward_b)
    spare = w.user_id("spare@test.local")
    drivers = client.get(f"{API}/vehicles/drivers?serviceAreaId={ctx.ward_a}", headers=w.admin).json()["items"]
    assert {d["displayName"] for d in drivers} == {"driver@test.local", "spare@test.local"}
    assert all(d["onRoute"] is None for d in drivers)
    plan = w.plan()
    url = f"{API}/routes/{plan['id']}/publish"
    # Only an active collector of this ward can be chosen.
    res = client.post(url, headers=w.admin, json={"expectedVersion": plan["version"], "driverId": w.user_id("other-ward@test.local")})
    assert res.status_code == 422 and res.json()["error"]["details"][0]["field"] == "driverId"
    res = client.post(url, headers=w.admin, json={"expectedVersion": plan["version"], "driverId": spare})
    assert res.status_code == 200, res.text
    route = res.json()["route"]
    assert route["status"] == "PUBLISHED" and route["driver"]["displayName"] == "spare@test.local"
    assert w.report(r1["id"])["assignedTo"]["displayName"] == "spare@test.local"
    # The chosen collector sees it in the app; the truck's usual driver does not, and stays its driver.
    spare_auth = client.post(f"{API}/auth/login", json={"identifier": "spare@test.local", "password": "test-password-123", "client": "mobile"})
    token = {"Authorization": f"Bearer {spare_auth.json()['session']['token']}"}
    assert client.get(f"{API}/routes/mine", headers=token).json()["route"]["id"] == route["id"]
    assert client.get(f"{API}/routes/mine", headers=w.driver).json()["route"] is None
    drivers = {d["displayName"]: d for d in client.get(f"{API}/vehicles/drivers?serviceAreaId={ctx.ward_a}", headers=w.admin).json()["items"]}
    assert drivers["spare@test.local"]["onRoute"]["reference"] == route["reference"]
    assert drivers["driver@test.local"]["vehicle"]["id"] == w.vehicle["id"]


def test_capacity_leaves_the_lowest_priority_points_for_the_next_route(client, ctx):
    w = World(ctx, client, capacity=100)
    w.request(100, amount="LARGE", urgency=5, category="ILLEGAL_DUMPING")  # 60 kg, urgent
    w.request(-300, amount="LARGE", urgency=1)  # 60 kg, can wait
    route = w.plan()
    assert len(route["stops"]) == 1 and route["stops"][0]["priority"] > 50, route["revisions"][-1]
    unassigned = route["revisions"][-1]["unassigned"]
    assert len(unassigned) == 1 and "capacity" in unassigned[0]["reason"]


def test_households_join_the_regular_round(client, ctx):
    w = World(ctx, client)
    resident(client, phone="9800000999", location=at(400))  # registering creates the household's collection location
    route = w.plan(includeHouseholds=True)
    kinds = [i["kind"] for s in route["stops"] for i in s["items"]]
    assert kinds == ["HOUSEHOLD"]


def test_staff_can_reorder_and_remove_stops_before_publishing(client, ctx):
    w = World(ctx, client)
    a, b, c = w.request(100), w.request(250), w.request(400)
    route = w.plan()
    ids = [s["id"] for s in route["stops"]]
    res = client.put(f"{API}/routes/{route['id']}/order", headers=w.admin, json={"stopIds": [ids[2], ids[0]], "expectedVersion": route["version"]})
    assert res.status_code == 200, res.text
    edited = res.json()["route"]
    assert edited["revision"] == 2 and edited["revisions"][-1]["reason"] == "MANUAL_EDIT"
    assert [refs(s) for s in edited["stops"]] == [refs(route["stops"][2]), refs(route["stops"][0])]
    assert edited["revisions"][-1]["unassigned"][0]["reason"] == "Removed from the route by staff."
    del a, b, c


# ───────── The driver's day (T11) ─────────


def test_driver_works_through_the_route_and_citizens_see_collected(client, ctx):
    w = World(ctx, client)
    r1, r2 = w.request(100), w.request(-300)
    route = w.publish(w.plan())
    mine = client.get(f"{API}/routes/mine", headers=w.driver).json()["route"]
    assert mine["id"] == route["id"]
    assert "reporterPhone" not in mine["stops"][0]["items"][0]["report"]  # drivers do not get citizens' phone numbers
    first, second = mine["stops"]

    res = client.post(f"{API}/routes/{route['id']}/stops/{first['id']}/arrive", headers=w.driver)
    assert res.json()["route"]["status"] == "IN_PROGRESS"
    res = client.post(f"{API}/routes/{route['id']}/stops/{first['id']}/complete", headers=w.driver, json={"collectedKg": 22})
    assert res.json()["route"]["progress"]["completed"] == 1
    done = r1 if refs(first) == {r1["reference"]} else r2
    citizen = client.get(f"{API}/reports/{done['id']}", headers=done["auth"]).json()["report"]
    assert citizen["status"] == "CLOSED" and citizen["history"][-1]["message"] == "Collected by the collection team."

    res = client.post(f"{API}/routes/{route['id']}/stops/{second['id']}/skip", headers=w.driver, json={"reason": "Gate locked"})
    finished = res.json()["route"]
    assert finished["status"] == "COMPLETED" and finished["progress"] == {"total": 2, "completed": 1, "skipped": 1, "pending": 0}
    skipped = r2 if done is r1 else r1
    assert w.report(skipped["id"])["status"] == "ASSIGNED"  # back on the waiting list for the next route
    assert w.report(skipped["id"])["route"] is None
    # The finished route stays visible to the driver for the rest of the day (History, "Route complete").
    again = client.get(f"{API}/routes/mine", headers=w.driver).json()["route"]
    assert again["id"] == route["id"] and again["status"] == "COMPLETED"


def test_staff_see_collected_and_skipped_stops_in_the_collection_log(client, ctx):
    w = World(ctx, client)
    w.request(100)
    w.request(-300)
    route = w.publish(w.plan())
    first, second = w.get(route["id"])["stops"]
    assert client.get(f"{API}/collection-log", headers=w.admin).json()["items"] == []
    client.post(f"{API}/routes/{route['id']}/stops/{first['id']}/complete", headers=w.driver, json={"collectedKg": 22})
    client.post(f"{API}/routes/{route['id']}/stops/{second['id']}/skip", headers=w.driver, json={"reason": "Gate locked"})

    log = client.get(f"{API}/collection-log", headers=w.admin).json()["items"]
    assert [e["status"] for e in log] == ["SKIPPED", "COMPLETED"]  # newest first
    done = log[1]
    assert done["collectedKg"] == 22 and done["route"]["reference"] == route["reference"]
    assert done["vehicle"]["registrationNumber"] == w.vehicle["registrationNumber"] and done["driver"]["displayName"]
    assert {r["reference"] for r in done["reports"]} == refs(first)
    assert log[0]["note"] == "Gate locked"
    assert client.get(f"{API}/collection-log?serviceAreaId={ctx.ward_b}", headers=w.admin).json()["items"] == []
    sup_b = staff(ctx, client, "sup-b@test.local", "SUPERVISOR", ctx.ward_b)
    assert client.get(f"{API}/collection-log", headers=sup_b).json()["items"] == []
    assert client.get(f"{API}/collection-log", headers=w.driver).status_code == 403


def test_other_people_cannot_see_or_drive_a_route(client, ctx):
    w = World(ctx, client)
    w.request(100)
    route = w.publish(w.plan())
    other = staff(ctx, client, "other-driver@test.local", "COLLECTOR", ctx.ward_a)
    assert client.get(f"{API}/routes/{route['id']}", headers=other).status_code == 404
    sup_b = staff(ctx, client, "sup-b@test.local", "SUPERVISOR", ctx.ward_b)
    assert client.get(f"{API}/routes/{route['id']}", headers=sup_b).status_code == 404
    assert client.post(f"{API}/routes/plan", headers=sup_b, json={"serviceAreaId": ctx.ward_a, "vehicleId": w.vehicle["id"]}).status_code == 403
    assert client.post(f"{API}/routes/{route['id']}/publish", headers=w.driver, json={"expectedVersion": route["version"]}).status_code == 403


# ───────── Stage 5: dynamic re-optimization (T15, T16) ─────────


def test_a_new_high_priority_request_joins_the_live_route(client, ctx):
    w = World(ctx, client)
    w.request(100)
    route = w.publish(w.plan())
    low = w.request(-200, urgency=1, amount="SMALL")
    assert low["verifyAnswer"]["routeUpdate"] is None  # low priority waits for the next route
    urgent = w.request(200, urgency=5, amount="LARGE", category="ILLEGAL_DUMPING")
    update = urgent["verifyAnswer"]["routeUpdate"]
    assert update["route"]["reference"] == route["reference"]
    after = w.get(route["id"])
    assert after["revision"] == 2 and after["revisions"][-1]["reason"] == "NEW_HIGH_PRIORITY_REQUEST"
    assert urgent["reference"] in set().union(*(refs(s) for s in after["stops"]))
    assert urgent["verifyAnswer"]["report"]["status"] == "ASSIGNED"
    assert after["incidents"][0]["kind"] == "NEW_HIGH_PRIORITY_REQUEST"


def test_assigning_a_request_to_a_driver_on_a_live_route_adds_it_to_their_route(client, ctx):
    w = World(ctx, client)
    w.request(100)
    route = w.publish(w.plan())
    low = w.request(-200, urgency=1, amount="SMALL")  # low priority: not added automatically
    res = client.post(f"{API}/reports/{low['id']}/assign", headers=w.admin, json={"collectorId": w.user_id("driver@test.local"), "expectedVersion": 2})
    assert res.status_code == 200, res.text
    update = res.json()["routeUpdate"]
    assert update["added"] and update["route"]["reference"] == route["reference"]
    assert res.json()["report"]["route"]["reference"] == route["reference"]
    after = w.get(route["id"])
    assert after["revisions"][-1]["reason"] == "MANUAL_EDIT"
    assert low["reference"] in set().union(*(refs(s) for s in after["stops"]))
    mine = client.get(f"{API}/routes/mine", headers=w.driver).json()["route"]
    assert low["reference"] in set().union(*(refs(s) for s in mine["stops"]))


def test_assigning_to_a_driver_with_no_live_route_says_it_is_not_on_their_phone(client, ctx):
    w = World(ctx, client)
    r = w.request(100, urgency=1, amount="SMALL")
    res = client.post(f"{API}/reports/{r['id']}/assign", headers=w.admin, json={"collectorId": w.user_id("driver@test.local"), "expectedVersion": 2})
    assert res.status_code == 200, res.text
    update = res.json()["routeUpdate"]
    assert update == {"added": False, "reason": "NO_LIVE_ROUTE", "message": update["message"]}
    assert "no route out now" in update["message"]
    assert res.json()["report"]["status"] == "ASSIGNED"


def test_a_road_blockage_takes_blocked_points_off_until_it_is_cleared(client, ctx):
    w = World(ctx, client)
    w.request(100)
    blocked = w.request(400)
    route = w.publish(w.plan())
    res = w.incident(route["id"], kind="ROAD_BLOCKAGE", location=at(400), radiusM=40, note="Road dug up")
    assert res.status_code == 201, res.text
    after = res.json()["route"]
    assert after["revisions"][-1]["reason"] == "ROAD_BLOCKAGE"
    assert all(blocked["reference"] not in refs(s) for s in after["stops"])
    assert after["revisions"][-1]["unassigned"][0]["reason"] == "Inside a reported road blockage."
    assert w.report(blocked["id"])["history"][-1]["message"].startswith("This could not fit")
    incident = res.json()["incident"]
    assert incident["status"] == "OPEN" and incident["radiusM"] == 40

    res = client.post(f"{API}/route-incidents/{incident['id']}/resolve", headers=w.admin)
    assert res.status_code == 200 and res.json()["incident"]["status"] == "RESOLVED"
    cleared = w.get(route["id"])
    assert cleared["revision"] == 3
    # The blocked request was released when it was dropped; staff can add it back by re-optimizing.
    res = client.post(f"{API}/routes/{route['id']}/reoptimize", headers=w.admin, json={"includeNewRequests": True, "expectedVersion": cleared["version"]})
    assert blocked["reference"] in set().union(*(refs(s) for s in res.json()["route"]["stops"]))


def test_a_breakdown_hands_the_remaining_stops_to_another_vehicle(client, ctx):
    w = World(ctx, client)
    staff(ctx, client, "driver2@test.local", "COLLECTOR", ctx.ward_a)
    second = w.add_vehicle("driver2@test.local", "BA 2 KHA 2002", 2000, depot=at(-50))
    r1, r2 = w.request(100), w.request(-300)
    route = w.publish(w.plan())
    first = route["stops"][0]
    client.post(f"{API}/routes/{route['id']}/stops/{first['id']}/complete", headers=w.driver, json={})
    res = w.incident(route["id"], kind="VEHICLE_BREAKDOWN", note="Engine failure")
    assert res.status_code == 201, res.text
    ended = res.json()["route"]
    assert ended["status"] == "CANCELLED"
    assert "takes over" in res.json()["incident"]["outcome"]
    vehicles = {v["id"]: v for v in client.get(f"{API}/vehicles", headers=w.admin).json()["items"]}
    assert vehicles[w.vehicle["id"]]["status"] == "MAINTENANCE"
    assert vehicles[second["id"]]["onRoute"]["status"] == "PUBLISHED"
    driver2 = client.post(f"{API}/auth/login", json={"identifier": "driver2@test.local", "password": "test-password-123", "client": "mobile"})
    takeover = client.get(f"{API}/routes/mine", headers={"Authorization": f"Bearer {driver2.json()['session']['token']}"}).json()["route"]
    assert takeover["revisions"][0]["reason"] == "VEHICLE_BREAKDOWN"
    left = r2 if refs(first) == {r1["reference"]} else r1
    assert refs(takeover["stops"][0]) == {left["reference"]}
    assert w.report(left["id"])["assignedTo"]["displayName"] == "driver2@test.local"


def test_a_full_vehicle_unloads_at_the_depot_first(client, ctx):
    w = World(ctx, client)
    w.request(100)
    w.request(-300)
    route = w.publish(w.plan())
    res = w.incident(route["id"], kind="CAPACITY_THRESHOLD", loadPercent=95)
    assert res.status_code == 201, res.text
    after = res.json()["route"]
    assert after["stops"][0]["kind"] == "UNLOAD" and after["stops"][0]["location"] == at()
    assert after["revisions"][-1]["reason"] == "CAPACITY_THRESHOLD"
    assert any("unloads at the depot" in n for n in after["revisions"][-1]["notes"])
    assert w.incident(route["id"], kind="CAPACITY_THRESHOLD").status_code == 422  # how full is it?


def test_a_reported_delay_re_plans_from_later(client, ctx):
    w = World(ctx, client)
    w.request(100)
    route = w.publish(w.plan())
    before = datetime.fromisoformat(route["stops"][0]["plannedArrival"])
    res = w.incident(route["id"], kind="DELAY", delayMinutes=30, note="Traffic jam")
    after = res.json()["route"]
    assert after["revisions"][-1]["reason"] == "DELAY"
    assert datetime.fromisoformat(after["stops"][0]["plannedArrival"]) - before > timedelta(minutes=25)


def test_gps_shows_the_vehicle_running_late_and_the_route_is_re_planned(client, ctx):
    w = World(ctx, client)
    w.request(100)
    route = w.publish(w.plan())
    client.post(f"{API}/routes/{route['id']}/start", headers=w.driver)
    with SessionLocal() as db:  # pretend the plan expected the vehicle 20 minutes ago
        db.execute(text("UPDATE route_stops SET planned_arrival = now() - interval '20 minutes' WHERE route_id = :r"), {"r": route["id"]})
        db.execute(text("UPDATE route_revisions SET created_at = now() - interval '1 hour' WHERE route_id = :r"), {"r": route["id"]})
        db.commit()
    point = {**at(-20), "accuracyM": 5, "recordedAt": datetime.now(UTC).isoformat()}
    assert client.post(f"{API}/tracking/positions", headers=w.driver, json={"points": [point]}).json()["accepted"] == 1
    after = w.get(route["id"])
    assert after["revisions"][-1]["reason"] == "DELAY"
    assert after["revisions"][-1]["start"]["source"] == "GPS"
    assert after["incidents"][0]["note"].startswith("Detected from GPS")
    assert after["vehiclePosition"] is not None


def test_completed_stops_never_change_when_re_planning(client, ctx):
    w = World(ctx, client)
    w.request(100)
    w.request(-300)
    route = w.publish(w.plan())
    first = route["stops"][0]
    client.post(f"{API}/routes/{route['id']}/stops/{first['id']}/complete", headers=w.driver, json={})
    after = w.incident(route["id"], kind="DELAY", delayMinutes=10).json()["route"]
    assert after["stops"][0]["id"] == first["id"] and after["stops"][0]["status"] == "COMPLETED"
    assert after["stops"][1]["revision"] == 2
    # The driver acting on a stop that was replaced is told to reload.
    old = route["stops"][1]
    res = client.post(f"{API}/routes/{route['id']}/stops/{old['id']}/complete", headers=w.driver, json={})
    assert res.status_code == 409 and res.json()["error"]["code"] == "ROUTE_UPDATED"


def test_cancelling_a_live_route_releases_its_requests(client, ctx):
    w = World(ctx, client)
    r1 = w.request(100)
    route = w.publish(w.plan())
    res = client.post(f"{API}/routes/{route['id']}/cancel", headers=w.admin, json={"expectedVersion": route["version"]})
    assert res.json()["route"]["status"] == "CANCELLED"
    assert w.report(r1["id"])["route"] is None
    assert len(w.plan()["stops"]) == 1  # plannable again


def _move_shift(route_id, hours_ago: float) -> None:
    """Pretend the route's shift ended `hours_ago` hours ago."""
    with SessionLocal() as db:
        db.execute(text("UPDATE routes SET shift_start = now() - make_interval(secs => :s) - interval '8 hours', "
                        "shift_end = now() - make_interval(secs => :s) WHERE id = :id"), {"s": hours_ago * 3600, "id": route_id})
        db.commit()


def test_a_route_left_open_after_its_shift_ends_on_its_own(client, ctx):
    w = World(ctx, client)
    r1 = w.request(100)
    route = w.publish(w.plan())
    _move_shift(route["id"], 2)
    assert client.get(f"{API}/routes/mine", headers=w.driver).json()["route"] is None  # the app no longer shows the old route
    assert w.get(route["id"])["status"] == "CANCELLED"  # nothing was collected
    assert w.report(r1["id"])["route"] is None
    assert w.report(r1["id"])["history"][-1]["message"].startswith("The collection route ended")
    fresh = w.publish(w.plan())  # driver and truck are free again; the request is planned anew
    assert r1["reference"] in set().union(*(refs(s) for s in fresh["stops"]))


def test_a_route_within_the_grace_hour_stays_live(client, ctx):
    w = World(ctx, client)
    w.request(100)
    route = w.publish(w.plan())
    _move_shift(route["id"], 0.5)
    assert client.get(f"{API}/routes/mine", headers=w.driver).json()["route"]["id"] == route["id"]


def test_assigning_to_a_driver_whose_route_shift_is_over_does_not_claim_it_was_added(client, ctx):
    w = World(ctx, client)
    w.request(100)
    route = w.publish(w.plan())
    _move_shift(route["id"], 2)
    r = w.request(200, urgency=1, amount="SMALL")
    res = client.post(f"{API}/reports/{r['id']}/assign", headers=w.admin, json={"collectorId": w.user_id("driver@test.local"), "expectedVersion": 2})
    assert res.status_code == 200, res.text
    assert res.json()["routeUpdate"]["reason"] == "NO_LIVE_ROUTE"


def test_a_live_route_left_with_no_stops_after_re_planning_ends(client, ctx):
    w = World(ctx, client)
    w.request(100)
    route = w.publish(w.plan())
    _move_shift(route["id"], 0.5)  # shift over but inside the grace hour: a re-plan can reach nothing
    res = client.post(f"{API}/routes/{route["id"]}/reoptimize", headers=w.admin, json={"expectedVersion": w.get(route["id"])["version"]})
    assert res.status_code in (200, 201), res.text
    after = w.get(route["id"])
    assert after["status"] == "COMPLETED" and not [s for s in after["stops"] if s["status"] == "PENDING"]
    assert client.get(f"{API}/routes/mine", headers=w.driver).json()["route"]["status"] == "COMPLETED"


def test_a_collectors_truck_moves_with_them_to_their_new_ward(client, ctx):
    w = World(ctx, client)
    driver_id = w.user_id("driver@test.local")
    version = client.get(f"{API}/users?role=COLLECTOR", headers=w.admin).json()["items"][0]["version"]
    res = client.patch(f"{API}/users/{driver_id}/access", headers=w.admin, json={"role": "COLLECTOR", "serviceAreaId": ctx.ward_b, "expectedVersion": version})
    assert res.status_code == 200, res.text
    assert w.vehicle["registrationNumber"] in res.json()["truckNote"]
    truck = client.get(f"{API}/vehicles/{w.vehicle['id']}", headers=w.admin).json()["vehicle"]
    assert truck["serviceArea"]["name"] == "Ward B" and truck["driver"]["displayName"] == "driver@test.local"


def test_a_collector_on_a_route_keeps_their_ward_until_it_ends(client, ctx):
    w = World(ctx, client)
    w.request(100)
    w.publish(w.plan())
    driver_id = w.user_id("driver@test.local")
    version = client.get(f"{API}/users?role=COLLECTOR", headers=w.admin).json()["items"][0]["version"]
    res = client.patch(f"{API}/users/{driver_id}/access", headers=w.admin, json={"role": "COLLECTOR", "serviceAreaId": ctx.ward_b, "expectedVersion": version})
    assert res.status_code == 409 and res.json()["error"]["code"] == "ON_ROUTE"


def test_a_driver_who_stops_being_a_collector_leaves_the_truck_without_a_driver(client, ctx):
    w = World(ctx, client)
    driver_id = w.user_id("driver@test.local")
    version = client.get(f"{API}/users?role=COLLECTOR", headers=w.admin).json()["items"][0]["version"]
    res = client.patch(f"{API}/users/{driver_id}/access", headers=w.admin, json={"role": "SUPERVISOR", "serviceAreaId": ctx.ward_a, "expectedVersion": version})
    assert res.status_code == 200, res.text
    assert client.get(f"{API}/vehicles/{w.vehicle['id']}", headers=w.admin).json()["vehicle"]["driver"] is None
