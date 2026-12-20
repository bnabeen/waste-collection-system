"""Citizen requests and reports (proposal §5.1.3 citizen, §5.3.1 step 2; task T4 / V2).

A resident submits a report with a category, description, estimated waste amount, photos and a
location. The location is the phone's GPS fix (with its accuracy) or, if GPS is unavailable, the
resident's registered home. The zone and ward are found from the point, the report starts as
SUBMITTED, and its first history event is written in the same transaction.

Verification, assignment and closing (V3) build on the same tables.
"""

import uuid
from datetime import timedelta

from fastapi import Request
from sqlalchemy import exists, func, or_, select, update
from sqlalchemy.orm import Session, aliased

from ...errors import AppError, conflict, field_error, forbidden, not_found
from ...lib.audit import write_audit
from ...lib.authz import AuthContext, area_scope, assert_any_role, has_any_role, has_role
from ...lib.geo import find_zone, point_sql
from ...lib.request_info import iso, utcnow
from ...models import CollectionLocation, Report, ReportEvent, ReportPhoto, RoleAssignment, User
from ..notifications.service import notify_report, notify_staff, notify_user
from .categories import CATEGORY_LABEL, OPEN_STATUSES
from .photos import can_view, photo_dto
from .priority import MISSED_RADIUS_M, MISSED_WINDOW, SCORED_STATUSES, priority, to_dto
from .schemas import AssignIn, CloseIn, RejectIn, ReportIn, VerifyIn

MAX_REPORTS_PER_HOUR = 10
CAPTURED_AT_MAX_AGE = timedelta(days=7)
CAPTURED_AT_CLOCK_SKEW = timedelta(minutes=5)

# What the citizen sees for each status change (sysem-design.md §15.4: public timeline).
PUBLIC_MESSAGE = {"SUBMITTED": "Report received. The municipality will check it."}


def reference(number: int) -> str:
    return f"R-{number:04d}"


def _dto(report: Report, lat: float, lng: float, *, staff: bool, history: bool = False, missed: int = 0) -> dict:
    data = {
        "id": str(report.id),
        "reference": reference(report.number),
        "category": report.category,
        "description": report.description,
        "wasteAmount": report.waste_amount,
        "status": report.status,
        "location": {"latitude": lat, "longitude": lng, "accuracyM": report.location_accuracy_m, "source": report.location_source},
        "serviceArea": {"id": str(report.service_area.id), "code": report.service_area.code, "name": report.service_area.name},
        "zone": {"id": str(report.zone.id), "code": report.zone.code, "name": report.zone.name} if report.zone else None,
        "urgency": report.urgency,
        "capturedAt": iso(report.captured_at),
        "createdAt": iso(report.created_at),
        "verifiedAt": iso(report.verified_at),
        "closedAt": iso(report.closed_at),
        "photos": [photo_dto(p) for p in report.photos],
        "version": report.version,
    }
    if staff:
        # Contact details are for the service team only (Figma: "Only the service team can see
        # your contact information").
        data["reporter"] = {"id": str(report.reporter.id), "displayName": report.reporter.display_name, "phone": report.reporter.phone}
        data["assignedTo"] = {"id": str(report.assigned_to.id), "displayName": report.assigned_to.display_name} if report.assigned_to else None
        # Algorithm stage 2: only verified, still-open reports are ranked. Computed on every read,
        # because the waiting-time factor grows with the clock.
        data["priority"] = None
        if report.status in SCORED_STATUSES and report.urgency and report.verified_at:
            data["priority"] = to_dto(*priority(
                urgency=report.urgency, verified_at=report.verified_at, now=utcnow(), waste_amount=report.waste_amount,
                category=report.category, missed_nearby=missed,
            ))
    if history:
        data["history"] = [
            {
                "type": e.event_type,
                "status": e.to_status,
                "message": e.public_message,
                **({"internalNote": e.internal_note} if staff else {}),
                "at": iso(e.created_at),
            }
            for e in report.events
        ]
    return data


def _missed_nearby():
    """Correlated count for the missed-collection-history factor: other missed-collection reports
    (not rejected) within MISSED_RADIUS_M metres of this one in the last 30 days."""
    other = aliased(Report)
    return (
        select(func.count())
        .select_from(other)
        .where(
            other.organization_id == Report.organization_id,
            other.id != Report.id,
            other.category == "MISSED_COLLECTION",
            other.status != "REJECTED",
            other.created_at > func.now() - MISSED_WINDOW,
            func.ST_DWithin(func.geography(other.location), func.geography(Report.location), MISSED_RADIUS_M),
        )
        .correlate(Report)
        .scalar_subquery()
    )


def _with_point(db: Session, query):
    """Rows of (report, latitude, longitude, missed-collection count nearby)."""
    return db.execute(query.add_columns(func.ST_Y(Report.location), func.ST_X(Report.location), _missed_nearby())).unique().all()


def create_report(db: Session, request: Request, auth: AuthContext, data: ReportIn) -> dict:
    assert_any_role(auth, ["RESIDENT"])
    now = utcnow()

    if data.captured_at > now + CAPTURED_AT_CLOCK_SKEW:
        raise field_error("capturedAt", "The report time is in the future. Check the phone's date and time.")
    if data.captured_at < now - CAPTURED_AT_MAX_AGE:
        raise field_error("capturedAt", "This report is more than 7 days old. Take a new photo and report again.")

    recent = db.scalar(
        select(func.count()).select_from(Report).where(Report.reporter_id == auth.user_id, Report.created_at > now - timedelta(hours=1))
    )
    if recent >= MAX_REPORTS_PER_HOUR:
        raise AppError(429, "RATE_LIMITED", "You have sent many reports in the last hour. Please wait a little and try again.")

    # Where: the GPS fix, or the registered home as a fallback.
    if data.location and data.use_home_location:
        raise field_error("location", "Send the GPS location or choose the home location, not both.")
    if data.location:
        latitude, longitude, accuracy, source = data.location.latitude, data.location.longitude, data.location.accuracy_m, "GPS"
    elif data.use_home_location:
        home = db.execute(
            select(func.ST_Y(CollectionLocation.location), func.ST_X(CollectionLocation.location)).where(
                CollectionLocation.resident_id == auth.user_id, CollectionLocation.active.is_(True)
            )
        ).first()
        if home is None:
            raise field_error("location", "You have no home location saved. Turn on GPS to report from where you are.")
        latitude, longitude, accuracy, source = home[0], home[1], None, "HOME"
    else:
        raise field_error("location", "Turn on location so we know where the problem is.")

    zone = find_zone(db, latitude, longitude, auth.organization_id)
    if zone is None:
        raise field_error("location", "This location is outside the area we serve.")

    photo_ids = list(dict.fromkeys(data.photo_ids))
    photos = []
    if photo_ids:
        photos = db.scalars(
            select(ReportPhoto)
            .where(ReportPhoto.id.in_(photo_ids), ReportPhoto.uploaded_by_id == auth.user_id, ReportPhoto.report_id.is_(None))
            .with_for_update()
        ).all()
        if len(photos) != len(photo_ids):
            raise field_error("photoIds", "A photo could not be found. Add the photo again.")

    report = Report(
        organization_id=auth.organization_id,
        service_area_id=zone.service_area_id,
        zone_id=zone.id,
        reporter_id=auth.user_id,
        category=data.category,
        description=data.description,
        waste_amount=data.waste_amount,
        location=point_sql(latitude, longitude),
        location_accuracy_m=accuracy,
        location_source=source,
        captured_at=data.captured_at,
        status="SUBMITTED",
    )
    db.add(report)
    db.flush()
    for photo in photos:
        photo.report_id = report.id
    db.add(ReportEvent(report_id=report.id, actor_id=auth.user_id, event_type="CREATED", to_status="SUBMITTED", public_message=PUBLIC_MESSAGE["SUBMITTED"]))
    write_audit(
        db, request, organization_id=auth.organization_id, actor_id=auth.user_id, action="report.created", entity_type="report",
        entity_id=report.id, changes={"category": report.category, "zone": zone.code, "photos": len(photos), "locationSource": source},
    )
    notify_staff(
        db, organization_id=auth.organization_id, service_area_id=zone.service_area_id, kind="NEW_REPORT", title="New report to check",
        body=f"R-{report.number:04d}: {CATEGORY_LABEL.get(report.category, report.category)} in zone {zone.code} "
             f"({(report.waste_amount or 'unknown').lower()} amount). {report.description or ''}".strip(),
        report_id=report.id, actor_id=auth.user_id,
    )
    db.commit()
    return get_report(db, auth, report.id)


def list_reports(
    db: Session, auth: AuthContext, *, status: str | None, open_only: bool, service_area_id: uuid.UUID | None, limit: int,
    by_priority: bool = False,
) -> list[dict]:
    """Staff: reports in their wards. Collectors: reports assigned to them. Residents: the reports they sent."""
    staff = has_any_role(auth, ["ADMIN", "SUPERVISOR"])
    query = select(Report).where(Report.organization_id == auth.organization_id).order_by(Report.created_at.desc()).limit(limit)
    if staff:
        scope = area_scope(auth, ["ADMIN", "SUPERVISOR"])
        if scope != "ALL":
            query = query.where(Report.service_area_id.in_(scope))
        if service_area_id:
            query = query.where(Report.service_area_id == service_area_id)
    elif has_any_role(auth, ["COLLECTOR"]):
        query = query.where(Report.assigned_to_id == auth.user_id)
    else:
        query = query.where(Report.reporter_id == auth.user_id)
    if status:
        query = query.where(Report.status == status)
    if open_only:
        query = query.where(Report.status.in_(OPEN_STATUSES))
    if by_priority:
        # The priority list (input to route planning): verified, open reports, highest score first.
        assert_any_role(auth, ["ADMIN", "SUPERVISOR"])
        query = query.where(Report.status.in_(SCORED_STATUSES))
    rows = _with_point(db, query)
    items = [_dto(r, lat, lng, staff=staff, missed=missed) for r, lat, lng, missed in rows]
    if staff:
        _add_routes(db, items, [r.id for r, *_ in rows])
    if by_priority:
        items.sort(key=lambda r: (-r["priority"]["score"], r["createdAt"]))
    return items


def get_report(db: Session, auth: AuthContext, report_id: uuid.UUID) -> dict:
    row = _with_point(db, select(Report).where(Report.id == report_id, Report.organization_id == auth.organization_id))
    if not row:
        raise not_found("Report not found.")
    report, lat, lng, missed = row[0]
    if not can_view(auth, report):
        raise not_found("Report not found.")  # do not reveal that someone else's report exists
    staff = has_role(auth, ["ADMIN", "SUPERVISOR"], report.service_area_id)
    data = _dto(report, lat, lng, staff=staff, history=True, missed=missed)
    if staff:
        _add_routes(db, [data], [report.id])
    return data


def _add_routes(db: Session, items: list[dict], ids: list[uuid.UUID]) -> None:
    """Staff view: the live collection route each report is on, if any."""
    from ..routing.service import route_of_reports  # routing imports this module, so import late

    routes = route_of_reports(db, ids)
    for item, report_id in zip(items, ids, strict=True):
        item["route"] = routes.get(report_id)



# ───────── Municipal verification and follow-up (proposal §5.3.1 steps 2 and 6; task T5 / V3) ─────────
#
#   SUBMITTED ──verify──▶ VERIFIED ──assign──▶ ASSIGNED ──close──▶ CLOSED
#       │                    │  └──────────────close──────────────────▲
#       └──reject──┬─────────┘                (reassign: ASSIGNED ──assign──▶ ASSIGNED)
#                  ▼
#               REJECTED
#
# Only an admin, or a supervisor of the report's ward, may act. Every step checks `expectedVersion`
# (someone else may have acted first), writes a history event the citizen can read, an optional
# staff-only note, and an audit event, all in one transaction.

ALLOWED_FROM = {
    "verify": ("SUBMITTED",),
    "reject": ("SUBMITTED", "VERIFIED"),
    "assign": ("VERIFIED", "ASSIGNED"),
    "close": ("VERIFIED", "ASSIGNED"),
}
NOT_ALLOWED_MESSAGE = {
    "verify": "Only a newly submitted report can be verified.",
    "reject": "Only a report that is not yet assigned or closed can be rejected.",
    "assign": "Verify the report before assigning a collector.",
    "close": "Verify the report before closing it.",
}


def _load_for_action(db: Session, auth: AuthContext, report_id: uuid.UUID, action: str, expected_version: int) -> Report:
    report = db.scalar(select(Report).where(Report.id == report_id, Report.organization_id == auth.organization_id))
    if report is None or not can_view(auth, report):
        raise not_found("Report not found.")
    if not has_role(auth, ["ADMIN", "SUPERVISOR"], report.service_area_id):
        raise forbidden("Only the municipality can change this report.")
    if report.version != expected_version:
        raise conflict("This report was changed by someone else. Reload and try again.", "VERSION_CONFLICT")
    if report.status not in ALLOWED_FROM[action]:
        raise conflict(NOT_ALLOWED_MESSAGE[action], "INVALID_STATUS")
    return report


def _apply(
    db: Session, request: Request, auth: AuthContext, report: Report, *, action: str, to_status: str, values: dict,
    public_message: str, internal_note: str | None, audit: dict,
) -> dict:
    from_status = report.status
    result = db.execute(
        update(Report)
        .where(Report.id == report.id, Report.version == report.version)
        .values(status=to_status, version=Report.version + 1, updated_at=func.now(), **values)
    )
    if result.rowcount != 1:
        db.rollback()
        raise conflict("This report was changed by someone else. Reload and try again.", "VERSION_CONFLICT")
    db.add(
        ReportEvent(
            report_id=report.id, actor_id=auth.user_id, event_type=action.upper(), from_status=from_status, to_status=to_status,
            public_message=public_message, internal_note=internal_note or None,
        )
    )
    notify_report(db, report, action.upper(), public_message)
    write_audit(
        db, request, organization_id=auth.organization_id, actor_id=auth.user_id, action=f"report.{action}", entity_type="report",
        entity_id=report.id, changes={"from": from_status, "to": to_status, **audit},
    )
    db.commit()
    db.expire_all()
    return get_report(db, auth, report.id)


def verify_report(db: Session, request: Request, auth: AuthContext, report_id: uuid.UUID, data: VerifyIn) -> dict:
    report = _load_for_action(db, auth, report_id, "verify", data.expected_version)
    return _apply(
        db, request, auth, report, action="verify", to_status="VERIFIED",
        values={"urgency": data.urgency, "verified_at": func.now(), "verified_by_id": auth.user_id},
        public_message="Checked and accepted by the municipality. It will be added to a collection route.",
        internal_note=data.internal_note, audit={"urgency": data.urgency},
    )


def reject_report(db: Session, request: Request, auth: AuthContext, report_id: uuid.UUID, data: RejectIn) -> dict:
    report = _load_for_action(db, auth, report_id, "reject", data.expected_version)
    return _apply(
        db, request, auth, report, action="reject", to_status="REJECTED", values={"closed_at": func.now()},
        public_message=f"Not accepted: {data.reason}", internal_note=data.internal_note, audit={},
    )


def assign_report(db: Session, request: Request, auth: AuthContext, report_id: uuid.UUID, data: AssignIn) -> dict:
    report = _load_for_action(db, auth, report_id, "assign", data.expected_version)
    # The collector must be active and work in this ward (or organization-wide).
    collector = db.scalar(
        select(User).where(
            User.id == data.collector_id,
            User.organization_id == auth.organization_id,
            User.status == "ACTIVE",
            exists().where(
                RoleAssignment.user_id == User.id,
                RoleAssignment.role == "COLLECTOR",
                or_(RoleAssignment.service_area_id.is_(None), RoleAssignment.service_area_id == report.service_area_id),
            ),
        )
    )
    if collector is None:
        raise field_error("collectorId", "Choose an active collector who works in this ward.")
    if report.assigned_to_id == collector.id:
        raise conflict(f"{collector.display_name} is already assigned.", "NO_CHANGE")
    notify_user(db, organization_id=report.organization_id, user_id=collector.id, kind="REPORT_ASSIGNED_TO_YOU",
                title=f"Report R-{report.number:04d} assigned to you",
                body=f"{CATEGORY_LABEL.get(report.category, report.category)}: {report.description or 'no description'}"
                     + (f" Note: {data.internal_note}" if data.internal_note else ""),
                report_id=report.id)
    return _apply(
        db, request, auth, report, action="assign", to_status="ASSIGNED", values={"assigned_to_id": collector.id},
        public_message="A collection team has been assigned.", internal_note=data.internal_note,
        audit={"collector": str(collector.id), "previous": str(report.assigned_to_id) if report.assigned_to_id else None},
    )


def close_report(db: Session, request: Request, auth: AuthContext, report_id: uuid.UUID, data: CloseIn) -> dict:
    report = _load_for_action(db, auth, report_id, "close", data.expected_version)
    return _apply(
        db, request, auth, report, action="close", to_status="CLOSED", values={"closed_at": func.now()},
        public_message=f"Resolved: {data.resolution}", internal_note=data.internal_note, audit={},
    )
