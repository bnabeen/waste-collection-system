import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from ...db import get_db
from ...lib.authz import CurrentUser
from . import push, service
from .schemas import PushTokenIn

router = APIRouter()
Db = Annotated[Session, Depends(get_db)]


@router.get("/notifications")
def list_notifications(auth: CurrentUser, db: Db, limit: Annotated[int, Query(ge=1, le=100)] = 50):
    """The signed-in person's notifications, newest first, with how many are unread."""
    return service.list_mine(db, auth, limit)


@router.put("/me/push-token", status_code=204)
def save_push_token(body: PushTokenIn, auth: CurrentUser, db: Db):
    """Mobile app: this phone's Firebase token, for push alerts while the app is closed. It stops with the session."""
    push.save_token(db, auth, body.token, body.platform)


@router.post("/notifications/read-all")
def read_all(auth: CurrentUser, db: Db):
    return service.mark_all_read(db, auth)


@router.post("/notifications/{notification_id}/read")
def read_one(notification_id: uuid.UUID, auth: CurrentUser, db: Db):
    return service.mark_read(db, auth, notification_id)
