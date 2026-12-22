"""Demo data (backend-foundation.md §12.6) for TWO test wards: Sundarichowk, Pepsicola (Kathmandu-32)
and Balkumari.

Each ward has one collection zone, a circle of 1 km radius:
- PEPSICOLA: P1 around Aksharaa School, Pepsicola (OpenStreetMap, 27.697516 N, 85.3674499 E)
- BALKUMARI: K1 around Kathford International College, Balkumari (OpenStreetMap way 220258407,
  27.6735609 N, 85.3385869 E)
The two centres are about 3.9 km apart, so the circles do not overlap. Every other ward and zone in
the organization is switched off (active = false, nothing is deleted), and staff and residents who
belonged to a switched-off ward are moved to PEPSICOLA. Seeds one ADMIN, two COLLECTORS and one
RESIDENT (home inside P1), and two collection vehicles, one per collector, starting from a test depot
inside P1. Passwords come from SEED_PASSWORD in .env (development only).
Safe to run again.

Run from backend/:  .venv\\Scripts\\python -m app.seed
"""

import uuid

from sqlalchemy import func, select, update

from .config import get_settings
from .db import SessionLocal
from .lib.geo import SRID, point_sql, refresh_ward_boundary
from .lib.security import hash_password
from .models import CollectionLocation, Organization, RoleAssignment, ServiceArea, User, Vehicle, Zone

ORG_ID = uuid.UUID("00000000-0000-4000-8000-000000000001")
TEST_WARD = ("PEPSICOLA", "Sundarichowk, Pepsicola")
TEST_WARDS = [
    ("PEPSICOLA", "Sundarichowk, Pepsicola"),
    ("BALKUMARI", "Balkumari"),
]
# (code, name, ward_code, centre).
TEST_ZONES = [
    ("P1", "Sundarichowk test zone", "PEPSICOLA", (27.697516, 85.3674499)),  # Aksharaa School, Pepsicola (OpenStreetMap)
    ("K1", "Kathford College test zone, Balkumari", "BALKUMARI", (27.6735609, 85.3385869)),  # Kathford International College (OpenStreetMap)
]
RADIUS_M = 1000
RESIDENT_HOME = (27.697400, 85.367550)  # about 15 m south-east of the school, inside the circle
PEOPLE = [
    {"display_name": "Operations admin", "email": "admin@safairoute.local", "phone": None, "role": "ADMIN", "area": None},
    {"display_name": "Team 02 collector", "email": "collector@safairoute.local", "phone": "9800000002", "role": "COLLECTOR", "area": "TEST"},
    {"display_name": "Team 03 collector", "email": "collector-b@safairoute.local", "phone": "9800000003", "role": "COLLECTOR", "area": "TEST"},
    {"display_name": "Resident 01", "email": "resident@safairoute.local", "phone": "9800000001", "role": "RESIDENT", "area": "TEST"},
]
# Test depot: open ground about 550 m south-west of the school (inside the 1 km circle). Team assumption.
DEPOT = (27.69300, 85.36420)
VEHICLES = [
    {"registration": "BA 1 KHA 1234", "label": "Tipper 1", "capacity_kg": 1500, "driver": "collector@safairoute.local"},
    {"registration": "BA 1 KHA 5678", "label": "Tipper 2", "capacity_kg": 1000, "driver": "collector-b@safairoute.local"},
]


def circle(latitude: float, longitude: float, radius_m: float):
    """A MultiPolygon circle (64 points) of radius_m metres, measured on the ground (geography)."""
    centre = func.ST_SetSRID(func.ST_MakePoint(longitude, latitude), SRID)
    ring = func.ST_Buffer(func.Geography(centre), radius_m, "quad_segs=16")
    return func.ST_Multi(func.ST_SetSRID(func.Geometry(ring), SRID))


def main() -> None:
    password = get_settings().seed_password
    if not password or len(password) < 8:
        raise SystemExit("Set SEED_PASSWORD (8+ characters) in .env before seeding.")
    password_hash = hash_password(password)

    with SessionLocal() as db:
        if db.get(Organization, ORG_ID) is None:
            db.add(Organization(id=ORG_ID, name="SafaiRoute Demo Municipality", time_zone="Asia/Kathmandu"))
            db.flush()

        wards: dict[str, ServiceArea] = {}
        for code, name in TEST_WARDS:
            w = db.scalar(select(ServiceArea).where(ServiceArea.organization_id == ORG_ID, ServiceArea.code == code))
            if w is None:
                w = ServiceArea(organization_id=ORG_ID, code=code, name=name)
                db.add(w)
            w.name, w.active = name, True
            db.flush()
            wards[code] = w
        ward = wards[TEST_WARD[0]]
        active_ward_ids = [w.id for w in wards.values()]

        zones: list[Zone] = []
        for zone_code, zone_name, ward_code, centre in TEST_ZONES:
            target_ward = wards[ward_code]
            z = db.scalar(select(Zone).where(Zone.organization_id == ORG_ID, Zone.code == zone_code))
            if z is None:
                z = Zone(organization_id=ORG_ID, service_area_id=target_ward.id, code=zone_code, name=zone_name, boundary=circle(*centre, RADIUS_M))
                db.add(z)
            z.active, z.name, z.service_area_id = True, zone_name, target_ward.id
            z.boundary = circle(*centre, RADIUS_M)  # kept in step with RADIUS_M on every run
            zones.append(z)
        db.flush()
        zone = zones[0]  # the resident's home zone

        # Only the test wards and zones are used: switch every other ward and zone off (kept, not deleted).
        others = select(ServiceArea.id).where(ServiceArea.organization_id == ORG_ID, ServiceArea.id.notin_(active_ward_ids))
        db.execute(update(Zone).where(Zone.organization_id == ORG_ID, Zone.id.notin_([z.id for z in zones])).values(active=False))
        db.execute(update(ServiceArea).where(ServiceArea.id.in_(others)).values(active=False))
        db.execute(update(RoleAssignment).where(RoleAssignment.service_area_id.in_(others)).values(service_area_id=ward.id))
        for w in wards.values():
            refresh_ward_boundary(db, w.id)
        areas = {"TEST": ward.id, **{k: v.id for k, v in wards.items()}}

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
        if resident:
            home = db.scalar(select(CollectionLocation).where(CollectionLocation.resident_id == resident.id, CollectionLocation.active.is_(True)))
            if home is None:
                home = CollectionLocation(organization_id=ORG_ID, resident_id=resident.id, label="Home of Resident 01")
                db.add(home)
            home.service_area_id, home.zone_id = ward.id, zone.id
            home.address = "Sundarichowk, Pepsicola (test)"
            home.location = point_sql(*RESIDENT_HOME)

        for v in VEHICLES:
            vehicle = db.scalar(select(Vehicle).where(Vehicle.organization_id == ORG_ID, Vehicle.registration_number == v["registration"]))
            driver = db.scalar(select(User).where(User.organization_id == ORG_ID, User.email == v["driver"]))
            if vehicle is None:
                vehicle = Vehicle(organization_id=ORG_ID, registration_number=v["registration"], status="AVAILABLE")
                db.add(vehicle)
            vehicle.service_area_id, vehicle.label, vehicle.capacity_kg = ward.id, v["label"], v["capacity_kg"]
            vehicle.driver_id = driver.id if driver else None
            vehicle.depot = point_sql(*DEPOT)
            db.flush()
        # Vehicles of switched-off wards follow their staff to PEPSICOLA.
        db.execute(update(Vehicle).where(Vehicle.organization_id == ORG_ID, Vehicle.service_area_id.notin_(active_ward_ids)).values(service_area_id=ward.id))
        db.commit()
    print(
        f"Seeded test wards {', '.join(w[0] for w in TEST_WARDS)} "
        f"(zones {', '.join(f'{z[0]}->{z[2]}' for z in TEST_ZONES)}, {RADIUS_M} m circles around Aksharaa School and Kathford College); "
        f"other wards switched off; {len(PEOPLE)} accounts, {len(VEHICLES)} vehicles."
    )


if __name__ == "__main__":
    main()
