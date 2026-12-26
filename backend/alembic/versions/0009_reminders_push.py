"""Pickup reminders and phone push alerts (task T18; proposal §5.1.3: "notify citizens before the
scheduled collection period").

- `pickup_reminders`: which pickup dates residents were already reminded of.
- `push_tokens`: the Firebase token of the phone behind a sign-in.
- `notifications` gains the retry counters for push delivery. Notifications written before this
  version are marked EXPIRED so they are never pushed.

Revision ID: 0009
Revises: 0008
Create Date: 2026-12-26
"""

from alembic import op

revision = "0009"
down_revision = "0008"
branch_labels = None
depends_on = None

UPGRADE = [
    """CREATE TABLE "pickup_reminders" (
        "id" UUID PRIMARY KEY,
        "schedule_id" UUID NOT NULL REFERENCES "pickup_schedules"("id") ON DELETE CASCADE,
        "service_date" DATE NOT NULL,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "pickup_reminders_once" UNIQUE ("schedule_id", "service_date")
    )""",
    """CREATE TABLE "push_tokens" (
        "id" UUID PRIMARY KEY,
        "session_id" UUID NOT NULL UNIQUE REFERENCES "sessions"("id") ON DELETE CASCADE,
        "token" VARCHAR(4096) NOT NULL UNIQUE,
        "platform" VARCHAR(10) NOT NULL CHECK ("platform" IN ('android')),
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now()
    )""",
    'ALTER TABLE "notifications" ADD COLUMN "push_attempts" SMALLINT NOT NULL DEFAULT 0, ADD COLUMN "push_next_at" TIMESTAMPTZ',
    """UPDATE "notifications" SET "push_state" = 'EXPIRED' WHERE "push_state" IS NULL""",
    'CREATE INDEX "notifications_push_waiting" ON "notifications" ("created_at") WHERE "push_state" IS NULL',
]
DOWNGRADE = [
    'DROP INDEX IF EXISTS "notifications_push_waiting"',
    'ALTER TABLE "notifications" DROP COLUMN "push_attempts", DROP COLUMN "push_next_at"',
    'DROP TABLE IF EXISTS "push_tokens"',
    'DROP TABLE IF EXISTS "pickup_reminders"',
]


def upgrade() -> None:
    for statement in UPGRADE:
        op.execute(statement)


def downgrade() -> None:
    for statement in DOWNGRADE:
        op.execute(statement)
