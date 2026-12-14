"""Demo data (backend-foundation.md §12.6): one organization, Ward A/B/C, and one ADMIN, one
COLLECTOR and one RESIDENT. Passwords come from SEED_PASSWORD in .env (development only).
Safe to run again: existing rows are kept.

Run from backend/:  .venv\\Scripts\\python -m app.seed
"""

import uuid

from sqlalchemy import select

from .config import get_settings
from .db import SessionLocal
from .lib.security import hash_password
from .models import Organization, RoleAssignment, ServiceArea, User

ORG_ID = uuid.UUID("00000000-0000-4000-8000-000000000001")
WARDS = [("WARD-A", "Ward A"), ("WARD-B", "Ward B"), ("WARD-C", "Ward C")]
PEOPLE = [
    {"display_name": "Operations admin", "email": "admin@safairoute.local", "phone": None, "role": "ADMIN", "area": None},
    {"display_name": "Team 02 collector", "email": "collector@safairoute.local", "phone": "9800000002", "role": "COLLECTOR", "area": "WARD-A"},
    {"display_name": "Resident 01", "email": "resident@safairoute.local", "phone": "9800000001", "role": "RESIDENT", "area": "WARD-A"},
]


def main() -> None:
    password = get_settings().seed_password
    if not password or len(password) < 8:
        raise SystemExit("Set SEED_PASSWORD (8+ characters) in .env before seeding.")
    password_hash = hash_password(password)

    with SessionLocal() as db:
        if db.get(Organization, ORG_ID) is None:
            db.add(Organization(id=ORG_ID, name="SafaiRoute Demo Municipality", time_zone="Asia/Kathmandu"))
            db.flush()

        areas: dict[str, uuid.UUID] = {}
        for code, name in WARDS:
            area = db.scalar(select(ServiceArea).where(ServiceArea.organization_id == ORG_ID, ServiceArea.code == code))
            if area is None:
                area = ServiceArea(organization_id=ORG_ID, code=code, name=name)
                db.add(area)
            area.name, area.active = name, True
            db.flush()
            areas[code] = area.id

        for p in PEOPLE:
            if db.scalar(select(User.id).where(User.organization_id == ORG_ID, User.email == p["email"])):
                continue
            area_id = areas[p["area"]] if p["area"] else None
            db.add(
                User(
                    organization_id=ORG_ID,
                    display_name=p["display_name"],
                    email=p["email"],
                    phone=p["phone"],
                    password_hash=password_hash,
                    status="ACTIVE",
                    role_assignments=[
                        RoleAssignment(
                            role=p["role"], scope_kind="SERVICE_AREA" if area_id else "ORGANIZATION", service_area_id=area_id
                        )
                    ],
                )
            )
        db.commit()
    print(f"Seeded organization, {len(WARDS)} service areas and {len(PEOPLE)} accounts.")


if __name__ == "__main__":
    main()
