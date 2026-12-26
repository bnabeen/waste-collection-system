"""Pickup reminders and phone push alerts (task T18; proposal §4.1 and §5.1.3)."""

from datetime import datetime, time, timedelta

import httpx
import pytest
from sqlalchemy import text
from test_notifications import inbox
from test_reports import API, resident
from test_schedules import admin, next_weekday, weekly

from app import worker
from app.db import SessionLocal
from app.lib.request_info import utcnow
from app.modules.notifications.push import classify, configured_sender, deliver_pending
from app.modules.schedules.service import KATHMANDU, send_due_reminders

TOKEN = "firebase-token-of-one-phone"


def remind(day, at: time) -> int:
    with SessionLocal() as db:
        return send_due_reminders(db, datetime.combine(day, at, KATHMANDU))


def reminders(client, who) -> list[dict]:
    return [n for n in inbox(client, who)["items"] if n["kind"] == "PICKUP_REMINDER"]


# ───────── Reminders ─────────


def test_residents_of_the_zone_are_reminded_once_the_evening_before(client, ctx):
    boss = admin(ctx, client)
    citizen = resident(client)  # zone A1
    other = resident(client, phone="9822222222", location={"latitude": 27.674, "longitude": 85.342})  # zone B1
    weekly(client, boss, ctx.zone_a, days=(3,), note="Bring waste to the lane corner.")
    wednesday = next_weekday(3)
    tuesday = wednesday - timedelta(days=1)
    assert remind(tuesday, time(17, 59)) == 0
    assert remind(tuesday, time(18, 0)) == 1
    assert remind(tuesday, time(18, 1)) == 0 and remind(wednesday, time(6, 0)) == 0  # once per pickup
    [note] = reminders(client, citizen)
    assert note["title"] == "Pickup tomorrow, 7–9 AM"
    assert "Mixed waste is collected tomorrow" in note["body"] and note["body"].endswith("Bring waste to the lane corner.")
    assert reminders(client, other) == []


def test_a_missed_evening_is_caught_up_until_the_pickup_starts(client, ctx):
    boss = admin(ctx, client)
    citizen = resident(client)
    weekly(client, boss, ctx.zone_a, days=(3,))
    wednesday = next_weekday(3)
    assert remind(wednesday, time(7, 0)) == 0  # the window is open: too late for a reminder
    assert remind(wednesday, time(6, 30)) == 1
    assert reminders(client, citizen)[0]["title"] == "Pickup today, 7–9 AM"


def test_no_reminder_for_a_cancelled_date_or_a_stopped_schedule(client, ctx):
    boss = admin(ctx, client)
    s = weekly(client, boss, ctx.zone_a, days=(3, 5)).json()["schedule"]
    wednesday = next_weekday(3)
    client.post(f"{API}/schedules/{s['id']}/cancellations", json={"date": wednesday.isoformat(), "reason": "Public holiday"}, headers=boss)
    assert remind(wednesday - timedelta(days=1), time(19, 0)) == 0
    s = client.get(f"{API}/schedules", headers=boss).json()["items"][0]
    stopped = client.patch(f"{API}/schedules/{s['id']}", json={"active": False, "expectedVersion": s["version"]}, headers=boss)
    assert stopped.status_code == 200, stopped.text
    assert remind(next_weekday(5) - timedelta(days=1), time(19, 0)) == 0


# ───────── Push delivery ─────────


class FakeSender:
    def __init__(self, *results):
        self.results, self.sent = list(results), []

    def send(self, token, message):
        self.sent.append((token, message))
        return self.results.pop(0) if self.results else "SENT"


def deliver(sender) -> int:
    with SessionLocal() as db:
        return deliver_pending(db, sender)


def sql(statement, **params):
    with SessionLocal() as db:
        result = db.execute(text(statement), params)
        rows = result.all() if result.returns_rows else None
        db.commit()
        return rows


def states() -> list:
    return [s for (s,) in sql("SELECT push_state FROM notifications ORDER BY created_at")]


@pytest.fixture
def phone(client, ctx):
    """A resident with a registered phone and one new notification (their new pickup days)."""
    boss = admin(ctx, client)
    citizen = resident(client)
    res = client.put(f"{API}/me/push-token", headers=citizen, json={"token": TOKEN})
    assert res.status_code == 204, res.text
    weekly(client, boss, ctx.zone_a)
    return citizen


def test_a_new_notification_reaches_the_phone_once(client, phone):
    sender = FakeSender()
    assert deliver(sender) == 1 and deliver(sender) == 0
    [(token, message)] = sender.sent
    note = inbox(client, phone)["items"][0]
    assert token == TOKEN and message["notification"] == {"title": note["title"], "body": note["body"]}
    assert message["data"] == {"notificationId": note["id"], "kind": note["kind"]}
    assert message["android"]["notification"]["channel_id"] == "alerts" and message["android"]["ttl"].endswith("s")
    assert states() == ["SENT"]


def test_without_firebase_nothing_is_marked_and_the_inbox_still_works(client, phone):
    assert configured_sender() is None
    assert deliver(None) == 0 and states() == [None]
    assert len(inbox(client, phone)["items"]) == 1


def test_a_signed_out_phone_gets_nothing(client, phone):
    client.post(f"{API}/auth/logout", headers=phone)
    sender = FakeSender()
    assert deliver(sender) == 0 and sender.sent == [] and states() == ["NO_DEVICE"]


def test_a_shared_phone_belongs_to_the_last_person_who_signed_in(client, phone):
    second = resident(client, phone="9833333333")
    assert client.put(f"{API}/me/push-token", headers=second, json={"token": TOKEN}).status_code == 204
    assert client.put(f"{API}/me/push-token", headers=second, json={"token": TOKEN + "-new"}).status_code == 204
    assert sql("SELECT token FROM push_tokens") == [(TOKEN + "-new",)]
    sender = FakeSender()
    deliver(sender)
    assert sender.sent == []


def test_temporary_errors_are_retried_and_then_given_up(phone):
    sender = FakeSender(*["RETRY"] * 9)
    for attempt in range(1, 6):
        assert deliver(sender) == 0 and len(sender.sent) == attempt
        assert deliver(sender) == 0 and len(sender.sent) == attempt  # waits before trying again
        sql("UPDATE notifications SET push_next_at = now() - interval '1 second' WHERE push_next_at IS NOT NULL")
    assert states() == ["FAILED"]


def test_a_token_firebase_no_longer_knows_is_deleted(phone):
    deliver(FakeSender("BAD_TOKEN"))
    assert states() == ["NO_DEVICE"] and sql("SELECT token FROM push_tokens") == []


def test_old_news_is_not_pushed(phone):
    sql("UPDATE notifications SET kind = 'VEHICLE_NEAR', created_at = :t", t=utcnow() - timedelta(minutes=11))
    sender = FakeSender()
    assert deliver(sender) == 0 and sender.sent == [] and states() == ["EXPIRED"]


def test_push_token_needs_a_sign_in_and_a_real_token(client, phone):
    assert client.put(f"{API}/me/push-token", json={"token": TOKEN}).status_code == 401
    assert client.put(f"{API}/me/push-token", headers=phone, json={"token": "x"}).status_code == 422


def test_firebase_answers_are_read_correctly():
    def answer(status, code=None):
        details = [{"@type": "type.googleapis.com/google.firebase.fcm.v1.FcmError", "errorCode": code}] if code else []
        return httpx.Response(status, json={"error": {"details": details}})

    assert classify(httpx.Response(200, json={"name": "projects/x/messages/1"})) == "SENT"
    assert classify(answer(404, "UNREGISTERED")) == "BAD_TOKEN"
    assert classify(answer(503, "UNAVAILABLE")) == classify(answer(429)) == classify(httpx.Response(502, text="<html>")) == "RETRY"
    assert classify(answer(403, "SENDER_ID_MISMATCH")) == classify(answer(400, "INVALID_ARGUMENT")) == "FAILED"


def test_a_failing_job_does_not_stop_the_worker():
    def broken(db):
        raise RuntimeError("boom")

    worker.run_job("broken", broken)
    ran = []
    worker.run_job("next", lambda db: ran.append(1))
    assert ran == [1]
