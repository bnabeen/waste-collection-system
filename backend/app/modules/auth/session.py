"""Starting and ending sessions.

- Web (admin portal): the token goes into the HttpOnly `sw_session` cookie and is never in the body. 12 hours.
- Mobile: the token is returned once; the app stores it in secure storage and sends
  `Authorization: Bearer <token>`. 30 days. Same table, same revocation.
"""

import uuid
from datetime import timedelta

from fastapi import Request, Response
from sqlalchemy import update
from sqlalchemy.orm import Session

from ...config import get_settings
from ...lib.authz import SESSION_COOKIE, read_session_token
from ...lib.request_info import client_ip, iso, user_agent, utcnow
from ...lib.security import hash_token, new_token
from ...models import Session as SessionRow


def start_session(db: Session, request: Request, response: Response, user_id: uuid.UUID, client: str) -> dict:
    settings = get_settings()
    token, token_hash = new_token()
    ttl = timedelta(days=settings.mobile_session_ttl_days) if client == "mobile" else timedelta(hours=settings.session_ttl_hours)
    expires_at = utcnow() + ttl
    db.add(
        SessionRow(
            user_id=user_id,
            token_hash=token_hash,
            expires_at=expires_at,
            ip_address=client_ip(request),
            user_agent=user_agent(request),
        )
    )
    if client == "web":
        response.set_cookie(
            SESSION_COOKIE,
            token,
            max_age=int(ttl.total_seconds()),
            path="/",
            httponly=True,
            secure=settings.is_production,
            samesite="lax",
        )
        return {"expiresAt": iso(expires_at)}
    return {"token": token, "expiresAt": iso(expires_at)}


def end_session(db: Session, request: Request, response: Response) -> None:
    token = read_session_token(request)
    if token:
        db.execute(
            update(SessionRow)
            .where(SessionRow.token_hash == hash_token(token), SessionRow.revoked_at.is_(None))
            .values(revoked_at=utcnow())
        )
        db.commit()
    response.delete_cookie(SESSION_COOKIE, path="/", httponly=True, secure=get_settings().is_production, samesite="lax")


def revoke_all_sessions(db: Session, user_id: uuid.UUID) -> None:
    """Sign a user out everywhere (after an access change or suspension)."""
    db.execute(
        update(SessionRow).where(SessionRow.user_id == user_id, SessionRow.revoked_at.is_(None)).values(revoked_at=utcnow())
    )
