import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy.orm import Session

from ...db import get_db
from ...lib.authz import CurrentUser, assert_any_role
from . import service
from .schemas import CreateUserIn, RoleCode, SetPasswordIn, UpdateAccessIn, UserStatus, VersionIn

router = APIRouter()
Db = Annotated[Session, Depends(get_db)]


@router.get("/users")
def list_users(
    auth: CurrentUser,
    db: Db,
    q: Annotated[str | None, Query(max_length=100)] = None,
    role: RoleCode | None = None,
    status: UserStatus | None = None,
    service_area_id: Annotated[uuid.UUID | None, Query(alias="serviceAreaId")] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 25,
    cursor: uuid.UUID | None = None,
):
    """Admins: everyone. Supervisors: people in their own wards."""
    assert_any_role(auth, ["ADMIN", "SUPERVISOR"])
    return service.list_users(
        db,
        auth,
        q=q.strip() if q and q.strip() else None,
        role=role,
        status=status,
        service_area_id=service_area_id,
        limit=limit,
        cursor=cursor,
    )


@router.patch("/users/{user_id}/access")
def update_access(user_id: uuid.UUID, body: UpdateAccessIn, request: Request, auth: CurrentUser, db: Db):
    assert_any_role(auth, ["ADMIN"])
    user, truck_note = service.update_access(db, request, auth, user_id, body)
    return {"user": user, "truckNote": truck_note}


@router.post("/users/{user_id}/suspend")
def suspend(user_id: uuid.UUID, body: VersionIn, request: Request, auth: CurrentUser, db: Db):
    assert_any_role(auth, ["ADMIN"])
    return {"user": service.set_status(db, request, auth, user_id, body.expected_version, "SUSPENDED")}


@router.post("/users/{user_id}/reactivate")
def reactivate(user_id: uuid.UUID, body: VersionIn, request: Request, auth: CurrentUser, db: Db):
    assert_any_role(auth, ["ADMIN"])
    return {"user": service.set_status(db, request, auth, user_id, body.expected_version, "ACTIVE")}


@router.post("/users", status_code=201)
def create_user(body: CreateUserIn, request: Request, auth: CurrentUser, db: Db):
    """Create an account of any role with a starting password; it can sign in at once."""
    assert_any_role(auth, ["ADMIN"])
    return {"user": service.create_user(db, request, auth, body)}


@router.post("/users/{user_id}/password")
def set_password(user_id: uuid.UUID, body: SetPasswordIn, request: Request, auth: CurrentUser, db: Db):
    """Give someone a new password (signs them out everywhere)."""
    assert_any_role(auth, ["ADMIN"])
    return {"user": service.set_password(db, request, auth, user_id, body)}
