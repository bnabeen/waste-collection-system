import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from ...db import get_db
from ...lib.authz import CurrentUser
import logging

from ..routing import service as routing
from . import service

log = logging.getLogger("safairoute.tracking")
from .schemas import PositionsIn

router = APIRouter()
Db = Annotated[Session, Depends(get_db)]


@router.post("/tracking/positions")
def send_positions(body: PositionsIn, auth: CurrentUser, db: Db):
    """Collector: a batch of GPS readings. Each is stored and checked by the accuracy filter.
    Afterwards the driver's live route is checked for a significant delay (stage 5)."""
    result = service.record_positions(db, auth, body)
    if result["accepted"]:
        try:
            routing.check_delay(db, auth.user_id)
        except Exception:  # a failed re-plan must never lose the GPS readings already saved
            db.rollback()
            log.exception("Delay check failed")
    return result


@router.get("/tracking/live")
def live(auth: CurrentUser, db: Db):
    """Admin/supervisor: each collector's newest accepted position from the last 10 minutes."""
    return {"items": service.live_vehicles(db, auth)}


@router.get("/tracking/collectors/{collector_id}/positions")
def track(collector_id: uuid.UUID, auth: CurrentUser, db: Db, hours: Annotated[int, Query(ge=1, le=72)] = 12):
    """Admin/supervisor: every reading of one collector with the filter's verdict (raw vs filtered)."""
    return service.collector_track(db, auth, collector_id, hours)


@router.get("/tracking/collectors/{collector_id}/road-path")
def road_path(collector_id: uuid.UUID, auth: CurrentUser, db: Db, hours: Annotated[int, Query(ge=1, le=72)] = 12):
    """Admin/supervisor: the kept readings snapped to the roads they were driven on (OSRM map matching)."""
    return service.collector_road_path(db, auth, collector_id, hours)


@router.get("/tracking/my-vehicles")
def my_vehicles(auth: CurrentUser, db: Db):
    """Resident: vehicles serving their ward that are sharing now, nearest first, with a rough ETA."""
    return service.vehicles_for_resident(db, auth)
