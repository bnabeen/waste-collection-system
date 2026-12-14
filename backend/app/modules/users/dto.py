"""The account shape returned by GET /me, GET /users and sign-in. Never includes password data.

Mirrored by `admin-portal/src/http.ts` and `mobile/src/api/auth.ts`: keep them in sync.
"""

from typing import Any

from ...lib.request_info import iso, utcnow
from ...models import RoleAssignment, User

# Highest role first: decides which app a user lands in.
ROLE_PRIORITY = ["ADMIN", "SUPERVISOR", "COLLECTOR", "RESIDENT"]


def active_assignments(user: User) -> list[RoleAssignment]:
    now = utcnow()
    current = [
        a for a in user.role_assignments if a.effective_from <= now and (a.effective_until is None or a.effective_until > now)
    ]
    return sorted(current, key=lambda a: ROLE_PRIORITY.index(a.role))


def to_user_dto(user: User) -> dict[str, Any]:
    roles = [
        {
            "role": a.role,
            "serviceArea": (
                {"id": str(a.service_area.id), "code": a.service_area.code, "name": a.service_area.name}
                if a.service_area
                else None
            ),
        }
        for a in active_assignments(user)
    ]
    return {
        "id": str(user.id),
        "displayName": user.display_name,
        "email": user.email,
        "phone": user.phone,
        "status": user.status,
        "primaryRole": roles[0]["role"] if roles else None,
        "serviceArea": roles[0]["serviceArea"] if roles else None,
        "roles": roles,
        "lastLoginAt": iso(user.last_login_at),
        "createdAt": iso(user.created_at),
        "version": user.version,
    }
