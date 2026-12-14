"""Driver GPS sharing with accuracy filtering (task T12 / V5, supervisor suggestion S-2).

Proposal §5.1.3 (driver): "share the vehicle's location through GPS"; §4.2 lists GPS accuracy as a
limitation. Every reading the phone sends is kept, accepted or not, so the filtered track can be
compared with the raw one: `accepted` says whether it passed the filter and `reject_reason` why not
(POOR_ACCURACY, IMPOSSIBLE_JUMP, OUT_OF_ORDER, STALE, FUTURE_TIME).

Revision ID: 0004
Revises: 0003
Create Date: 2026-12-14
"""

from alembic import op

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None

UPGRADE = [
    """
    CREATE TABLE "vehicle_positions" (
        "id" BIGSERIAL PRIMARY KEY,
        "organization_id" UUID NOT NULL REFERENCES "organizations"("id"),
        "collector_id" UUID NOT NULL REFERENCES "users"("id"),
        "trip_id" UUID,
        "location" geometry(Point, 4326) NOT NULL,
        "accuracy_m" REAL NOT NULL,
        "speed_mps" REAL,
        "heading_deg" REAL,
        "recorded_at" TIMESTAMPTZ(6) NOT NULL,
        "received_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "accepted" BOOLEAN NOT NULL,
        "reject_reason" VARCHAR(20),
        CONSTRAINT "vehicle_positions_reason_chk" CHECK (
            ("accepted" AND "reject_reason" IS NULL)
            OR (NOT "accepted" AND "reject_reason" IN ('POOR_ACCURACY', 'IMPOSSIBLE_JUMP', 'OUT_OF_ORDER', 'STALE', 'FUTURE_TIME'))
        ),
        CONSTRAINT "vehicle_positions_accuracy_chk" CHECK ("accuracy_m" >= 0)
    )
    """,
    'CREATE INDEX "vehicle_positions_collector_time_idx" ON "vehicle_positions"("collector_id", "recorded_at" DESC)',
    'CREATE INDEX "vehicle_positions_live_idx" ON "vehicle_positions"("organization_id", "recorded_at" DESC) WHERE "accepted"',
]

DOWNGRADE = ['DROP TABLE IF EXISTS "vehicle_positions"']


def upgrade() -> None:
    for statement in UPGRADE:
        op.execute(statement)


def downgrade() -> None:
    for statement in DOWNGRADE:
        op.execute(statement)
