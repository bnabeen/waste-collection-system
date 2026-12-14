"""Accepting a staff invitation. The link itself is the credential, so these endpoints are public."""

from fastapi import Request
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from ...errors import AppError, conflict
from ...lib.audit import write_audit
from ...lib.request_info import iso, utcnow
from ...lib.security import hash_password, hash_token
from ...models import Invitation, User
from ..users.dto import to_user_dto
from .schemas import AcceptInvitationIn


def _invalid_link() -> AppError:
    return AppError(404, "INVITATION_INVALID", "This invitation link is invalid or has expired. Ask an administrator for a new one.")


def _find_open_invitation(db: Session, token: str) -> Invitation:
    invitation = db.scalar(select(Invitation).where(Invitation.token_hash == hash_token(token)))
    if (
        invitation is None
        or invitation.accepted_at is not None
        or invitation.expires_at <= utcnow()
        or invitation.user.status != "INVITED"
    ):
        raise _invalid_link()
    return invitation


def describe_invitation(db: Session, token: str) -> dict:
    """GET /invitations/{token}: what the accept page shows."""
    inv = _find_open_invitation(db, token)
    return {
        "email": inv.email,
        "displayName": inv.user.display_name,
        "role": inv.role,
        "serviceArea": inv.service_area.name if inv.service_area else None,
        "expiresAt": iso(inv.expires_at),
    }


def accept_invitation(db: Session, request: Request, token: str, data: AcceptInvitationIn) -> dict:
    """POST /invitations/{token}/accept: set a password and activate the account."""
    inv = _find_open_invitation(db, token)
    if data.phone:
        taken = db.scalar(
            select(User.id).where(User.organization_id == inv.organization_id, User.phone == data.phone, User.id != inv.user_id)
        )
        if taken:
            raise conflict("An account with this phone number already exists.", "ACCOUNT_EXISTS")

    # Claim the invitation atomically, so a link can only be used once even if opened twice.
    claimed = db.execute(
        update(Invitation).where(Invitation.id == inv.id, Invitation.accepted_at.is_(None)).values(accepted_at=utcnow())
    )
    if claimed.rowcount != 1:
        db.rollback()
        raise _invalid_link()

    user = inv.user
    user.password_hash = hash_password(data.password)
    user.status = "ACTIVE"
    user.version += 1
    if data.display_name:
        user.display_name = data.display_name
    if data.phone:
        user.phone = data.phone
    write_audit(db, request, organization_id=inv.organization_id, actor_id=user.id, action="auth.invitation_accepted", entity_type="user", entity_id=user.id)
    db.commit()
    return to_user_dto(user)
