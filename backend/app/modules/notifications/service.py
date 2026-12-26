"""In-app notifications, first part (task T14 / V6, supervisor suggestion S-1).

Proposal §4.1: citizens receive notifications about their requests. Whenever a citizen-visible step
is added to a report's history (verified, rejected, assigned, put on a route, collected, skipped,
moved to a later route, closed), `notify_report` adds a notification for the person who reported
it. It only adds rows to the session: the caller commits them together with the status change, so
the two can never disagree.

Staff (admins and supervisors) get notifications in the admin portal through `notify_staff`: a new
report to check, a stop the driver could not collect, a problem on a route, a route finished. Every
active admin or supervisor whose role covers the ward receives one, except the person who caused it.

Collectors get notifications in the mobile app through `notify_user`: a route sent to them, their
live route changed or cancelled by staff, a report assigned to them.

Residents are also told automatically when the collection vehicle comes near a stop that serves
them (`notify_vehicle_near`, called from the driver's GPS upload): once per route and person.

Push delivery (Firebase Cloud Messaging, T18; `push.py`) sends these same rows to the phone.
"""

import uuid
from datetime import UTC, datetime

from sqlalchemy import func, or_, select, update
from sqlalchemy.orm import Session

from ...errors import not_found
from ...lib.authz import AuthContext
from ...lib.request_info import iso
from ...models import Notification, Report, RoleAssignment, User

# Title shown in the notification list, per report history event type. Event types not listed
# (CREATED: the resident just sent it) do not notify.
REPORT_TITLES = {
    "VERIFY": "Report accepted",
    "REJECT": "Report not accepted",
    "ASSIGN": "Collection team assigned",
    "ROUTE_ASSIGNED": "Added to a collection route",
    "COLLECTED": "Waste collected",
    "ROUTE_SKIPPED": "Collection missed today",
    "ROUTE_DEFERRED": "Moved to a later route",
    "ROUTE_CANCELLED": "Collection rescheduled",
    "CLOSE": "Report resolved",
}


def _reference(number: int) -> str:
    return f"R-{number:04d}"


def notify_report(db: Session, report: Report, event_type: str, message: str | None) -> None:
    """Queue a notification to the reporter about one history step (committed by the caller)."""
    title = REPORT_TITLES.get(event_type)
    if title is None or not message:
        return
    db.add(Notification(
        organization_id=report.organization_id, user_id=report.reporter_id, kind=f"REPORT_{event_type}",
        title=title, body=f"{_reference(report.number)}: {message}"[:500], report_id=report.id,
    ))


def notify_user(db: Session, *, organization_id: uuid.UUID, user_id: uuid.UUID, kind: str, title: str, body: str,
                report_id: uuid.UUID | None = None, route_id: uuid.UUID | None = None) -> None:
    """Queue one notification for one person (committed by the caller)."""
    db.add(Notification(organization_id=organization_id, user_id=user_id, kind=kind[:30], title=title[:120], body=body[:500],
                        report_id=report_id, route_id=route_id))


STAFF_ROLES = ("ADMIN", "SUPERVISOR")


def _staff_of_area(db: Session, organization_id: uuid.UUID, service_area_id: uuid.UUID) -> list[uuid.UUID]:
    """Active admins and supervisors who work on this ward (organization-wide roles included)."""
    now = datetime.now(UTC)
    return list(db.scalars(
        select(User.id).join(RoleAssignment, RoleAssignment.user_id == User.id).where(
            User.organization_id == organization_id, User.status == "ACTIVE", RoleAssignment.role.in_(STAFF_ROLES),
            or_(RoleAssignment.scope_kind == "ORGANIZATION", RoleAssignment.service_area_id == service_area_id),
            RoleAssignment.effective_from <= now,
            or_(RoleAssignment.effective_until.is_(None), RoleAssignment.effective_until > now),
        ).distinct()
    ).all())


def notify_staff(db: Session, *, organization_id: uuid.UUID, service_area_id: uuid.UUID, kind: str, title: str, body: str,
                 report_id: uuid.UUID | None = None, route_id: uuid.UUID | None = None, actor_id: uuid.UUID | None = None) -> None:
    """Queue a notification for the ward's staff (committed by the caller). The actor is left out."""
    for user_id in _staff_of_area(db, organization_id, service_area_id):
        if user_id == actor_id:
            continue
        db.add(Notification(organization_id=organization_id, user_id=user_id, kind=f"STAFF_{kind}"[:30], title=title[:120],
                            body=body[:500], report_id=report_id, route_id=route_id))


def _dto(n: Notification) -> dict:
    return {
        "id": str(n.id), "kind": n.kind, "title": n.title, "body": n.body,
        "reportId": str(n.report_id) if n.report_id else None,
        "routeId": str(n.route_id) if n.route_id else None,
        "createdAt": iso(n.created_at), "readAt": iso(n.read_at),
    }


def _unread(db: Session, user_id: uuid.UUID) -> int:
    return db.scalar(select(func.count()).select_from(Notification).where(Notification.user_id == user_id, Notification.read_at.is_(None))) or 0


def list_mine(db: Session, auth: AuthContext, limit: int) -> dict:
    rows = db.scalars(
        select(Notification).where(Notification.user_id == auth.user_id).order_by(Notification.created_at.desc(), Notification.id).limit(limit)
    ).all()
    return {"items": [_dto(n) for n in rows], "unreadCount": _unread(db, auth.user_id)}


def mark_read(db: Session, auth: AuthContext, notification_id: uuid.UUID) -> dict:
    n = db.scalar(select(Notification).where(Notification.id == notification_id, Notification.user_id == auth.user_id))
    if n is None:
        raise not_found("Notification not found.")
    if n.read_at is None:
        n.read_at = func.now()
        db.commit()
        db.refresh(n)
    return {"notification": _dto(n), "unreadCount": _unread(db, auth.user_id)}


def mark_all_read(db: Session, auth: AuthContext) -> dict:
    db.execute(update(Notification).where(Notification.user_id == auth.user_id, Notification.read_at.is_(None)).values(read_at=func.now()))
    db.commit()
    return {"unreadCount": 0}
