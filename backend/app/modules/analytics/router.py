import uuid
from datetime import date
from typing import Annotated

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from ...db import get_db
from ...lib.authz import CurrentUser
from . import service

router = APIRouter()
Db = Annotated[Session, Depends(get_db)]


@router.get("/analytics/summary")
def summary(
    auth: CurrentUser, db: Db,
    start: Annotated[date | None, Query(alias="from")] = None,
    end: Annotated[date | None, Query(alias="to")] = None,
    service_area_id: Annotated[uuid.UUID | None, Query(alias="serviceAreaId")] = None,
):
    """Admin/supervisor: collection, report, route and vehicle statistics of their wards for a period
    (Kathmandu dates, both included; default the last 30 days)."""
    return service.summary(db, auth, start, end, service_area_id)
