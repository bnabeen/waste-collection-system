"""In-app notifications, first part (task T14 / V6, supervisor suggestion S-1).

Proposal §4.1: citizens receive notifications. One row is one message for one person, written in the
same transaction as the change it reports (a report verified, rejected, assigned, put on a route,
collected, skipped or closed), so a status change never happens without its notification. The app
reads them as an inbox. Push delivery through Firebase Cloud Messaging (T18) will send these same
rows; `push_state` is reserved for that and stays NULL until then.

Revision ID: 0006
Revises: 0005
Create Date: 2026-12-20
"""

from alembic import op

revision = "0006"
down_revision = "0005"
branch_labels = None
depends_on = None

UPGRADE = [
    """
    CREATE TABLE "notifications" (
        "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        "organization_id" UUID NOT NULL REFERENCES "organizations"("id"),
        "user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
        "kind" VARCHAR(30) NOT NULL,
        "title" VARCHAR(120) NOT NULL,
        "body" VARCHAR(500) NOT NULL,
        "report_id" UUID REFERENCES "reports"("id") ON DELETE CASCADE,
        "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "read_at" TIMESTAMPTZ(6),
        "push_state" VARCHAR(20)
    )
    """,
    'CREATE INDEX "notifications_user_time_idx" ON "notifications"("user_id", "created_at" DESC)',
    'CREATE INDEX "notifications_unread_idx" ON "notifications"("user_id") WHERE "read_at" IS NULL',
]

DOWNGRADE = ['DROP TABLE IF EXISTS "notifications"']


def upgrade() -> None:
    for statement in UPGRADE:
        op.execute(statement)


def downgrade() -> None:
    for statement in DOWNGRADE:
        op.execute(statement)
