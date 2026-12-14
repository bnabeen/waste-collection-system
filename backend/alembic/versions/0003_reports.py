"""Citizen requests and reports with GPS point, timestamp and photos (task T4 / V2).

Proposal §5.1.3 (citizen) and §5.3.1 step 2: citizens request additional collection or report
missed collection, illegal dumping, roadside waste and other issues; the location and timestamp
are captured automatically, photographs and a description are attached, and the case goes to the
municipality for verification.

- `reports`: one row per request or report. The columns that the priority score (proposal §5.3.3
  stage 2) needs are here from the start: `urgency` (set when verified), `verified_at` (waiting
  time), `waste_amount`, `category` (sanitation risk) and `location` (missed-collection history).
- `report_events`: append-only status history. `public_message` is shown to the citizen,
  `internal_note` only to staff (sysem-design.md §15.4).
- `report_photos`: photo files stored privately on disk (`UPLOAD_DIR`). A photo is uploaded first
  and attached when the report is created; unattached photos are deleted after a day.

Statuses and categories are VARCHAR with CHECK constraints so later tasks can extend them with a
simple migration.

Revision ID: 0003
Revises: 0002
Create Date: 2026-12-14
"""

from alembic import op

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None

UPGRADE = [
    'CREATE SEQUENCE "report_number_seq"',
    """
    CREATE TABLE "reports" (
        "id" UUID PRIMARY KEY,
        "number" BIGINT NOT NULL DEFAULT nextval('report_number_seq'),
        "organization_id" UUID NOT NULL REFERENCES "organizations"("id"),
        "service_area_id" UUID NOT NULL REFERENCES "service_areas"("id"),
        "zone_id" UUID REFERENCES "zones"("id") ON DELETE SET NULL,
        "reporter_id" UUID NOT NULL REFERENCES "users"("id"),
        "category" VARCHAR(40) NOT NULL,
        "description" VARCHAR(1000) NOT NULL,
        "waste_amount" VARCHAR(10) NOT NULL,
        "location" geometry(Point, 4326) NOT NULL,
        "location_accuracy_m" REAL,
        "location_source" VARCHAR(10) NOT NULL,
        "captured_at" TIMESTAMPTZ(6) NOT NULL,
        "status" VARCHAR(20) NOT NULL DEFAULT 'SUBMITTED',
        "urgency" SMALLINT,
        "verified_at" TIMESTAMPTZ(6),
        "verified_by_id" UUID REFERENCES "users"("id"),
        "assigned_to_id" UUID REFERENCES "users"("id"),
        "closed_at" TIMESTAMPTZ(6),
        "version" INTEGER NOT NULL DEFAULT 1,
        "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "reports_number_key" UNIQUE ("number"),
        CONSTRAINT "reports_category_chk" CHECK ("category" IN
            ('ADDITIONAL_COLLECTION', 'MISSED_COLLECTION', 'ILLEGAL_DUMPING', 'ROADSIDE_WASTE', 'OVERFLOWING_BIN', 'OTHER')),
        CONSTRAINT "reports_waste_amount_chk" CHECK ("waste_amount" IN ('SMALL', 'MEDIUM', 'LARGE')),
        CONSTRAINT "reports_location_source_chk" CHECK ("location_source" IN ('GPS', 'HOME')),
        CONSTRAINT "reports_status_chk" CHECK ("status" IN ('SUBMITTED', 'VERIFIED', 'ASSIGNED', 'CLOSED', 'REJECTED')),
        CONSTRAINT "reports_urgency_chk" CHECK ("urgency" BETWEEN 1 AND 5),
        CONSTRAINT "reports_verified_chk" CHECK ("status" IN ('SUBMITTED', 'REJECTED') OR ("verified_at" IS NOT NULL AND "urgency" IS NOT NULL))
    )
    """,
    'ALTER SEQUENCE "report_number_seq" OWNED BY "reports"."number"',
    'CREATE INDEX "reports_reporter_id_created_at_idx" ON "reports"("reporter_id", "created_at" DESC)',
    'CREATE INDEX "reports_service_area_id_status_idx" ON "reports"("service_area_id", "status")',
    'CREATE INDEX "reports_location_gist" ON "reports" USING GIST ("location")',
    """
    CREATE TABLE "report_events" (
        "id" UUID PRIMARY KEY,
        "report_id" UUID NOT NULL REFERENCES "reports"("id") ON DELETE CASCADE,
        "actor_id" UUID REFERENCES "users"("id"),
        "event_type" VARCHAR(30) NOT NULL,
        "from_status" VARCHAR(20),
        "to_status" VARCHAR(20),
        "public_message" VARCHAR(500),
        "internal_note" VARCHAR(1000),
        "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
    """,
    'CREATE INDEX "report_events_report_id_created_at_idx" ON "report_events"("report_id", "created_at")',
    """
    CREATE TABLE "report_photos" (
        "id" UUID PRIMARY KEY,
        "organization_id" UUID NOT NULL REFERENCES "organizations"("id"),
        "report_id" UUID REFERENCES "reports"("id") ON DELETE CASCADE,
        "uploaded_by_id" UUID NOT NULL REFERENCES "users"("id"),
        "storage_key" VARCHAR(80) NOT NULL,
        "mime_type" VARCHAR(30) NOT NULL,
        "size_bytes" INTEGER NOT NULL,
        "sha256" CHAR(64) NOT NULL,
        "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "report_photos_storage_key_key" UNIQUE ("storage_key"),
        CONSTRAINT "report_photos_mime_type_chk" CHECK ("mime_type" IN ('image/jpeg', 'image/png', 'image/webp'))
    )
    """,
    'CREATE INDEX "report_photos_report_id_idx" ON "report_photos"("report_id")',
    'CREATE INDEX "report_photos_unattached_idx" ON "report_photos"("created_at") WHERE "report_id" IS NULL',
]

DOWNGRADE = [
    'DROP TABLE IF EXISTS "report_photos"',
    'DROP TABLE IF EXISTS "report_events"',
    'DROP TABLE IF EXISTS "reports"',
    'DROP SEQUENCE IF EXISTS "report_number_seq"',
]


def upgrade() -> None:
    for statement in UPGRADE:
        op.execute(statement)


def downgrade() -> None:
    for statement in DOWNGRADE:
        op.execute(statement)
