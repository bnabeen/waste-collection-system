"""User administration: list, invite staff, change access, suspend and reactivate.

Rules kept from the design:
- an administrator cannot change their own access or status,
- the last active administrator cannot be demoted or suspended (`LAST_ADMIN`),
- changing someone's access or suspending them signs them out everywhere,
- every update must name the version the admin last saw (optimistic locking).
"""

import uuid
from datetime import timedelta

from fastapi import Request
from sqlalchemy import and_, exists, func, or_, select, update
from sqlalchemy.orm import Session

from ...config import get_settings
from ...errors import AppError, conflict, forbidden, not_found
from ...lib.audit import write_audit
from ...lib.authz import AuthContext, area_scope
from ...lib.request_info import iso, utcnow
from ...lib.security import new_token
from ...models import Invitation, RoleAssignment, ServiceArea, User
from ..auth.session import revoke_all_sessions
from .dto import to_user_dto
from .schemas import InviteIn, UpdateAccessIn, scope_for


def _invalid_area() -> AppError:
    return AppError(
        422,
        "VALIDATION_FAILED",
        "Some fields are invalid.",
        [{"field": "serviceAreaId", "message": "Residents, collectors and area supervisors need a valid service area."}],
    )


def _scope_or_error(db: Session, auth: AuthContext, role: str, service_area_id: uuid.UUID | None):
    scope = scope_for(role, service_area_id)
    if scope is None:
        raise _invalid_area()
    if scope[1] is not None:
        area = db.scalar(
            select(ServiceArea.id).where(
                ServiceArea.id == scope[1], ServiceArea.organization_id == auth.organization_id, ServiceArea.active.is_(True)
            )
        )
        if area is None:
            raise _invalid_area()
    return scope


def _like(text: str) -> str:
    """Search text for LIKE, with the wildcard characters escaped."""
    return "%" + text.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"


def list_users(
    db: Session,
    auth: AuthContext,
    *,
    q: str | None,
    role: str | None,
    status: str | None,
    service_area_id: uuid.UUID | None,
    limit: int,
    cursor: uuid.UUID | None,
) -> dict:
    """Admins see everyone in the organization; supervisors only people in their wards.
    Newest first, paged with a cursor (the id of the last user on the previous page)."""
    conditions = [User.organization_id == auth.organization_id]
    if status:
        conditions.append(User.status == status)
    if q:
        pattern = _like(q)
        conditions.append(or_(User.display_name.ilike(pattern), User.email.ilike(pattern), User.phone.like(pattern)))

    assignment_filter = []
    if role:
        assignment_filter.append(RoleAssignment.role == role)
    if service_area_id:
        assignment_filter.append(RoleAssignment.service_area_id == service_area_id)
    if assignment_filter:
        conditions.append(exists().where(RoleAssignment.user_id == User.id, *assignment_filter))

    scope = area_scope(auth, ["ADMIN", "SUPERVISOR"])
    if scope != "ALL":
        conditions.append(exists().where(RoleAssignment.user_id == User.id, RoleAssignment.service_area_id.in_(scope)))

    if cursor:
        after = db.execute(select(User.created_at, User.id).where(User.id == cursor)).first()
        if after is None:
            return {"items": [], "nextCursor": None}
        conditions.append(
            or_(User.created_at < after.created_at, and_(User.created_at == after.created_at, User.id < after.id))
        )

    rows = db.scalars(select(User).where(*conditions).order_by(User.created_at.desc(), User.id.desc()).limit(limit + 1)).all()
    page = rows[:limit]
    return {"items": [to_user_dto(u) for u in page], "nextCursor": str(page[-1].id) if len(rows) > limit else None}


def _load_for_update(db: Session, auth: AuthContext, user_id: uuid.UUID, expected_version: int) -> User:
    user = db.scalar(select(User).where(User.id == user_id, User.organization_id == auth.organization_id))
    if user is None:
        raise not_found("User not found.")
    if user.version != expected_version:
        raise conflict("This account was changed by someone else. Reload and try again.", "VERSION_CONFLICT")
    return user


def _bump_version(db: Session, user: User, expected_version: int, **values) -> None:
    """UPDATE ... WHERE id = ? AND version = ?: fails if someone else saved in between."""
    result = db.execute(
        update(User)
        .where(User.id == user.id, User.version == expected_version)
        .values(version=User.version + 1, updated_at=func.now(), **values)
    )
    if result.rowcount != 1:
        db.rollback()
        raise conflict("This record was changed or removed. Reload and try again.", "VERSION_CONFLICT")
    db.refresh(user)


def _assert_not_last_admin(db: Session, organization_id: uuid.UUID, user_id: uuid.UUID) -> None:
    other_admins = db.scalar(
        select(func.count())
        .select_from(User)
        .where(
            User.organization_id == organization_id,
            User.status == "ACTIVE",
            User.id != user_id,
            exists().where(RoleAssignment.user_id == User.id, RoleAssignment.role == "ADMIN"),
        )
    )
    if not other_admins:
        raise conflict("At least one active administrator must remain.", "LAST_ADMIN")


def update_access(db: Session, request: Request, auth: AuthContext, user_id: uuid.UUID, data: UpdateAccessIn) -> dict:
    """PATCH /users/{id}/access: replace the user's role and ward."""
    if user_id == auth.user_id:
        raise forbidden("You cannot change your own access.")
    scope_kind, area_id = _scope_or_error(db, auth, data.role, data.service_area_id)
    user = _load_for_update(db, auth, user_id, data.expected_version)
    before = to_user_dto(user)["roles"]

    if any(r["role"] == "ADMIN" for r in before) and data.role != "ADMIN":
        _assert_not_last_admin(db, auth.organization_id, user_id)

    _bump_version(db, user, data.expected_version)
    # The previous assignment is kept in the audit event.
    user.role_assignments.clear()
    user.role_assignments.append(RoleAssignment(role=data.role, scope_kind=scope_kind, service_area_id=area_id))
    # New permissions must apply at once, so the user signs in again.
    revoke_all_sessions(db, user_id)
    write_audit(
        db,
        request,
        organization_id=auth.organization_id,
        actor_id=auth.user_id,
        action="user.access_changed",
        entity_type="user",
        entity_id=user_id,
        changes={"from": before, "to": {"role": data.role, "serviceAreaId": str(area_id) if area_id else None}},
    )
    db.commit()
    db.refresh(user)
    return to_user_dto(user)


def set_status(db: Session, request: Request, auth: AuthContext, user_id: uuid.UUID, expected_version: int, status: str) -> dict:
    """POST /users/{id}/suspend and /reactivate."""
    if user_id == auth.user_id:
        raise forbidden("You cannot change your own account status.")
    user = _load_for_update(db, auth, user_id, expected_version)
    if user.status == "INVITED":
        raise conflict("This person has not accepted the invitation yet.", "INVALID_STATE")
    if user.status == status:
        return to_user_dto(user)

    if status == "SUSPENDED" and any(a.role == "ADMIN" for a in user.role_assignments):
        _assert_not_last_admin(db, auth.organization_id, user_id)
    _bump_version(db, user, expected_version, status=status)
    if status == "SUSPENDED":
        revoke_all_sessions(db, user_id)
    write_audit(
        db,
        request,
        organization_id=auth.organization_id,
        actor_id=auth.user_id,
        action="user.suspended" if status == "SUSPENDED" else "user.reactivated",
        entity_type="user",
        entity_id=user_id,
    )
    db.commit()
    return to_user_dto(user)


def _invite_url(token: str) -> str:
    return f"{get_settings().admin_portal_url.rstrip('/')}/invite/{token}"


def _new_invitation(db: Session, auth: AuthContext, user: User, email: str, role: str, area_id: uuid.UUID | None):
    token, token_hash = new_token()
    expires_at = utcnow() + timedelta(hours=get_settings().invitation_ttl_hours)
    db.add(
        Invitation(
            organization_id=auth.organization_id,
            user_id=user.id,
            email=email,
            role=role,
            service_area_id=area_id,
            token_hash=token_hash,
            expires_at=expires_at,
            invited_by_id=auth.user_id,
        )
    )
    return token, expires_at


def invite_staff(db: Session, request: Request, auth: AuthContext, data: InviteIn) -> dict:
    """POST /staff-invitations: create an INVITED account and a single-use link.

    Email delivery comes with the notifications module; until then the link is returned to the
    administrator to pass on."""
    scope_kind, area_id = _scope_or_error(db, auth, data.role, data.service_area_id)
    if db.scalar(select(User.id).where(User.organization_id == auth.organization_id, User.email == data.email)):
        raise conflict("An account with this email already exists.", "ACCOUNT_EXISTS")

    user = User(
        organization_id=auth.organization_id,
        display_name=data.display_name,
        email=data.email,
        status="INVITED",
        role_assignments=[RoleAssignment(role=data.role, scope_kind=scope_kind, service_area_id=area_id)],
    )
    db.add(user)
    db.flush()
    token, expires_at = _new_invitation(db, auth, user, data.email, data.role, area_id)
    write_audit(
        db,
        request,
        organization_id=auth.organization_id,
        actor_id=auth.user_id,
        action="user.invited",
        entity_type="user",
        entity_id=user.id,
        changes={"role": data.role, "serviceAreaId": str(area_id) if area_id else None},
    )
    db.commit()
    return {"user": to_user_dto(user), "inviteUrl": _invite_url(token), "expiresAt": iso(expires_at)}


def reissue_invitation(db: Session, request: Request, auth: AuthContext, user_id: uuid.UUID) -> dict:
    """POST /users/{id}/invitations: a new link; earlier links stop working."""
    user = db.scalar(select(User).where(User.id == user_id, User.organization_id == auth.organization_id))
    if user is None:
        raise not_found("User not found.")
    if user.status != "INVITED" or not user.email:
        raise conflict("Only pending invitations can be re-sent.", "INVALID_STATE")
    if not user.role_assignments:
        raise conflict("This invitation has no role.", "INVALID_STATE")
    assignment = user.role_assignments[0]

    db.execute(
        update(Invitation).where(Invitation.user_id == user_id, Invitation.accepted_at.is_(None)).values(expires_at=utcnow())
    )
    token, expires_at = _new_invitation(db, auth, user, user.email, assignment.role, assignment.service_area_id)
    write_audit(db, request, organization_id=auth.organization_id, actor_id=auth.user_id, action="user.invitation_reissued", entity_type="user", entity_id=user_id)
    db.commit()
    return {"user": to_user_dto(user), "inviteUrl": _invite_url(token), "expiresAt": iso(expires_at)}
