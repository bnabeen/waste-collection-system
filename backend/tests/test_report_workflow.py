"""Municipal verification and follow-up of citizen reports (task T5 / V3)."""

from conftest import count_audit
from test_reports import API, report_body, resident, staff


def submit(client) -> tuple[dict, dict]:
    """A resident's report in Ward B (Zone B1). Returns (resident auth headers, report)."""
    auth = resident(client)
    res = client.post(f"{API}/reports", headers=auth, json=report_body())
    assert res.status_code == 201, res.text
    return auth, res.json()["report"]


def act(client, auth, report, action, **body):
    return client.post(f"{API}/reports/{report['id']}/{action}", headers=auth, json={"expectedVersion": report["version"], **body})


def test_full_workflow_verify_assign_close(client, ctx):
    citizen, report = submit(client)
    admin = staff(ctx, client, "boss@test.local", "ADMIN", None)
    collector = staff(ctx, client, "driver@test.local", "COLLECTOR", ctx.ward_b)
    collector_id = client.get(f"{API}/me", headers=collector).json()["user"]["id"]

    # Assigning before verification is refused.
    res = act(client, admin, report, "assign", collectorId=collector_id)
    assert res.status_code == 409 and res.json()["error"]["code"] == "INVALID_STATUS"

    res = act(client, admin, report, "verify", urgency=4, internalNote="Seen on CCTV.")
    assert res.status_code == 200, res.text
    report = res.json()["report"]
    assert report["status"] == "VERIFIED" and report["urgency"] == 4 and report["verifiedAt"]
    assert report["history"][-1]["internalNote"] == "Seen on CCTV."

    res = act(client, admin, report, "assign", collectorId=collector_id)
    assert res.status_code == 200, res.text
    report = res.json()["report"]
    assert report["status"] == "ASSIGNED" and report["assignedTo"]["id"] == collector_id

    # The collector now sees the report in their list and can open it.
    listed = client.get(f"{API}/reports", headers=collector).json()["items"]
    assert [r["id"] for r in listed] == [report["id"]]

    res = act(client, admin, report, "close", resolution="Collected at 2 pm.")
    assert res.status_code == 200, res.text
    assert res.json()["report"]["status"] == "CLOSED" and res.json()["report"]["closedAt"]

    # The citizen sees every step with its public message, but not the staff note.
    mine = client.get(f"{API}/reports/{report['id']}", headers=citizen).json()["report"]
    assert [h["status"] for h in mine["history"]] == ["SUBMITTED", "VERIFIED", "ASSIGNED", "CLOSED"]
    assert mine["history"][-1]["message"] == "Resolved: Collected at 2 pm."
    assert all("internalNote" not in h for h in mine["history"])
    assert "assignedTo" not in mine
    assert count_audit("report.verify") == 1 and count_audit("report.close") == 1


def test_reject_shows_the_reason_and_ends_the_report(client, ctx):
    citizen, report = submit(client)
    admin = staff(ctx, client, "boss@test.local", "ADMIN", None)
    res = act(client, admin, report, "reject", reason="Duplicate of R-0001.")
    assert res.status_code == 200, res.text
    report = res.json()["report"]
    assert report["status"] == "REJECTED" and report["closedAt"]
    assert act(client, admin, report, "verify", urgency=3).status_code == 409
    mine = client.get(f"{API}/reports?open=true", headers=citizen).json()["items"]
    assert mine == []


def test_validation_and_stale_version(client, ctx):
    _, report = submit(client)
    admin = staff(ctx, client, "boss@test.local", "ADMIN", None)

    res = act(client, admin, report, "verify", urgency=9)
    assert res.status_code == 422 and res.json()["error"]["details"][0]["field"] == "urgency"
    res = act(client, admin, report, "reject", reason="no")
    assert res.status_code == 422 and res.json()["error"]["details"][0]["field"] == "reason"

    assert act(client, admin, report, "verify", urgency=3).status_code == 200
    # A second click with the old version (someone already acted) is a conflict, not a double change.
    res = act(client, admin, report, "verify", urgency=5)
    assert res.status_code == 409 and res.json()["error"]["code"] == "VERSION_CONFLICT"


def test_only_staff_of_the_ward_can_act(client, ctx):
    citizen, report = submit(client)  # Ward B
    supervisor_a = staff(ctx, client, "sup-a@test.local", "SUPERVISOR", ctx.ward_a)
    supervisor_b = staff(ctx, client, "sup-b@test.local", "SUPERVISOR", ctx.ward_b)

    assert act(client, citizen, report, "verify", urgency=3).status_code == 403
    assert act(client, supervisor_a, report, "verify", urgency=3).status_code == 404  # cannot even see it
    assert act(client, supervisor_b, report, "verify", urgency=3).status_code == 200


def test_assign_needs_an_active_collector_of_the_ward(client, ctx):
    _, report = submit(client)  # Ward B
    admin = staff(ctx, client, "boss@test.local", "ADMIN", None)
    in_a = staff(ctx, client, "driver-a@test.local", "COLLECTOR", ctx.ward_a)
    anywhere = staff(ctx, client, "driver-org@test.local", "COLLECTOR", None)
    in_a_id = client.get(f"{API}/me", headers=in_a).json()["user"]["id"]
    anywhere_id = client.get(f"{API}/me", headers=anywhere).json()["user"]["id"]
    admin_id = client.get(f"{API}/me", headers=admin).json()["user"]["id"]

    report = act(client, admin, report, "verify", urgency=2).json()["report"]
    for wrong in (in_a_id, admin_id):
        res = act(client, admin, report, "assign", collectorId=wrong)
        assert res.status_code == 422 and res.json()["error"]["details"][0]["field"] == "collectorId"

    res = act(client, admin, report, "assign", collectorId=anywhere_id)  # organization-wide collector
    assert res.status_code == 200, res.text
    report = res.json()["report"]
    res = act(client, admin, report, "assign", collectorId=anywhere_id)
    assert res.status_code == 409 and res.json()["error"]["code"] == "NO_CHANGE"
