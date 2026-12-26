"""Phone push alerts through Firebase Cloud Messaging (task T18; proposal §4.1 and §5.1.3).

The `notifications` rows are the queue: they are written in the same transaction as the change they
announce, and the background worker (`app/worker.py`) calls `deliver_pending` every few seconds to send the
new ones to the person's phones. So a slow or failing Firebase never delays or undoes the work itself,
and the in-app inbox works without Firebase.

Without `FCM_CREDENTIALS_FILE` nothing is sent and rows stay untouched. After it is set, only messages
that are still useful go out: up to an hour old, 10 minutes for "vehicle is nearby".
Temporary errors are tried again after 30 s, 1, 2 and 4 minutes; a token Firebase no longer knows is deleted.
A crash between sending and saving can send a message twice; the app groups them by notification id.
"""

import logging
import uuid
from dataclasses import dataclass
from datetime import timedelta
from functools import lru_cache
from pathlib import Path
from typing import Literal, Protocol

import httpx
from sqlalchemy import delete, or_, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from ...config import get_settings
from ...lib.authz import AuthContext
from ...lib.request_info import utcnow
from ...models import Notification, PushToken
from ...models import Session as SessionRow

log = logging.getLogger("safairoute.push")

SCOPE = "https://www.googleapis.com/auth/firebase.messaging"
CHANNEL_ID = "alerts"  # the Android notification channel the app creates (mobile/src/lib/push.ts)
USEFUL_FOR = timedelta(hours=1)
USEFUL_FOR_NEAR = timedelta(minutes=10)
MAX_ATTEMPTS = 5
FIRST_RETRY = timedelta(seconds=30)
BATCH = 50

Result = Literal["SENT", "RETRY", "BAD_TOKEN", "FAILED"]


class Sender(Protocol):
    def send(self, token: str, message: dict) -> Result: ...


@dataclass
class FcmSender:
    """Sends one message at a time with the FCM HTTP v1 API."""

    credentials_file: Path

    def __post_init__(self) -> None:
        from google.oauth2 import service_account

        self._credentials = service_account.Credentials.from_service_account_file(str(self.credentials_file), scopes=[SCOPE])
        self._url = f"https://fcm.googleapis.com/v1/projects/{self._credentials.project_id}/messages:send"

    def send(self, token: str, message: dict) -> Result:
        from google.auth.exceptions import GoogleAuthError
        from google.auth.transport.requests import Request

        try:
            if not self._credentials.valid:
                self._credentials.refresh(Request())
            res = httpx.post(self._url, json={"message": {"token": token, **message}},
                             headers={"Authorization": f"Bearer {self._credentials.token}"}, timeout=10)
        except (httpx.HTTPError, GoogleAuthError) as exc:
            log.warning("Firebase did not answer: %s", exc)
            return "RETRY"
        return classify(res)


def classify(res: httpx.Response) -> Result:
    if res.is_success:
        return "SENT"
    try:
        details = res.json()["error"].get("details", [])
        code = next((d["errorCode"] for d in details if "errorCode" in d), None)
    except (ValueError, KeyError, TypeError, AttributeError):
        code = None
    if code == "UNREGISTERED":
        return "BAD_TOKEN"
    log.warning("Firebase refused a message: %s %s", res.status_code, code)
    return "RETRY" if res.status_code in (401, 429) or res.status_code >= 500 else "FAILED"


@lru_cache
def _sender_for(path: Path) -> FcmSender | None:
    try:
        return FcmSender(path)
    except Exception:  # missing file or not a service-account key: say so once and keep in-app notifications working
        log.exception("FCM_CREDENTIALS_FILE could not be read; phone push alerts are off")
        return None


def configured_sender() -> Sender | None:
    path = get_settings().fcm_credentials_path
    return _sender_for(path) if path else None


def save_token(db: Session, auth: AuthContext, token: str, platform: str) -> None:
    """Remember this sign-in's phone. A phone has one token, so it moves with whoever signs in on it."""
    db.execute(delete(PushToken).where(PushToken.token == token, PushToken.session_id != auth.session_id))
    db.execute(
        insert(PushToken).values(id=uuid.uuid4(), session_id=auth.session_id, token=token, platform=platform)
        .on_conflict_do_update(index_elements=[PushToken.session_id], set_={"token": token, "platform": platform, "updated_at": utcnow()})
    )
    db.commit()


def _useful_for(n: Notification) -> timedelta:
    return USEFUL_FOR_NEAR if n.kind == "VEHICLE_NEAR" else USEFUL_FOR


def message_for(n: Notification) -> dict:
    left = max(0, int((n.created_at + _useful_for(n) - utcnow()).total_seconds()))
    data = {"notificationId": str(n.id), "kind": n.kind}
    if n.report_id:
        data["reportId"] = str(n.report_id)
    if n.route_id:
        data["routeId"] = str(n.route_id)
    return {
        "notification": {"title": n.title, "body": n.body},
        "data": data,  # Firebase accepts text values only
        "android": {"priority": "HIGH", "ttl": f"{left}s", "notification": {"channel_id": CHANNEL_ID, "tag": str(n.id)}},
    }


def deliver_pending(db: Session, sender: Sender | None = None) -> int:
    """Send the notifications waiting for push. Returns how many reached Firebase."""
    sender = sender or configured_sender()
    if sender is None:
        return 0
    now = utcnow()
    waiting = db.scalars(
        select(Notification)
        .where(Notification.push_state.is_(None), Notification.read_at.is_(None), Notification.created_at > now - USEFUL_FOR,
               or_(Notification.push_next_at.is_(None), Notification.push_next_at <= now))
        .order_by(Notification.created_at).limit(BATCH).with_for_update(skip_locked=True)
    ).all()
    sent = 0
    for n in waiting:
        if n.created_at <= now - _useful_for(n):
            n.push_state = "EXPIRED"
            continue
        tokens = db.scalars(
            select(PushToken.token).join(SessionRow, SessionRow.id == PushToken.session_id)
            .where(SessionRow.user_id == n.user_id, SessionRow.revoked_at.is_(None), SessionRow.expires_at > now)
        ).all()
        if not tokens:
            n.push_state = "NO_DEVICE"
            continue
        message = message_for(n)
        results = []
        for token in tokens:
            result = sender.send(token, message)
            if result == "BAD_TOKEN":
                db.execute(delete(PushToken).where(PushToken.token == token))
            results.append(result)
        if "SENT" in results:
            # One phone is enough: trying again for another phone would repeat the message on this one.
            n.push_state = "SENT"
            sent += 1
        elif "RETRY" in results:
            n.push_attempts += 1
            if n.push_attempts >= MAX_ATTEMPTS:
                n.push_state = "FAILED"
            else:
                n.push_next_at = now + FIRST_RETRY * 2 ** (n.push_attempts - 1)
        else:
            n.push_state = "FAILED" if "FAILED" in results else "NO_DEVICE"
    db.commit()
    return sent
