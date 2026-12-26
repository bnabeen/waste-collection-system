"""Pickup schedules per zone (task T17; proposal §5.1.3: citizens "view the waste-collection schedule
for their area", the municipality "manages schedules"; sysem-design.md §5.3, §13.1).

A schedule is a rule, not a list of stored tasks: every week on some weekdays, or once on a date, in a
time window, for one kind of waste. Pickup dates are worked out from the rules when asked (the next
`days` days, in Kathmandu time), minus dates staff cancelled. Two active schedules of the same zone may
not share a date with overlapping windows (FR-COL-04). Residents of the zone get an in-app notification
when a schedule is added, changed or stopped, or a date is cancelled or put back (§6 "Schedule changes
after publication"), and a reminder the evening before each pickup (`send_due_reminders`).
"""

import uuid
from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from fastapi import Request
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from ...errors import AppError, field_error, forbidden, not_found
from ...lib.audit import write_audit
from ...lib.authz import AuthContext, area_scope, has_role
from ...lib.request_info import iso
from ...models import CollectionLocation, PickupCancellation, PickupReminder, PickupSchedule, User, Zone
from ..notifications.service import notify_user
from .schemas import CancellationIn, ScheduleIn, SchedulePatch

KATHMANDU = ZoneInfo("Asia/Kathmandu")
STAFF = ["ADMIN", "SUPERVISOR"]
WASTE_LABEL = {"MIXED": "Mixed waste", "ORGANIC": "Organic (kitchen) waste", "RECYCLABLE": "Dry waste and recyclables"}
DAY_SHORT = {1: "Mon", 2: "Tue", 3: "Wed", 4: "Thu", 5: "Fri", 6: "Sat", 7: "Sun"}
MAX_DAYS = 62
REMINDER_TIME = time(18, 0)  # the evening before the pickup (team assumption)


def today() -> date:
    return datetime.now(KATHMANDU).date()


def time_label(t: time) -> str:
    """7 AM, 7:30 AM, 12 PM."""
    hour = t.hour % 12 or 12
    suffix = "AM" if t.hour < 12 else "PM"
    return f"{hour} {suffix}" if t.minute == 0 else f"{hour}:{t.minute:02d} {suffix}"


def window_label(start: time, end: time) -> str:
    a, b = time_label(start), time_label(end)
    if a[-2:] == b[-2:]:
        a = a[:-3]
    return f"{a}–{b}"


def date_label(d: date) -> str:
    return f"{DAY_SHORT[d.isoweekday()]} {d.day} {d.strftime('%b')}"


def days_label(days: list[int]) -> str:
    names = [DAY_SHORT[d] for d in sorted(days)]
    if len(names) == 7:
        return "Every day"
    return "Every " + (names[0] if len(names) == 1 else ", ".join(names[:-1]) + " and " + names[-1])


def summary(s: PickupSchedule) -> str:
    when = date_label(s.starts_on) if s.kind == "ONE_OFF" else days_label(s.weekdays)
    return f"{when}, {window_label(s.window_start, s.window_end)}"


def occurs_on(s: PickupSchedule, d: date) -> bool:
    if d < s.starts_on or (s.ends_on is not None and d > s.ends_on):
        return False
    return s.kind == "ONE_OFF" or d.isoweekday() in s.weekdays


def next_pickup(s: PickupSchedule, start: date, horizon: int = 400) -> date | None:
    cancelled = {c.service_date for c in s.cancellations}
    first = max(start, s.starts_on)
    for i in range(horizon):
        d = first + timedelta(days=i)
        if s.ends_on is not None and d > s.ends_on:
            return None
        if occurs_on(s, d) and d not in cancelled:
            return d
    return None


def clashes(a: PickupSchedule, b: PickupSchedule) -> date | None:
    """A date both schedules run on with overlapping time windows, if there is one."""
    if not (a.window_start < b.window_end and b.window_start < a.window_end):
        return None
    start = max(a.starts_on, b.starts_on)
    ends = [e for e in (a.ends_on, b.ends_on) if e is not None]
    end = min(ends) if ends else start + timedelta(days=6)
    for i in range(min((end - start).days + 1, 7)):
        d = start + timedelta(days=i)
        if occurs_on(a, d) and occurs_on(b, d):
            return d
    return None


def _area(zone: Zone) -> dict:
    return {"id": str(zone.service_area.id), "code": zone.service_area.code, "name": zone.service_area.name}


def _dto(s: PickupSchedule) -> dict:
    now = today()
    return {
        "id": str(s.id),
        "zone": {"id": str(s.zone.id), "code": s.zone.code, "name": s.zone.name},
        "serviceArea": _area(s.zone),
        "wasteType": s.waste_type,
        "wasteLabel": WASTE_LABEL[s.waste_type],
        "kind": s.kind,
        "weekdays": sorted(s.weekdays),
        "startsOn": s.starts_on.isoformat(),
        "endsOn": s.ends_on.isoformat() if s.ends_on else None,
        "windowStart": s.window_start.strftime("%H:%M"),
        "windowEnd": s.window_end.strftime("%H:%M"),
        "windowLabel": window_label(s.window_start, s.window_end),
        "summary": summary(s),
        "note": s.note,
        "active": s.active,
        "nextPickup": (n.isoformat() if (n := next_pickup(s, now)) else None) if s.active else None,
        "cancellations": [{"date": c.service_date.isoformat(), "reason": c.reason} for c in s.cancellations if c.service_date >= now],
        "version": s.version,
        "createdAt": iso(s.created_at),
    }


def _occurrences(schedules: list[PickupSchedule], start: date, days: int) -> list[dict]:
    out = []
    for i in range(days):
        d = start + timedelta(days=i)
        for s in schedules:
            if not occurs_on(s, d):
                continue
            cancel = next((c for c in s.cancellations if c.service_date == d), None)
            out.append({
                "date": d.isoformat(),
                "dateLabel": date_label(d),
                "scheduleId": str(s.id),
                "zone": {"id": str(s.zone.id), "code": s.zone.code, "name": s.zone.name},
                "serviceArea": _area(s.zone),
                "wasteType": s.waste_type,
                "wasteLabel": WASTE_LABEL[s.waste_type],
                "windowStart": s.window_start.strftime("%H:%M"),
                "windowEnd": s.window_end.strftime("%H:%M"),
                "windowLabel": window_label(s.window_start, s.window_end),
                "note": s.note,
                "cancelled": cancel is not None,
                "cancelReason": cancel.reason if cancel else None,
            })
    out.sort(key=lambda o: (o["date"], o["windowStart"], o["zone"]["code"]))
    return out


def _scoped(db: Session, auth: AuthContext, service_area_id: uuid.UUID | None, zone_id: uuid.UUID | None, include_inactive: bool):
    query = select(PickupSchedule).join(Zone, Zone.id == PickupSchedule.zone_id).where(PickupSchedule.organization_id == auth.organization_id)
    scope = area_scope(auth, STAFF)
    if scope != "ALL":
        query = query.where(Zone.service_area_id.in_(scope))
    if service_area_id:
        query = query.where(Zone.service_area_id == service_area_id)
    if zone_id:
        query = query.where(PickupSchedule.zone_id == zone_id)
    if not include_inactive:
        query = query.where(PickupSchedule.active.is_(True), Zone.active.is_(True))
    return list(db.scalars(query.order_by(Zone.code, PickupSchedule.window_start)).unique().all())


def list_schedules(db: Session, auth: AuthContext, service_area_id, zone_id, include_inactive: bool) -> list[dict]:
    return [_dto(s) for s in _scoped(db, auth, service_area_id, zone_id, include_inactive)]


def calendar(db: Session, auth: AuthContext, service_area_id, start: date | None, days: int) -> dict:
    start = start or today()
    days = max(1, min(days, MAX_DAYS))
    return {"from": start.isoformat(), "days": days, "items": _occurrences(_scoped(db, auth, service_area_id, None, False), start, days)}


def my_schedule(db: Session, auth: AuthContext, days: int) -> dict:
    """The signed-in resident's zone, its schedules and the coming pickup dates."""
    location = db.scalar(
        select(CollectionLocation).where(CollectionLocation.resident_id == auth.user_id, CollectionLocation.active.is_(True))
        .order_by(CollectionLocation.created_at.desc()).limit(1)
    )
    zone = db.get(Zone, location.zone_id) if location and location.zone_id else None
    if zone is None or not zone.active:
        return {"zone": None, "serviceArea": None, "schedules": [], "upcoming": []}
    schedules = list(db.scalars(select(PickupSchedule).where(PickupSchedule.zone_id == zone.id, PickupSchedule.active.is_(True))).unique().all())
    days = max(1, min(days, MAX_DAYS))
    return {
        "zone": {"id": str(zone.id), "code": zone.code, "name": zone.name},
        "serviceArea": _area(zone),
        "schedules": [_dto(s) for s in sorted(schedules, key=lambda s: s.window_start)],
        "upcoming": _occurrences(schedules, today(), days),
    }


def _get(db: Session, auth: AuthContext, schedule_id: uuid.UUID) -> PickupSchedule:
    s = db.scalar(select(PickupSchedule).where(PickupSchedule.id == schedule_id, PickupSchedule.organization_id == auth.organization_id))
    if s is None or not has_role(auth, STAFF, s.zone.service_area_id):
        raise not_found("Schedule not found.")
    return s


def _check(db: Session, s: PickupSchedule, creating: bool) -> None:
    if s.window_end <= s.window_start:
        raise field_error("windowEnd", "The end time must be after the start time.")
    if s.kind == "WEEKLY" and not s.weekdays:
        raise field_error("weekdays", "Choose at least one day of the week.")
    if s.ends_on is not None and s.ends_on < s.starts_on:
        raise field_error("endsOn", "The last day cannot be before the first day.")
    if creating and s.starts_on < today():
        raise field_error("startsOn", "Choose today or a later date.")
    if not s.active:
        return
    others = db.scalars(select(PickupSchedule).where(PickupSchedule.zone_id == s.zone_id, PickupSchedule.active.is_(True), PickupSchedule.id != s.id)).unique().all()
    for o in others:
        d = clashes(s, o)
        if d:
            raise AppError(409, "SCHEDULE_CLASH",
                           f"This overlaps the {WASTE_LABEL[o.waste_type].lower()} pickup in zone {o.zone.code} ({summary(o)}), for example on {date_label(d)}.",
                           [{"field": "windowStart", "message": "Another pickup in this zone is at the same time."}])


def _residents_of_zone(db: Session, zone_id: uuid.UUID) -> list[uuid.UUID]:
    return list(db.scalars(
        select(CollectionLocation.resident_id).join(User, User.id == CollectionLocation.resident_id)
        .where(CollectionLocation.zone_id == zone_id, CollectionLocation.active.is_(True), User.status == "ACTIVE").distinct()
    ).all())


def _tell_residents(db: Session, s: PickupSchedule, kind: str, title: str, body: str) -> None:
    for user_id in _residents_of_zone(db, s.zone_id):
        notify_user(db, organization_id=s.organization_id, user_id=user_id, kind=kind, title=title, body=body)


def create_schedule(db: Session, request: Request, auth: AuthContext, data: ScheduleIn) -> dict:
    zone = db.scalar(select(Zone).where(Zone.id == data.zone_id, Zone.organization_id == auth.organization_id, Zone.active.is_(True)))
    if zone is None:
        raise field_error("zoneId", "Choose an active zone.")
    if not has_role(auth, STAFF, zone.service_area_id):
        raise forbidden("You can only set pickup days for zones in your own wards.")
    one_off = data.kind == "ONE_OFF"
    s = PickupSchedule(
        organization_id=auth.organization_id, zone_id=zone.id, zone=zone, waste_type=data.waste_type, kind=data.kind,
        weekdays=[] if one_off else sorted(set(data.weekdays)), starts_on=data.starts_on,
        ends_on=data.starts_on if one_off else data.ends_on, window_start=data.window_start, window_end=data.window_end,
        note=(data.note or "").strip() or None, active=True, created_by=auth.user_id, cancellations=[],
    )
    _check(db, s, creating=True)
    db.add(s)
    db.flush()
    if one_off:
        _tell_residents(db, s, "PICKUP_ADDED", f"Extra pickup on {date_label(s.starts_on)}",
                        f"{WASTE_LABEL[s.waste_type]}, {window_label(s.window_start, s.window_end)}. Please have your waste ready.")
    else:
        _tell_residents(db, s, "PICKUP_ADDED", "Pickup days for your area",
                        f"{WASTE_LABEL[s.waste_type]}: {summary(s)}, from {date_label(s.starts_on)}.")
    write_audit(db, request, organization_id=auth.organization_id, actor_id=auth.user_id, action="schedule.created", entity_type="pickup_schedule",
                entity_id=s.id, changes={"zone": zone.code, "summary": summary(s), "wasteType": s.waste_type})
    db.commit()
    db.refresh(s)
    return _dto(s)


def update_schedule(db: Session, request: Request, auth: AuthContext, schedule_id: uuid.UUID, data: SchedulePatch) -> dict:
    s = _get(db, auth, schedule_id)
    if s.version != data.expected_version:
        raise AppError(409, "VERSION_CONFLICT", "Someone else changed this schedule. Reload and try again.")
    before = summary(s), s.active, s.waste_type
    if data.waste_type is not None:
        s.waste_type = data.waste_type
    if data.weekdays is not None and s.kind == "WEEKLY":
        s.weekdays = sorted(set(data.weekdays))
    if data.starts_on is not None:
        s.starts_on = data.starts_on
        if s.kind == "ONE_OFF":
            s.ends_on = data.starts_on
    if s.kind == "WEEKLY":
        if data.clear_ends_on:
            s.ends_on = None
        elif data.ends_on is not None:
            s.ends_on = data.ends_on
    if data.window_start is not None:
        s.window_start = data.window_start
    if data.window_end is not None:
        s.window_end = data.window_end
    if data.note is not None:
        s.note = data.note.strip() or None
    if data.active is not None:
        s.active = data.active
    _check(db, s, creating=False)
    s.version += 1
    after = summary(s), s.active, s.waste_type
    if before[1] and not s.active:
        _tell_residents(db, s, "PICKUP_CHANGED", "Pickup schedule stopped",
                        f"{WASTE_LABEL[s.waste_type]} pickups ({before[0]}) have stopped. Check the app for your other pickup days.")
    elif s.active and after != before:
        _tell_residents(db, s, "PICKUP_CHANGED", "Pickup days changed", f"{WASTE_LABEL[s.waste_type]}: now {after[0]} (was {before[0]}).")
    write_audit(db, request, organization_id=auth.organization_id, actor_id=auth.user_id, action="schedule.updated", entity_type="pickup_schedule",
                entity_id=s.id, changes={"before": before[0], "after": after[0], "active": s.active})
    db.commit()
    db.refresh(s)
    return _dto(s)


def cancel_date(db: Session, request: Request, auth: AuthContext, schedule_id: uuid.UUID, data: CancellationIn) -> dict:
    s = _get(db, auth, schedule_id)
    if not s.active:
        raise AppError(409, "SCHEDULE_STOPPED", "This schedule is stopped.")
    if data.date < today():
        raise field_error("date", "Choose today or a later date.")
    if not occurs_on(s, data.date):
        raise field_error("date", f"There is no pickup on {date_label(data.date)} in this schedule.")
    if any(c.service_date == data.date for c in s.cancellations):
        raise AppError(409, "ALREADY_CANCELLED", f"The pickup on {date_label(data.date)} is already cancelled.")
    s.cancellations.append(PickupCancellation(service_date=data.date, reason=data.reason, created_by=auth.user_id))
    s.version += 1
    _tell_residents(db, s, "PICKUP_CANCELLED", f"No pickup on {date_label(data.date)}",
                    f"{WASTE_LABEL[s.waste_type]} pickup ({window_label(s.window_start, s.window_end)}) is cancelled: {data.reason}"
                    + (f" Next pickup: {date_label(n)}." if (n := next_pickup(s, data.date)) else ""))
    write_audit(db, request, organization_id=auth.organization_id, actor_id=auth.user_id, action="schedule.date_cancelled", entity_type="pickup_schedule",
                entity_id=s.id, changes={"date": data.date.isoformat(), "reason": data.reason})
    db.commit()
    db.refresh(s)
    return _dto(s)


def restore_date(db: Session, request: Request, auth: AuthContext, schedule_id: uuid.UUID, service_date: date) -> dict:
    s = _get(db, auth, schedule_id)
    cancel = next((c for c in s.cancellations if c.service_date == service_date), None)
    if cancel is None:
        raise not_found("That date is not cancelled.")
    s.cancellations.remove(cancel)
    s.version += 1
    if s.active and service_date >= today():
        _tell_residents(db, s, "PICKUP_CHANGED", f"Pickup on {date_label(service_date)} is back on",
                        f"{WASTE_LABEL[s.waste_type]}, {window_label(s.window_start, s.window_end)} as usual.")
    write_audit(db, request, organization_id=auth.organization_id, actor_id=auth.user_id, action="schedule.date_restored", entity_type="pickup_schedule",
                entity_id=s.id, changes={"date": service_date.isoformat()})
    db.commit()
    db.refresh(s)
    return _dto(s)


# ───────── Reminder before the pickup (proposal §5.1.3: "notify citizens before the scheduled collection period") ─────────


def send_due_reminders(db: Session, now: datetime | None = None) -> int:
    """Remind the residents of each zone about its next pickup, from 6 PM the evening before until the pickup
    window opens. Called every minute by the background worker; each pickup date is reminded once, also when
    several API processes run (`pickup_reminders` is unique per schedule and date). Returns how many dates were handled."""
    now = (now or datetime.now(KATHMANDU)).astimezone(KATHMANDU)
    dates = [now.date()] + ([now.date() + timedelta(days=1)] if now.time() >= REMINDER_TIME else [])
    schedules = db.scalars(select(PickupSchedule).join(Zone, Zone.id == PickupSchedule.zone_id)
                           .where(PickupSchedule.active.is_(True), Zone.active.is_(True))).unique().all()
    handled = 0
    for s in schedules:
        for d in dates:
            if not occurs_on(s, d) or any(c.service_date == d for c in s.cancellations):
                continue
            if d == now.date() and now.time() >= s.window_start:
                continue
            claimed = db.scalar(insert(PickupReminder).values(id=uuid.uuid4(), schedule_id=s.id, service_date=d)
                                .on_conflict_do_nothing().returning(PickupReminder.id))
            if claimed is None:
                continue
            day = "today" if d == now.date() else "tomorrow"
            _tell_residents(db, s, "PICKUP_REMINDER", f"Pickup {day}, {window_label(s.window_start, s.window_end)}",
                            f"{WASTE_LABEL[s.waste_type]} is collected {day} ({date_label(d)}). Please have your waste ready." + (f" {s.note}" if s.note else ""))
            handled += 1
    db.commit()
    return handled
