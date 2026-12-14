"""Demo data (backend-foundation.md §12.6): one organization, Ward A/B/C with two collection zones
each, and one ADMIN, a COLLECTOR in Ward A and one in Ward B, and one RESIDENT (with a home location in Zone A1).

The zone boundaries are DEMO rectangles around Balkumari, Lalitpur (near the college). Replace them
with the real ward and zone map of the chosen study area before testing with real data. Passwords come from SEED_PASSWORD in .env (development only).
Safe to run again: existing rows are kept.

Run from backend/:  .venv\\Scripts\\python -m app.seed
"""

import uuid

from sqlalchemy import func, select

from .config import get_settings
from .db import SessionLocal
from .lib.geo import SRID, point_sql, refresh_ward_boundary
from .lib.security import hash_password
from .models import CollectionLocation, Organization, RoleAssignment, ServiceArea, User, Zone

ORG_ID = uuid.UUID("00000000-0000-4000-8000-000000000001")
WARDS = [("WARD-A", "Ward A"), ("WARD-B", "Ward B"), ("WARD-C", "Ward C")]
# Demo zones: (code, name, ward, (west, south, east, north)) in degrees. Each ward is a strip
# about 800 m wide, split into a north and a south zone at latitude 27.672.
_LON = {"WARD-A": (85.330, 85.338), "WARD-B": (85.338, 85.346), "WARD-C": (85.346, 85.354)}
ZONES = [
    (f"{ward[-1]}{n}", f"Zone {ward[-1]}{n}", ward, (west, south, east, north))
    for ward, (west, east) in _LON.items()
    for n, (south, north) in ((1, (27.672, 27.679)), (2, (27.665, 27.672)))
]
RESIDENT_HOME = (27.6750, 85.3340)  # inside Zone A1
PEOPLE = [
    {"display_name": "Operations admin", "email": "admin@safairoute.local", "phone": None, "role": "ADMIN", "area": None},
    {"display_name": "Team 02 collector", "email": "collector@safairoute.local", "phone": "9800000002", "role": "COLLECTOR", "area": "WARD-A"},
    {"display_name": "Team 03 collector", "email": "collector-b@safairoute.local", "phone": "9800000003", "role": "COLLECTOR", "area": "WARD-B"},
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

        for code, name, ward, (west, south, east, north) in ZONES:
            if db.scalar(select(Zone.id).where(Zone.organization_id == ORG_ID, Zone.code == code)):
                continue
            db.add(
                Zone(
                    organization_id=ORG_ID,
                    service_area_id=areas[ward],
                    code=code,
                    name=name,
                    boundary=func.ST_Multi(func.ST_MakeEnvelope(west, south, east, north, SRID)),
                )
            )
        db.flush()
        for area_id in areas.values():
            refresh_ward_boundary(db, area_id)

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
        db.flush()

        resident = db.scalar(select(User).where(User.organization_id == ORG_ID, User.email == "resident@safairoute.local"))
        zone_a1 = db.scalar(select(Zone).where(Zone.organization_id == ORG_ID, Zone.code == "A1"))
        has_home = resident and db.scalar(select(CollectionLocation.id).where(CollectionLocation.resident_id == resident.id))
        if resident and zone_a1 and not has_home:
            db.add(
                CollectionLocation(
                    organization_id=ORG_ID,
                    service_area_id=zone_a1.service_area_id,
                    zone_id=zone_a1.id,
                    resident_id=resident.id,
                    label="Home of Resident 01",
                    address="Balkumari, Lalitpur (demo)",
                    location=point_sql(*RESIDENT_HOME),
                )
            )
        db.commit()
    print(f"Seeded organization, {len(WARDS)} wards, {len(ZONES)} zones and {len(PEOPLE)} accounts.")


if __name__ == "__main__":
    main()
