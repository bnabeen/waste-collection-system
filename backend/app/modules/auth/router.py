from typing import Annotated

from fastapi import APIRouter, Depends, Path, Request, Response
from sqlalchemy.orm import Session

from ...db import get_db
from ...lib.authz import CurrentUser
from ...lib.rate_limit import RateLimit
from ...models import User
from ..users.dto import to_user_dto
from . import invitations
from .schemas import AcceptInvitationIn, LoginIn, RegisterIn
from .service import record_login, register_resident, verify_credentials
from .session import end_session, start_session

router = APIRouter()
Db = Annotated[Session, Depends(get_db)]
InvitationToken = Annotated[str, Path(min_length=20, max_length=100)]


@router.post("/auth/login", dependencies=[Depends(RateLimit(limit=10, window_seconds=15 * 60))])
def login(body: LoginIn, request: Request, response: Response, db: Db):
    user = verify_credentials(db, body.identifier, body.password)
    session = start_session(db, request, response, user.id, body.client)
    record_login(db, request, user)
    db.commit()
    return {"user": to_user_dto(user), "session": session}


@router.post("/auth/register", status_code=201, dependencies=[Depends(RateLimit(limit=20, window_seconds=60 * 60))])
def register(body: RegisterIn, request: Request, response: Response, db: Db):
    """Resident self-registration from the mobile app."""
    user = register_resident(db, request, body)
    session = start_session(db, request, response, user.id, body.client)
    db.commit()
    return {"user": to_user_dto(user), "session": session}


@router.post("/auth/logout", status_code=204)
def logout(request: Request, db: Db):
    response = Response(status_code=204)
    end_session(db, request, response)
    return response


@router.get("/me")
def me(auth: CurrentUser, db: Db):
    return {"user": to_user_dto(db.get_one(User, auth.user_id))}


@router.get("/invitations/{token}")
def describe_invitation(token: InvitationToken, db: Db):
    return {"invitation": invitations.describe_invitation(db, token)}


@router.post("/invitations/{token}/accept")
def accept_invitation(token: InvitationToken, body: AcceptInvitationIn, request: Request, db: Db):
    return {"user": invitations.accept_invitation(db, request, token, body)}
