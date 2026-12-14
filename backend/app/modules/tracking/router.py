import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from ...db import get_db
from ...lib.authz import CurrentUser
from . import service
from .schemas import PositionsIn

router = APIRouter()
Db = Annotated[Session, Depends(get_db)]


@router.post("/tracking/positions")
def send_positions(body: PositionsIn, auth: CurrentUser, db: Db):
    """Collector: a batch of GPS readings. Each is stored and checked by the accuracy filter."""
    return service.record_positions(db, auth, body)


@router.get("/tracking/live")
def live(auth: CurrentUser, db: Db):
    """Admin/supervisor: each collector's newest accepted position from the last 10 minutes."""
    return {"items": service.live_vehicles(db, auth)}


@router.get("/tracking/collectors/{collector_id}/positions")
def track(collector_id: uuid.UUID, auth: CurrentUser, db: Db, hours: Annotated[int, Query(ge=1, le=72)] = 12):
    """Admin/supervisor: every reading of one collector with the filter's verdict (raw vs filtered)."""
    return service.collector_track(db, auth, collector_id, hours)


@router.get("/tracking/my-vehicles")
def my_vehicles(auth: CurrentUser, db: Db):
    """Resident: vehicles serving their ward that are sharing now, nearest first, with a rough ETA."""
    return service.vehicles_for_resident(db, auth)
