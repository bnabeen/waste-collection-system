import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from ...db import get_db
from ...lib.authz import CurrentUser
from . import service

router = APIRouter()
Db = Annotated[Session, Depends(get_db)]


@router.get("/notifications")
def list_notifications(auth: CurrentUser, db: Db, limit: Annotated[int, Query(ge=1, le=100)] = 50):
    """The signed-in person's notifications, newest first, with how many are unread."""
    return service.list_mine(db, auth, limit)


@router.post("/notifications/read-all")
def read_all(auth: CurrentUser, db: Db):
    return service.mark_all_read(db, auth)


@router.post("/notifications/{notification_id}/read")
def read_one(notification_id: uuid.UUID, auth: CurrentUser, db: Db):
    return service.mark_read(db, auth, notification_id)
