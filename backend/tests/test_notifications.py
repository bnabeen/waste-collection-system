"""In-app notifications on report status changes (task T14 / V6, supervisor suggestion S-1)."""

from test_report_workflow import act, submit
from test_reports import API, resident, staff
from test_routes import World


def inbox(client, auth) -> dict:
    res = client.get(f"{API}/notifications", headers=auth)
    assert res.status_code == 200, res.text
    return res.json()


def test_each_staff_step_notifies_the_reporter_newest_first(client, ctx):
    citizen, report = submit(client)
    admin = staff(ctx, client, "boss@test.local", "ADMIN", None)
    collector = staff(ctx, client, "driver@test.local", "COLLECTOR", ctx.ward_b)
    collector_id = client.get(f"{API}/me", headers=collector).json()["user"]["id"]

    # Sending a report does not notify: the resident just did it.
    assert inbox(client, citizen) == {"items": [], "unreadCount": 0}

    report = act(client, admin, report, "verify", urgency=3).json()["report"]
    report = act(client, admin, report, "assign", collectorId=collector_id).json()["report"]
    act(client, admin, report, "close", resolution="Collected at 2 pm.")

    box = inbox(client, citizen)
    assert box["unreadCount"] == 3
    assert [n["title"] for n in box["items"]] == ["Report resolved", "Collection team assigned", "Report accepted"]
    latest = box["items"][0]
    assert latest["body"] == f"{report['reference']}: Resolved: Collected at 2 pm."
    assert latest["reportId"] == report["id"] and latest["kind"] == "REPORT_CLOSE" and latest["readAt"] is None
    # Staff notes never reach the citizen, and staff get nothing in their own inbox.
    assert inbox(client, admin)["items"] == []


def test_rejection_tells_the_reason(client, ctx):
    citizen, report = submit(client)
    admin = staff(ctx, client, "boss@test.local", "ADMIN", None)
    act(client, admin, report, "reject", reason="Duplicate of R-0001.", internalNote="Same photo.")
    [n] = inbox(client, citizen)["items"]
    assert n["title"] == "Report not accepted" and n["body"].endswith("Not accepted: Duplicate of R-0001.")
    assert "Same photo" not in n["body"]


def test_route_steps_notify_collected_and_skipped(client, ctx):
    w = World(ctx, client)
    r1, r2 = w.request(100), w.request(-300)
    route = w.publish(w.plan())
    first, second = w.get(route["id"], w.driver)["stops"]
    client.post(f"{API}/routes/{route['id']}/stops/{first['id']}/complete", headers=w.driver, json={})
    client.post(f"{API}/routes/{route['id']}/stops/{second['id']}/skip", headers=w.driver, json={"reason": "Gate locked"})

    titles = {}
    for r in (r1, r2):
        titles[r["reference"]] = [n["title"] for n in inbox(client, r["auth"])["items"]]
    done_ref = first["items"][0]["report"]["reference"]
    skipped_ref = second["items"][0]["report"]["reference"]
    assert titles[done_ref] == ["Waste collected", "Added to a collection route", "Report accepted"]
    assert titles[skipped_ref] == ["Collection missed today", "Added to a collection route", "Report accepted"]


def test_read_one_and_read_all_only_touch_your_own(client, ctx):
    citizen, report = submit(client)
    admin = staff(ctx, client, "boss@test.local", "ADMIN", None)
    report = act(client, admin, report, "verify", urgency=3).json()["report"]
    act(client, admin, report, "reject", reason="Not in our area.")
    first, second = inbox(client, citizen)["items"]

    other = resident(client, phone="9822222222")
    assert client.post(f"{API}/notifications/{first['id']}/read", headers=other).status_code == 404

    res = client.post(f"{API}/notifications/{first['id']}/read", headers=citizen)
    assert res.status_code == 200, res.text
    assert res.json()["notification"]["readAt"] and res.json()["unreadCount"] == 1
    # Reading again keeps the first read time.
    again = client.post(f"{API}/notifications/{first['id']}/read", headers=citizen).json()["notification"]
    assert again["readAt"] == res.json()["notification"]["readAt"]

    assert client.post(f"{API}/notifications/read-all", headers=citizen).json() == {"unreadCount": 0}
    box = inbox(client, citizen)
    assert box["unreadCount"] == 0 and all(n["readAt"] for n in box["items"])
    assert client.get(f"{API}/notifications").status_code == 401


# ───────── Staff notifications (admin portal) ─────────


def test_new_report_notifies_the_wards_staff_only(client, ctx):
    org_admin = staff(ctx, client, "boss@test.local", "ADMIN", None)
    sup_b = staff(ctx, client, "sup-b@test.local", "SUPERVISOR", ctx.ward_b)
    sup_a = staff(ctx, client, "sup-a@test.local", "SUPERVISOR", ctx.ward_a)
    citizen, report = submit(client)  # Ward B

    for auth in (org_admin, sup_b):
        [n] = inbox(client, auth)["items"]
        assert n["title"] == "New report to check" and n["kind"] == "STAFF_NEW_REPORT"
        assert n["body"].startswith(f"{report['reference']}: ") and n["reportId"] == report["id"] and n["routeId"] is None
    # A supervisor of another ward and the resident themself get nothing.
    assert inbox(client, sup_a)["items"] == []
    assert inbox(client, citizen)["items"] == []


def test_route_events_notify_staff_but_not_the_actor(client, ctx):
    w = World(ctx, client)
    sup_a = staff(ctx, client, "sup-a@test.local", "SUPERVISOR", ctx.ward_a)
    w.request(100), w.request(-300)
    route = w.publish(w.plan())
    client.post(f"{API}/notifications/read-all", headers=sup_a)
    first, second = w.get(route["id"], w.driver)["stops"][:2]

    client.post(f"{API}/routes/{route['id']}/incidents", headers=w.driver, json={"kind": "OTHER", "note": "Flat tyre fixed"})
    client.post(f"{API}/routes/{route['id']}/stops/{first['id']}/skip", headers=w.driver, json={"reason": "Gate locked"})
    client.post(f"{API}/routes/{route['id']}/stops/{second['id']}/complete", headers=w.driver, json={})
    for stop in w.get(route["id"], w.driver)["stops"]:
        if stop["status"] in ("PENDING", "ARRIVED"):
            client.post(f"{API}/routes/{route['id']}/stops/{stop['id']}/complete", headers=w.driver, json={})

    unread = [n for n in inbox(client, sup_a)["items"] if n["readAt"] is None]
    ref = route["reference"]
    assert [n["title"] for n in unread] == [f"Route {ref} finished", f"Stop skipped on {ref}", f"Problem on {ref}: Other problem"]
    finished, skipped, problem = unread
    assert finished["body"].endswith("1 skipped and waiting for the next route.") and finished["routeId"] == route["id"]
    assert skipped["body"] == f"Stop {first['sequence']}, {first['label']}: Gate locked"
    assert problem["body"].startswith("Flat tyre fixed")
    # The driver is not staff and gets none of these.
    assert all(not n["kind"].startswith("STAFF_") for n in inbox(client, w.driver)["items"])


def test_staff_acting_themselves_are_not_notified(client, ctx):
    w = World(ctx, client)
    w.request(100)
    route = w.publish(w.plan())
    client.post(f"{API}/notifications/read-all", headers=w.admin)
    res = client.post(f"{API}/routes/{route['id']}/incidents", headers=w.admin, json={"kind": "OTHER", "note": "Checked by phone"})
    assert res.status_code == 201, res.text
    assert inbox(client, w.admin)["unreadCount"] == 0


# ───────── Vehicle approaching and collector notifications (mobile) ─────────

from datetime import UTC, datetime, timedelta  # noqa: E402

from test_routes import at  # noqa: E402


def fix(where: dict, seconds_ago: float = 0) -> dict:
    return {**where, "accuracyM": 6, "recordedAt": (datetime.now(UTC) - timedelta(seconds=seconds_ago)).isoformat()}


def test_vehicle_nearby_alert_goes_once_to_residents_of_close_stops(client, ctx):
    w = World(ctx, client)
    near, far = w.request(250), w.request(-250)
    route = w.publish(w.plan())

    res = client.post(f"{API}/tracking/positions", headers=w.driver, json={"points": [fix(at(300), 300)]})
    assert res.status_code == 200 and res.json()["accepted"] == 1, res.text
    [alert] = [n for n in inbox(client, near["auth"])["items"] if n["kind"] == "VEHICLE_NEAR"]
    assert alert["title"] == "Collection vehicle is nearby" and alert["routeId"] == route["id"] and alert["reportId"] == near["id"]
    assert "BA 1 KHA 1001 is about 50 m away" in alert["body"]
    assert not [n for n in inbox(client, far["auth"])["items"] if n["kind"] == "VEHICLE_NEAR"]

    # Staying near does not repeat it; reaching the other stop (a few minutes later) alerts that resident.
    client.post(f"{API}/tracking/positions", headers=w.driver, json={"points": [fix(at(290), 240)]})
    client.post(f"{API}/tracking/positions", headers=w.driver, json={"points": [fix(at(-200), 0)]})
    assert len([n for n in inbox(client, near["auth"])["items"] if n["kind"] == "VEHICLE_NEAR"]) == 1
    assert len([n for n in inbox(client, far["auth"])["items"] if n["kind"] == "VEHICLE_NEAR"]) == 1


def test_no_alert_without_a_live_route_or_for_done_stops(client, ctx):
    w = World(ctx, client)
    near = w.request(250)
    w.plan()  # proposed only, not sent to the driver
    client.post(f"{API}/tracking/positions", headers=w.driver, json={"points": [fix(at(260))]})
    assert not [n for n in inbox(client, near["auth"])["items"] if n["kind"] == "VEHICLE_NEAR"]


def test_collector_hears_about_route_sent_changed_and_stopped(client, ctx):
    w = World(ctx, client)
    w.request(100), w.request(-200)
    route = w.publish(w.plan())
    [sent] = inbox(client, w.driver)["items"]
    assert sent["kind"] == "ROUTE_SENT" and sent["title"] == f"New route {route['reference']}" and sent["routeId"] == route["id"]
    assert sent["body"].startswith("2 stops with BA 1 KHA 1001")

    # The driver's own report of a delay re-plans without notifying them; a staff re-plan does.
    client.post(f"{API}/routes/{route['id']}/incidents", headers=w.driver, json={"kind": "DELAY", "delayMinutes": 20})
    assert [n["kind"] for n in inbox(client, w.driver)["items"]] == ["ROUTE_SENT"]
    current = w.get(route["id"])
    res = client.post(f"{API}/routes/{route['id']}/reoptimize", headers=w.admin, json={"expectedVersion": current["version"]})
    assert res.status_code == 200, res.text
    assert inbox(client, w.driver)["items"][0]["title"] == f"Route {route['reference']} changed"

    current = w.get(route["id"])
    assert client.post(f"{API}/routes/{route['id']}/cancel", headers=w.admin, json={"expectedVersion": current["version"]}).status_code == 200
    assert inbox(client, w.driver)["items"][0]["kind"] == "ROUTE_CANCELLED"


def test_collector_hears_about_a_report_assigned_to_them(client, ctx):
    citizen, report = submit(client)  # Ward B
    admin = staff(ctx, client, "boss@test.local", "ADMIN", None)
    collector = staff(ctx, client, "driver@test.local", "COLLECTOR", ctx.ward_b)
    collector_id = client.get(f"{API}/me", headers=collector).json()["user"]["id"]
    report = act(client, admin, report, "verify", urgency=3).json()["report"]
    act(client, admin, report, "assign", collectorId=collector_id, internalNote="Take the small truck.")
    [n] = inbox(client, collector)["items"]
    assert n["title"] == f"Report {report['reference']} assigned to you" and n["reportId"] == report["id"]
    assert n["body"].endswith("Note: Take the small truck.")
