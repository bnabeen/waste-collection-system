"""Pickup schedules per zone (task T17)."""

from datetime import date, timedelta

from app.modules.schedules.service import today
from test_notifications import inbox
from test_reports import API, resident, staff


def admin(ctx, client):
    return staff(ctx, client, "planner@test.local", "ADMIN", None)


def next_weekday(iso_day: int, after: date | None = None) -> date:
    d = (after or today()) + timedelta(days=1)
    while d.isoweekday() != iso_day:
        d += timedelta(days=1)
    return d


def weekly(client, auth, zone, days=(1, 4), start="07:00", end="09:00", waste="MIXED", **extra):
    body = {"zoneId": zone, "kind": "WEEKLY", "weekdays": list(days), "startsOn": today().isoformat(),
            "windowStart": start, "windowEnd": end, "wasteType": waste, **extra}
    return client.post(f"{API}/schedules", json=body, headers=auth)


def test_weekly_schedule_shows_for_residents_of_the_zone_only(client, ctx):
    boss = admin(ctx, client)
    citizen = resident(client)  # home in zone A1
    res = weekly(client, boss, ctx.zone_a, note="Bring waste to the lane corner.")
    assert res.status_code == 201, res.text
    s = res.json()["schedule"]
    assert s["summary"] == "Every Mon and Thu, 7–9 AM"
    assert s["zone"]["code"] == "A1" and s["nextPickup"]

    mine = client.get(f"{API}/me/schedule", headers=citizen).json()
    assert mine["zone"]["code"] == "A1"
    assert [x["summary"] for x in mine["schedules"]] == ["Every Mon and Thu, 7–9 AM"]
    dates = [date.fromisoformat(o["date"]) for o in mine["upcoming"]]
    assert dates and all(d.isoweekday() in (1, 4) for d in dates) and len(dates) == 4  # 14 days = two weeks
    assert mine["upcoming"][0]["windowLabel"] == "7–9 AM" and mine["upcoming"][0]["note"] == "Bring waste to the lane corner."
    # The resident was told about the new pickup days.
    assert inbox(client, citizen)["items"][0]["title"] == "Pickup days for your area"

    # A schedule in zone B1 does not show for them.
    weekly(client, boss, ctx.zone_b, days=(2,))
    assert len(client.get(f"{API}/me/schedule", headers=citizen).json()["schedules"]) == 1


def test_clashing_schedules_and_bad_input_are_refused(client, ctx):
    boss = admin(ctx, client)
    assert weekly(client, boss, ctx.zone_a).status_code == 201
    clash = weekly(client, boss, ctx.zone_a, days=(4, 6), start="08:30", end="10:00", waste="RECYCLABLE")
    assert clash.status_code == 409 and clash.json()["error"]["code"] == "SCHEDULE_CLASH"
    # Same day, later window: fine.
    assert weekly(client, boss, ctx.zone_a, days=(4,), start="09:00", end="10:00", waste="RECYCLABLE").status_code == 201
    bad = weekly(client, boss, ctx.zone_a, days=(2,), start="10:00", end="09:00")
    assert bad.status_code == 422 and bad.json()["error"]["details"][0]["field"] == "windowEnd"
    none = weekly(client, boss, ctx.zone_a, days=())
    assert none.status_code == 422 and none.json()["error"]["details"][0]["field"] == "weekdays"
    past = weekly(client, boss, ctx.zone_a, days=(2,), startsOn=(today() - timedelta(days=3)).isoformat())
    assert past.status_code == 422 and past.json()["error"]["details"][0]["field"] == "startsOn"


def test_cancel_and_restore_a_date_tells_residents(client, ctx):
    boss = admin(ctx, client)
    citizen = resident(client)
    s = weekly(client, boss, ctx.zone_a, days=(3,)).json()["schedule"]
    wednesday = next_weekday(3)
    res = client.post(f"{API}/schedules/{s['id']}/cancellations", json={"date": wednesday.isoformat(), "reason": "Public holiday"}, headers=boss)
    assert res.status_code == 201, res.text
    assert res.json()["schedule"]["cancellations"] == [{"date": wednesday.isoformat(), "reason": "Public holiday"}]
    item = next(o for o in client.get(f"{API}/me/schedule", headers=citizen).json()["upcoming"] if o["date"] == wednesday.isoformat())
    assert item["cancelled"] and item["cancelReason"] == "Public holiday"
    note = inbox(client, citizen)["items"][0]
    assert note["kind"] == "PICKUP_CANCELLED" and "Public holiday" in note["body"] and "Next pickup" in note["body"]

    wrong = client.post(f"{API}/schedules/{s['id']}/cancellations", json={"date": next_weekday(5).isoformat(), "reason": "Holiday"}, headers=boss)
    assert wrong.status_code == 422
    again = client.post(f"{API}/schedules/{s['id']}/cancellations", json={"date": wednesday.isoformat(), "reason": "Holiday"}, headers=boss)
    assert again.status_code == 409

    back = client.delete(f"{API}/schedules/{s['id']}/cancellations/{wednesday.isoformat()}", headers=boss)
    assert back.status_code == 200 and back.json()["schedule"]["cancellations"] == []
    assert inbox(client, citizen)["items"][0]["title"].endswith("is back on")


def test_one_off_pickup_and_staff_calendar(client, ctx):
    boss = admin(ctx, client)
    day = today() + timedelta(days=2)
    res = client.post(f"{API}/schedules", json={"zoneId": ctx.zone_b, "kind": "ONE_OFF", "weekdays": [1], "startsOn": day.isoformat(),
                                                "windowStart": "14:00", "windowEnd": "15:30", "wasteType": "ORGANIC"}, headers=boss)
    assert res.status_code == 201, res.text
    s = res.json()["schedule"]
    assert s["weekdays"] == [] and s["endsOn"] == day.isoformat() and s["windowLabel"] == "2–3:30 PM"
    weekly(client, boss, ctx.zone_a, days=tuple(range(1, 8)))
    cal = client.get(f"{API}/schedules/calendar?days=7", headers=boss).json()
    assert len(cal["items"]) == 8  # 7 daily in A1 + the one-off in B1
    assert [o["zone"]["code"] for o in cal["items"] if o["date"] == day.isoformat()] == ["A1", "B1"]


def test_edit_with_version_stop_and_ward_scope(client, ctx):
    boss = admin(ctx, client)
    citizen = resident(client)
    s = weekly(client, boss, ctx.zone_a).json()["schedule"]
    stale = client.patch(f"{API}/schedules/{s['id']}", json={"weekdays": [2], "expectedVersion": 9}, headers=boss)
    assert stale.status_code == 409 and stale.json()["error"]["code"] == "VERSION_CONFLICT"
    s = client.patch(f"{API}/schedules/{s['id']}", json={"weekdays": [2, 5], "expectedVersion": s["version"]}, headers=boss).json()["schedule"]
    assert s["summary"] == "Every Tue and Fri, 7–9 AM"
    assert inbox(client, citizen)["items"][0]["body"] == "Mixed waste: now Every Tue and Fri, 7–9 AM (was Every Mon and Thu, 7–9 AM)."

    # A supervisor of ward B cannot see or change ward A's schedule.
    sup_b = staff(ctx, client, "sup-b@test.local", "SUPERVISOR", ctx.ward_b)
    assert client.get(f"{API}/schedules", headers=sup_b).json()["items"] == []
    assert client.patch(f"{API}/schedules/{s['id']}", json={"active": False, "expectedVersion": s["version"]}, headers=sup_b).status_code == 404
    assert weekly(client, sup_b, ctx.zone_a).status_code == 403
    # Residents cannot manage schedules.
    assert weekly(client, citizen, ctx.zone_a).status_code == 403

    stopped = client.patch(f"{API}/schedules/{s['id']}", json={"active": False, "expectedVersion": s["version"]}, headers=boss).json()["schedule"]
    assert not stopped["active"] and stopped["nextPickup"] is None
    assert client.get(f"{API}/me/schedule", headers=citizen).json()["upcoming"] == []
    assert inbox(client, citizen)["items"][0]["title"] == "Pickup schedule stopped"
    assert len(client.get(f"{API}/schedules?includeInactive=true", headers=boss).json()["items"]) == 1


def test_account_without_a_home_sees_no_schedule(client, ctx):
    driver = staff(ctx, client, "driver@test.local", "COLLECTOR", ctx.ward_a)
    assert client.get(f"{API}/me/schedule", headers=driver).json() == {"zone": None, "serviceArea": None, "schedules": [], "upcoming": []}
