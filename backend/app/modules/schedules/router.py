import uuid
from datetime import date
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy.orm import Session

from ...db import get_db
from ...lib.authz import CurrentUser, assert_any_role
from . import service
from .schemas import CancellationIn, ScheduleIn, SchedulePatch

router = APIRouter()
Db = Annotated[Session, Depends(get_db)]
STAFF = ["ADMIN", "SUPERVISOR"]


@router.get("/schedules")
def list_schedules(
    auth: CurrentUser,
    db: Db,
    service_area_id: Annotated[uuid.UUID | None, Query(alias="serviceAreaId")] = None,
    zone_id: Annotated[uuid.UUID | None, Query(alias="zoneId")] = None,
    include_inactive: Annotated[bool, Query(alias="includeInactive")] = False,
):
    """Pickup schedules of the wards you work on."""
    assert_any_role(auth, STAFF)
    return {"items": service.list_schedules(db, auth, service_area_id, zone_id, include_inactive)}


@router.get("/schedules/calendar")
def calendar(
    auth: CurrentUser,
    db: Db,
    service_area_id: Annotated[uuid.UUID | None, Query(alias="serviceAreaId")] = None,
    start: Annotated[date | None, Query(alias="from")] = None,
    days: Annotated[int, Query(ge=1, le=62)] = 14,
):
    """Every pickup date in the next `days` days (Kathmandu dates), cancelled ones marked."""
    assert_any_role(auth, STAFF)
    return service.calendar(db, auth, service_area_id, start, days)


@router.post("/schedules", status_code=201)
def create_schedule(body: ScheduleIn, request: Request, auth: CurrentUser, db: Db):
    assert_any_role(auth, STAFF)
    return {"schedule": service.create_schedule(db, request, auth, body)}


@router.patch("/schedules/{schedule_id}")
def update_schedule(schedule_id: uuid.UUID, body: SchedulePatch, request: Request, auth: CurrentUser, db: Db):
    assert_any_role(auth, STAFF)
    return {"schedule": service.update_schedule(db, request, auth, schedule_id, body)}


@router.post("/schedules/{schedule_id}/cancellations", status_code=201)
def cancel_date(schedule_id: uuid.UUID, body: CancellationIn, request: Request, auth: CurrentUser, db: Db):
    assert_any_role(auth, STAFF)
    return {"schedule": service.cancel_date(db, request, auth, schedule_id, body)}


@router.delete("/schedules/{schedule_id}/cancellations/{service_date}")
def restore_date(schedule_id: uuid.UUID, service_date: date, request: Request, auth: CurrentUser, db: Db):
    assert_any_role(auth, STAFF)
    return {"schedule": service.restore_date(db, request, auth, schedule_id, service_date)}


@router.get("/me/schedule")
def my_schedule(auth: CurrentUser, db: Db, days: Annotated[int, Query(ge=1, le=62)] = 14):
    """The signed-in resident's zone, its pickup schedules and the coming pickup dates."""
    return service.my_schedule(db, auth, days)
