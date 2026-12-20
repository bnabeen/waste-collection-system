"""Pickup schedules per zone (task T17; proposal §5.1.3 citizen: "view the waste-collection schedule
for their area", municipal: "manage schedules").

A schedule says which days the truck comes to a zone, in what time window and for which waste: either
every week on some weekdays (from a start date, optionally until an end date) or once on one date.
Staff can cancel one date (a holiday, a breakdown) with a reason; residents of the zone are told.

Revision ID: 0008
Revises: 0007
Create Date: 2026-12-20
"""

from alembic import op

revision = "0008"
down_revision = "0007"
branch_labels = None
depends_on = None

UPGRADE = [
    """CREATE TABLE "pickup_schedules" (
        "id" UUID PRIMARY KEY,
        "organization_id" UUID NOT NULL REFERENCES "organizations"("id"),
        "zone_id" UUID NOT NULL REFERENCES "zones"("id"),
        "waste_type" VARCHAR(20) NOT NULL CHECK ("waste_type" IN ('MIXED', 'ORGANIC', 'RECYCLABLE')),
        "kind" VARCHAR(10) NOT NULL CHECK ("kind" IN ('WEEKLY', 'ONE_OFF')),
        "weekdays" SMALLINT[] NOT NULL DEFAULT '{}',
        "starts_on" DATE NOT NULL,
        "ends_on" DATE,
        "window_start" TIME NOT NULL,
        "window_end" TIME NOT NULL,
        "note" VARCHAR(200),
        "active" BOOLEAN NOT NULL DEFAULT TRUE,
        "version" INTEGER NOT NULL DEFAULT 1,
        "created_by" UUID REFERENCES "users"("id"),
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "pickup_schedules_window" CHECK ("window_end" > "window_start"),
        CONSTRAINT "pickup_schedules_range" CHECK ("ends_on" IS NULL OR "ends_on" >= "starts_on"),
        CONSTRAINT "pickup_schedules_weekly_days" CHECK ("kind" <> 'WEEKLY' OR cardinality("weekdays") > 0),
        CONSTRAINT "pickup_schedules_one_off" CHECK ("kind" <> 'ONE_OFF' OR ("ends_on" = "starts_on" AND cardinality("weekdays") = 0)),
        CONSTRAINT "pickup_schedules_weekday_values" CHECK ("weekdays" <@ ARRAY[1,2,3,4,5,6,7]::SMALLINT[])
    )""",
    'CREATE INDEX "pickup_schedules_zone" ON "pickup_schedules" ("zone_id") WHERE "active"',
    """CREATE TABLE "pickup_cancellations" (
        "id" UUID PRIMARY KEY,
        "schedule_id" UUID NOT NULL REFERENCES "pickup_schedules"("id") ON DELETE CASCADE,
        "service_date" DATE NOT NULL,
        "reason" VARCHAR(200) NOT NULL,
        "created_by" UUID REFERENCES "users"("id"),
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "pickup_cancellations_once" UNIQUE ("schedule_id", "service_date")
    )""",
]
DOWNGRADE = ['DROP TABLE IF EXISTS "pickup_cancellations"', 'DROP TABLE IF EXISTS "pickup_schedules"']


def upgrade() -> None:
    for statement in UPGRADE:
        op.execute(statement)


def downgrade() -> None:
    for statement in DOWNGRADE:
        op.execute(statement)
