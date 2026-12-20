"""Staff notifications in the admin portal (extends T14).

Admins and supervisors get an in-app notification when something in their ward needs attention:
a new citizen report to check, a stop the driver could not collect, a problem reported on a route,
and a route finished. These can point at a route, so notifications get a `route_id`.

Revision ID: 0007
Revises: 0006
Create Date: 2026-12-20
"""

from alembic import op

revision = "0007"
down_revision = "0006"
branch_labels = None
depends_on = None

UPGRADE = ['ALTER TABLE "notifications" ADD COLUMN "route_id" UUID REFERENCES "routes"("id") ON DELETE CASCADE']
DOWNGRADE = ['ALTER TABLE "notifications" DROP COLUMN IF EXISTS "route_id"']


def upgrade() -> None:
    for statement in UPGRADE:
        op.execute(statement)


def downgrade() -> None:
    for statement in DOWNGRADE:
        op.execute(statement)
