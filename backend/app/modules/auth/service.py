"""Sign-in and resident registration."""

from fastapi import Request
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from ...errors import AppError, conflict, field_error
from ...lib.audit import write_audit
from ...lib.contact import normalize_email, normalize_phone
from ...lib.geo import find_zone
from ...lib.request_info import utcnow
from ...lib.security import hash_password, verify_password
from ...models import RoleAssignment, ServiceArea, User
from ..locations.service import add_home_location, outside_service_area
from .schemas import RegisterIn


def _invalid() -> AppError:
    return AppError(401, "INVALID_CREDENTIALS", "Invalid email/phone or password.")


def verify_credentials(db: Session, identifier: str, password: str) -> User:
    """Same generic error, and about the same time, whether the account is unknown, the password
    is wrong or the account is not active, so the response does not reveal which accounts exist."""
    if "@" in identifier:
        condition = User.email == normalize_email(identifier)
    else:
        condition = User.phone == normalize_phone(identifier)
    # Single organization for now, so an email or phone identifies one account.
    user = db.scalar(select(User).where(condition).limit(1))

    password_ok = verify_password(user.password_hash if user else None, password)
    if user is None or not password_ok or user.status != "ACTIVE":
        raise _invalid()
    return user


def record_login(db: Session, request: Request, user: User) -> None:
    user.last_login_at = utcnow()
    write_audit(db, request, organization_id=user.organization_id, actor_id=user.id, action="auth.login", entity_type="user", entity_id=user.id)


def register_resident(db: Session, request: Request, data: RegisterIn) -> User:
    # The ward comes from the citizen's location when they share it (proposal §5.3.1 step 1),
    # otherwise from the ward they picked.
    zone = None
    if data.location is not None:
        zone = find_zone(db, data.location.latitude, data.location.longitude)
        if zone is None:
            raise outside_service_area()
        area = zone.service_area
    elif data.service_area_id is not None:
        area = db.scalar(select(ServiceArea).where(ServiceArea.id == data.service_area_id, ServiceArea.active.is_(True)))
        if area is None:
            raise field_error("serviceAreaId", "Select a valid service area.")
    else:
        raise field_error("serviceAreaId", "Select your service area or share your location.")

    same_contact = [User.phone == data.phone] + ([User.email == data.email] if data.email else [])
    taken = db.scalar(select(User).where(User.organization_id == area.organization_id, or_(*same_contact)).limit(1))
    if taken:
        if taken.phone == data.phone:
            raise conflict("An account with this phone number already exists. Sign in instead.", "ACCOUNT_EXISTS")
        raise conflict("An account with this email already exists.", "ACCOUNT_EXISTS")

    user = User(
        organization_id=area.organization_id,
        display_name=data.display_name,
        phone=data.phone,
        email=data.email,
        password_hash=hash_password(data.password),
        status="ACTIVE",
        last_login_at=utcnow(),
        role_assignments=[RoleAssignment(role="RESIDENT", scope_kind="SERVICE_AREA", service_area_id=area.id)],
    )
    db.add(user)
    db.flush()
    if zone is not None and data.location is not None:
        add_home_location(
            db, user=user, zone=zone, latitude=data.location.latitude, longitude=data.location.longitude, address=data.address or None
        )
    write_audit(
        db,
        request,
        organization_id=area.organization_id,
        actor_id=user.id,
        action="auth.register",
        entity_type="user",
        entity_id=user.id,
        changes={"role": "RESIDENT", "serviceArea": area.code, "zone": zone.code if zone else None},
    )
    return user
