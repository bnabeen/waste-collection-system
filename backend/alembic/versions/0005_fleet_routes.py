"""Vehicles, collection routes and dynamic re-optimization (tasks T3, T7, T9, T11, T15, T16).

Proposal §5.1.3 (municipal: "register and manage collection vehicles and drivers", "generate
optimized collection routes"; driver: "display assigned collection routes", "mark collection zones
as completed", "report road blockages, vehicle problems, delays"), §5.3.1 steps 4–6 and §5.3.3
steps 3–5.

* `vehicles`: a collection vehicle, its capacity, its driver and the depot it unloads at.
* `routes`: one vehicle's collection run. PROPOSED (generated, awaiting review) → PUBLISHED (sent
  to the driver) → IN_PROGRESS → COMPLETED, or CANCELLED. `revision` counts re-optimizations.
* `route_stops`: the collection points (stage 3 clusters) in visiting order. A re-optimization
  marks the stops it replaces REPLACED and adds new ones, so every revision stays visible.
* `route_stop_items`: what each stop collects: verified reports and/or households.
  `reserved` is true while the stop is still to be done on a published route; a partial unique
  index then stops two live routes from taking the same report.
* `route_revisions`: one row per plan or re-plan, with the reason (initial, new high-priority
  request, road blockage, breakdown, delay, capacity, manual edit) and the plan's totals.
* `route_incidents`: problems reported by the driver or staff, or detected by the system (delay).
  An open ROAD_BLOCKAGE applies to every route in its ward.

Revision ID: 0005
Revises: 0004
Create Date: 2026-12-14
"""

from alembic import op

revision = "0005"
down_revision = "0004"
branch_labels = None
depends_on = None

UPGRADE = [
    """
    CREATE TABLE "vehicles" (
        "id" UUID PRIMARY KEY,
        "organization_id" UUID NOT NULL REFERENCES "organizations"("id"),
        "service_area_id" UUID NOT NULL REFERENCES "service_areas"("id"),
        "registration_number" VARCHAR(20) NOT NULL,
        "label" VARCHAR(80) NOT NULL,
        "capacity_kg" INTEGER NOT NULL,
        "status" VARCHAR(20) NOT NULL DEFAULT 'AVAILABLE',
        "driver_id" UUID REFERENCES "users"("id") ON DELETE SET NULL,
        "depot" geometry(Point, 4326),
        "version" INTEGER NOT NULL DEFAULT 1,
        "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "vehicles_capacity_chk" CHECK ("capacity_kg" BETWEEN 1 AND 50000),
        CONSTRAINT "vehicles_status_chk" CHECK ("status" IN ('AVAILABLE', 'MAINTENANCE', 'OUT_OF_SERVICE'))
    )
    """,
    'CREATE UNIQUE INDEX "vehicles_registration_key" ON "vehicles"("organization_id", upper("registration_number"))',
    'CREATE UNIQUE INDEX "vehicles_driver_key" ON "vehicles"("driver_id") WHERE "driver_id" IS NOT NULL',
    'CREATE SEQUENCE "route_number_seq"',
    """
    CREATE TABLE "routes" (
        "id" UUID PRIMARY KEY,
        "number" BIGINT NOT NULL DEFAULT nextval('route_number_seq'),
        "organization_id" UUID NOT NULL REFERENCES "organizations"("id"),
        "service_area_id" UUID NOT NULL REFERENCES "service_areas"("id"),
        "vehicle_id" UUID NOT NULL REFERENCES "vehicles"("id"),
        "driver_id" UUID NOT NULL REFERENCES "users"("id"),
        "status" VARCHAR(20) NOT NULL DEFAULT 'PROPOSED',
        "revision" INTEGER NOT NULL DEFAULT 1,
        "shift_start" TIMESTAMPTZ(6) NOT NULL,
        "shift_end" TIMESTAMPTZ(6) NOT NULL,
        "capacity_kg" INTEGER NOT NULL,
        "settings" JSONB NOT NULL DEFAULT '{}',
        "path" geometry(LineString, 4326),
        "created_by_id" UUID REFERENCES "users"("id"),
        "published_at" TIMESTAMPTZ(6),
        "started_at" TIMESTAMPTZ(6),
        "completed_at" TIMESTAMPTZ(6),
        "version" INTEGER NOT NULL DEFAULT 1,
        "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "routes_status_chk" CHECK ("status" IN ('PROPOSED', 'PUBLISHED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED')),
        CONSTRAINT "routes_shift_chk" CHECK ("shift_end" > "shift_start")
    )
    """,
    'CREATE UNIQUE INDEX "routes_number_key" ON "routes"("number")',
    # One live route per vehicle and per driver (sysem-design.md §14.3).
    """CREATE UNIQUE INDEX "routes_live_vehicle_key" ON "routes"("vehicle_id") WHERE "status" IN ('PUBLISHED', 'IN_PROGRESS')""",
    """CREATE UNIQUE INDEX "routes_live_driver_key" ON "routes"("driver_id") WHERE "status" IN ('PUBLISHED', 'IN_PROGRESS')""",
    'CREATE INDEX "routes_area_idx" ON "routes"("organization_id", "service_area_id", "created_at" DESC)',
    """
    CREATE TABLE "route_revisions" (
        "id" UUID PRIMARY KEY,
        "route_id" UUID NOT NULL REFERENCES "routes"("id") ON DELETE CASCADE,
        "revision" INTEGER NOT NULL,
        "reason" VARCHAR(30) NOT NULL,
        "incident_id" UUID,
        "created_by_id" UUID REFERENCES "users"("id"),
        "start" geometry(Point, 4326) NOT NULL,
        "start_source" VARCHAR(10) NOT NULL,
        "distance_m" REAL NOT NULL,
        "duration_s" REAL NOT NULL,
        "load_kg" REAL NOT NULL,
        "distance_source" VARCHAR(10) NOT NULL,
        "unassigned" JSONB NOT NULL DEFAULT '[]',
        "notes" JSONB NOT NULL DEFAULT '[]',
        "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "route_revisions_reason_chk" CHECK ("reason" IN (
            'INITIAL', 'NEW_HIGH_PRIORITY_REQUEST', 'ROAD_BLOCKAGE', 'VEHICLE_BREAKDOWN', 'DELAY', 'CAPACITY_THRESHOLD', 'MANUAL_EDIT', 'MANUAL_REOPTIMIZE'
        )),
        CONSTRAINT "route_revisions_start_chk" CHECK ("start_source" IN ('GPS', 'DEPOT', 'LAST_STOP', 'HANDOVER')),
        CONSTRAINT "route_revisions_source_chk" CHECK ("distance_source" IN ('OSRM', 'ESTIMATE'))
    )
    """,
    'CREATE UNIQUE INDEX "route_revisions_key" ON "route_revisions"("route_id", "revision")',
    """
    CREATE TABLE "route_stops" (
        "id" UUID PRIMARY KEY,
        "route_id" UUID NOT NULL REFERENCES "routes"("id") ON DELETE CASCADE,
        "revision" INTEGER NOT NULL,
        "sequence" INTEGER NOT NULL,
        "kind" VARCHAR(10) NOT NULL DEFAULT 'COLLECT',
        "label" VARCHAR(160) NOT NULL,
        "location" geometry(Point, 4326) NOT NULL,
        "demand_kg" REAL NOT NULL,
        "priority" REAL NOT NULL,
        "service_s" REAL NOT NULL,
        "leg_distance_m" REAL NOT NULL,
        "leg_duration_s" REAL NOT NULL,
        "planned_arrival" TIMESTAMPTZ(6) NOT NULL,
        "status" VARCHAR(10) NOT NULL DEFAULT 'PENDING',
        "arrived_at" TIMESTAMPTZ(6),
        "completed_at" TIMESTAMPTZ(6),
        "collected_kg" REAL,
        "note" VARCHAR(500),
        CONSTRAINT "route_stops_kind_chk" CHECK ("kind" IN ('COLLECT', 'UNLOAD')),
        CONSTRAINT "route_stops_status_chk" CHECK ("status" IN ('PENDING', 'ARRIVED', 'COMPLETED', 'SKIPPED', 'REPLACED'))
    )
    """,
    'CREATE INDEX "route_stops_route_idx" ON "route_stops"("route_id", "sequence")',
    """
    CREATE TABLE "route_stop_items" (
        "id" UUID PRIMARY KEY,
        "stop_id" UUID NOT NULL REFERENCES "route_stops"("id") ON DELETE CASCADE,
        "report_id" UUID REFERENCES "reports"("id") ON DELETE CASCADE,
        "location_id" UUID REFERENCES "collection_locations"("id") ON DELETE CASCADE,
        "demand_kg" REAL NOT NULL,
        "priority" REAL NOT NULL,
        "reserved" BOOLEAN NOT NULL DEFAULT FALSE,
        CONSTRAINT "route_stop_items_one_chk" CHECK (("report_id" IS NULL) <> ("location_id" IS NULL))
    )
    """,
    'CREATE INDEX "route_stop_items_stop_idx" ON "route_stop_items"("stop_id")',
    # A report can be on only one live route at a time.
    'CREATE UNIQUE INDEX "route_stop_items_report_live_key" ON "route_stop_items"("report_id") WHERE "reserved" AND "report_id" IS NOT NULL',
    """
    CREATE TABLE "route_incidents" (
        "id" UUID PRIMARY KEY,
        "organization_id" UUID NOT NULL REFERENCES "organizations"("id"),
        "service_area_id" UUID NOT NULL REFERENCES "service_areas"("id"),
        "route_id" UUID REFERENCES "routes"("id") ON DELETE CASCADE,
        "kind" VARCHAR(30) NOT NULL,
        "reported_by_id" UUID REFERENCES "users"("id"),
        "note" VARCHAR(500),
        "location" geometry(Point, 4326),
        "radius_m" REAL,
        "delay_minutes" INTEGER,
        "load_percent" INTEGER,
        "report_id" UUID REFERENCES "reports"("id") ON DELETE SET NULL,
        "status" VARCHAR(10) NOT NULL DEFAULT 'OPEN',
        "outcome" VARCHAR(500),
        "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "resolved_at" TIMESTAMPTZ(6),
        CONSTRAINT "route_incidents_kind_chk" CHECK ("kind" IN (
            'NEW_HIGH_PRIORITY_REQUEST', 'ROAD_BLOCKAGE', 'VEHICLE_BREAKDOWN', 'DELAY', 'CAPACITY_THRESHOLD', 'OTHER'
        )),
        CONSTRAINT "route_incidents_status_chk" CHECK ("status" IN ('OPEN', 'RESOLVED')),
        CONSTRAINT "route_incidents_blockage_chk" CHECK ("kind" <> 'ROAD_BLOCKAGE' OR ("location" IS NOT NULL AND "radius_m" > 0)),
        CONSTRAINT "route_incidents_load_chk" CHECK ("load_percent" IS NULL OR "load_percent" BETWEEN 0 AND 100),
        CONSTRAINT "route_incidents_delay_chk" CHECK ("delay_minutes" IS NULL OR "delay_minutes" BETWEEN 1 AND 600)
    )
    """,
    'CREATE INDEX "route_incidents_area_idx" ON "route_incidents"("service_area_id", "status", "created_at" DESC)',
    'ALTER TABLE "route_revisions" ADD CONSTRAINT "route_revisions_incident_fkey" FOREIGN KEY ("incident_id") REFERENCES "route_incidents"("id") ON DELETE SET NULL',
]

DOWNGRADE = [
    'DROP TABLE IF EXISTS "route_stop_items"',
    'DROP TABLE IF EXISTS "route_stops"',
    'DROP TABLE IF EXISTS "route_revisions"',
    'DROP TABLE IF EXISTS "route_incidents"',
    'DROP TABLE IF EXISTS "routes"',
    'DROP SEQUENCE IF EXISTS "route_number_seq"',
    'DROP TABLE IF EXISTS "vehicles"',
]


def upgrade() -> None:
    for statement in UPGRADE:
        op.execute(statement)


def downgrade() -> None:
    for statement in DOWNGRADE:
        op.execute(statement)
