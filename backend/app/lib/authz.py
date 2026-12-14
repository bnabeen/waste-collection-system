"""Who is signed in, and what they may do.

Roles are RESIDENT, COLLECTOR, SUPERVISOR and ADMIN. Each role is held either organization-wide
(`service_area_id` is None) or in one ward.
"""

import uuid
from dataclasses import dataclass
from typing import Annotated, Literal

from fastapi import Depends, Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import get_db
from ..errors import forbidden, unauthenticated
from ..models import Session as SessionRow
from .request_info import utcnow
from .security import hash_token

Role = Literal["RESIDENT", "COLLECTOR", "SUPERVISOR", "ADMIN"]
SESSION_COOKIE = "sw_session"


@dataclass(frozen=True)
class Assignment:
    role: str
    service_area_id: uuid.UUID | None  # None = organization-wide


@dataclass(frozen=True)
class AuthContext:
    user_id: uuid.UUID
    organization_id: uuid.UUID
    session_id: uuid.UUID
    assignments: tuple[Assignment, ...]


def read_session_token(request: Request) -> str | None:
    """The session token from `Authorization: Bearer` (mobile) or the `sw_session` cookie (web)."""
    header = request.headers.get("authorization", "")
    if header.startswith("Bearer "):
        return header[7:].strip() or None
    return request.cookies.get(SESSION_COOKIE) or None


def require_auth(request: Request, db: Annotated[Session, Depends(get_db)]) -> AuthContext:
    """Load the session, its user and their current role assignments, or answer 401."""
    token = read_session_token(request)
    if not token:
        raise unauthenticated()

    now = utcnow()
    session = db.scalar(select(SessionRow).where(SessionRow.token_hash == hash_token(token)))
    if session is None or session.revoked_at or session.expires_at <= now or session.user.status != "ACTIVE":
        raise unauthenticated("Your session has expired. Please sign in again.")

    user = session.user
    return AuthContext(
        user_id=user.id,
        organization_id=user.organization_id,
        session_id=session.id,
        assignments=tuple(
            Assignment(a.role, None if a.scope_kind == "ORGANIZATION" else a.service_area_id)
            for a in user.role_assignments
            if a.effective_from <= now and (a.effective_until is None or a.effective_until > now)
        ),
    )


CurrentUser = Annotated[AuthContext, Depends(require_auth)]


def has_role(auth: AuthContext, roles: list[str], service_area_id: uuid.UUID | None = None) -> bool:
    """True if the user holds one of `roles` in that ward or organization-wide."""
    return any(a.role in roles and (a.service_area_id is None or a.service_area_id == service_area_id) for a in auth.assignments)


def has_any_role(auth: AuthContext, roles: list[str]) -> bool:
    return any(a.role in roles for a in auth.assignments)


def assert_any_role(auth: AuthContext, roles: list[str]) -> None:
    if not has_any_role(auth, roles):
        raise forbidden()


def area_scope(auth: AuthContext, roles: list[str]) -> Literal["ALL"] | list[uuid.UUID]:
    """For filtering lists: 'ALL', or the ward ids where the user holds one of `roles`."""
    matching = [a for a in auth.assignments if a.role in roles]
    if any(a.service_area_id is None for a in matching):
        return "ALL"
    return [a.service_area_id for a in matching if a.service_area_id is not None]
