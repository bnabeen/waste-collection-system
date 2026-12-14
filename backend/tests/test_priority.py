"""Algorithm stage 2: priority scoring (proposal §5.3.3; task T6 / V4)."""

from datetime import UTC, datetime, timedelta

import pytest
from test_report_workflow import act, submit
from test_reports import API, IN_B, report_body, resident, staff

from app.modules.reports.priority import WEIGHTS, priority

NOW = datetime(2026, 12, 14, 12, 0, tzinfo=UTC)


def score(**kw) -> float:
    args = {"urgency": 3, "verified_at": NOW, "now": NOW, "waste_amount": "MEDIUM", "category": "MISSED_COLLECTION", "missed_nearby": 0, **kw}
    return priority(**args)[0]


# ───────── The formula (pure function) ─────────


def test_weights_are_the_proposals_and_sum_to_one():
    assert WEIGHTS == {"urgency": 0.30, "waitingTime": 0.25, "wasteAmount": 0.20, "sanitationRisk": 0.15, "missedHistory": 0.10}
    assert sum(WEIGHTS.values()) == pytest.approx(1.0)


def test_worked_example_matches_hand_calculation():
    # Urgency 4/5 = 0.8, waited 36 h of 72 = 0.5, large = 1, illegal dumping = 0.9, 1 of 3 misses = 0.333
    total, factors = priority(urgency=4, verified_at=NOW - timedelta(hours=36), now=NOW, waste_amount="LARGE", category="ILLEGAL_DUMPING", missed_nearby=1)
    expected = 100 * (0.30 * 0.8 + 0.25 * 0.5 + 0.20 * 1.0 + 0.15 * 0.9 + 0.10 * (1 / 3))
    assert total == pytest.approx(expected, abs=0.05)  # 73.3
    assert [round(f.points, 1) for f in factors] == [24.0, 12.5, 20.0, 13.5, 3.3]


def test_extremes_are_0_to_100():
    assert score(urgency=5, verified_at=NOW - timedelta(days=10), waste_amount="LARGE", category="ILLEGAL_DUMPING", missed_nearby=9) == pytest.approx(98.5)
    lowest = score(urgency=1, waste_amount="SMALL", category="ADDITIONAL_COLLECTION")
    assert lowest == pytest.approx(100 * (0.30 * 0.2 + 0.20 * 0.33 + 0.15 * 0.4), abs=0.05)


def test_each_factor_raises_the_score():
    base = score()
    assert score(urgency=5) > base
    assert score(verified_at=NOW - timedelta(hours=24)) > base
    assert score(waste_amount="LARGE") > base
    assert score(category="ILLEGAL_DUMPING") > base
    assert score(missed_nearby=2) > base


def test_waiting_time_and_history_are_capped():
    assert score(verified_at=NOW - timedelta(hours=72)) == score(verified_at=NOW - timedelta(days=30))
    assert score(missed_nearby=3) == score(missed_nearby=50)
    assert score(verified_at=NOW + timedelta(hours=1)) == score()  # clock skew never gives negative waiting


# ───────── Through the API ─────────


def test_priority_list_ranks_verified_reports_with_breakdown(client, ctx):
    admin = staff(ctx, client, "boss@test.local", "ADMIN", None)
    citizen = resident(client, phone="9822222222")
    small = client.post(f"{API}/reports", headers=citizen, json=report_body(category="ADDITIONAL_COLLECTION", wasteAmount="SMALL")).json()["report"]
    big = client.post(f"{API}/reports", headers=citizen, json=report_body(category="ILLEGAL_DUMPING", wasteAmount="LARGE")).json()["report"]
    _, unverified = submit(client)

    # Not verified yet: no score, and not in the priority list.
    assert client.get(f"{API}/reports/{small['id']}", headers=admin).json()["report"]["priority"] is None
    act(client, admin, small, "verify", urgency=2)
    act(client, admin, big, "verify", urgency=5)

    ranked = client.get(f"{API}/reports", headers=admin, params={"sort": "priority"}).json()["items"]
    assert [r["id"] for r in ranked] == [big["id"], small["id"]]
    assert unverified["id"] not in [r["id"] for r in ranked]
    top = ranked[0]["priority"]
    assert [f["key"] for f in top["factors"]] == ["urgency", "waitingTime", "wasteAmount", "sanitationRisk", "missedHistory"]
    assert top["score"] == pytest.approx(sum(f["points"] for f in top["factors"]), abs=0.15)
    assert top["factors"][0] == {"key": "urgency", "label": "Urgency", "value": "5 of 5", "weight": 0.3, "normalized": 1.0, "points": 30.0}

    # Residents never see the score; only staff may ask for the priority list.
    assert "priority" not in client.get(f"{API}/reports/{big['id']}", headers=citizen).json()["report"]
    assert client.get(f"{API}/reports", headers=citizen, params={"sort": "priority"}).status_code == 403


def test_missed_collection_history_counts_nearby_reports(client, ctx):
    admin = staff(ctx, client, "boss@test.local", "ADMIN", None)
    citizen = resident(client)
    near = {**IN_B, "latitude": IN_B["latitude"] + 0.0002, "accuracyM": 5}  # about 22 m north
    far = {**IN_B, "latitude": IN_B["latitude"] + 0.002, "accuracyM": 5}  # about 220 m north
    for location in (near, near, far):
        assert client.post(f"{API}/reports", headers=citizen, json=report_body(location=location)).status_code == 201
    target = client.post(f"{API}/reports", headers=citizen, json=report_body()).json()["report"]
    target = act(client, admin, target, "verify", urgency=3).json()["report"]
    history = target["priority"]["factors"][4]
    assert history["value"] == "2 nearby in 30 days"
    assert history["normalized"] == pytest.approx(0.667)
