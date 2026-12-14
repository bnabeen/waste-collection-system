"""Zones and collection locations with PostGIS (task T1, proposal §4.1 and §5.3.1 step 1).

- `zones`: collection zones inside a ward, each with a map boundary.
- `collection_locations`: points that collection vehicles serve (a resident's home, or a point
  added by staff). The zone is found from the point automatically.
- `service_areas.boundary`: the ward outline, kept as the union of its zones. Replaces the unused
  `boundary_geojson` column.

All geometry uses SRID 4326 (GPS latitude/longitude, WGS 84).

Revision ID: 0002
Revises: 0001
Create Date: 2026-12-14
"""

from alembic import op

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None

UPGRADE = [
    "CREATE EXTENSION IF NOT EXISTS postgis",
    'ALTER TABLE "service_areas" DROP COLUMN "boundary_geojson"',
    'ALTER TABLE "service_areas" ADD COLUMN "boundary" geometry(MultiPolygon, 4326)',
    """
    CREATE TABLE "zones" (
        "id" UUID PRIMARY KEY,
        "organization_id" UUID NOT NULL REFERENCES "organizations"("id"),
        "service_area_id" UUID NOT NULL REFERENCES "service_areas"("id"),
        "code" VARCHAR(20) NOT NULL,
        "name" VARCHAR(80) NOT NULL,
        "boundary" geometry(MultiPolygon, 4326) NOT NULL,
        "active" BOOLEAN NOT NULL DEFAULT true,
        "version" INTEGER NOT NULL DEFAULT 1,
        "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "zones_boundary_valid_chk" CHECK (ST_IsValid("boundary"))
    )
    """,
    'CREATE UNIQUE INDEX "zones_organization_id_code_key" ON "zones"("organization_id", "code")',
    'CREATE INDEX "zones_service_area_id_idx" ON "zones"("service_area_id")',
    'CREATE INDEX "zones_boundary_gist" ON "zones" USING GIST ("boundary")',
    """
    CREATE TABLE "collection_locations" (
        "id" UUID PRIMARY KEY,
        "organization_id" UUID NOT NULL REFERENCES "organizations"("id"),
        "service_area_id" UUID NOT NULL REFERENCES "service_areas"("id"),
        "zone_id" UUID REFERENCES "zones"("id") ON DELETE SET NULL,
        "resident_id" UUID REFERENCES "users"("id") ON DELETE SET NULL,
        "label" VARCHAR(120) NOT NULL,
        "address" VARCHAR(255),
        "location" geometry(Point, 4326) NOT NULL,
        "active" BOOLEAN NOT NULL DEFAULT true,
        "version" INTEGER NOT NULL DEFAULT 1,
        "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
    """,
    'CREATE INDEX "collection_locations_location_gist" ON "collection_locations" USING GIST ("location")',
    'CREATE INDEX "collection_locations_zone_id_idx" ON "collection_locations"("zone_id")',
    # A resident has one active home location.
    """CREATE UNIQUE INDEX "collection_locations_resident_active_key" ON "collection_locations"("resident_id")
       WHERE "active" AND "resident_id" IS NOT NULL""",
]

DOWNGRADE = [
    'DROP TABLE IF EXISTS "collection_locations"',
    'DROP TABLE IF EXISTS "zones"',
    'ALTER TABLE "service_areas" DROP COLUMN IF EXISTS "boundary"',
    'ALTER TABLE "service_areas" ADD COLUMN "boundary_geojson" JSONB',
]


def upgrade() -> None:
    for statement in UPGRADE:
        op.execute(statement)


def downgrade() -> None:
    for statement in DOWNGRADE:
        op.execute(statement)
