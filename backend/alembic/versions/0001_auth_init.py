"""Accounts and sign-in: organizations, service areas, users, roles, sessions, invitations, audit.

The SQL is in 0001_auth_init.sql, unchanged from the first (Prisma) migration, so databases created
by the earlier Node backend already match it: mark them as migrated with `alembic stamp 0001`.

Revision ID: 0001
Revises:
Create Date: 2026-12-07
"""

from pathlib import Path

from alembic import op

revision = "0001"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    sql = (Path(__file__).with_suffix(".sql")).read_text(encoding="utf-8").replace("\r\n", "\n")
    for statement in sql.split(";\n"):
        # Drop comment lines; run whatever SQL is left.
        body = "\n".join(line for line in statement.splitlines() if not line.strip().startswith("--")).strip()
        if body:
            op.execute(body)


def downgrade() -> None:
    for table in ("audit_events", "invitations", "sessions", "role_assignments", "users", "service_areas", "organizations"):
        op.execute(f'DROP TABLE IF EXISTS "{table}" CASCADE')
    for enum in ("ScopeKind", "RoleCode", "UserStatus"):
        op.execute(f'DROP TYPE IF EXISTS "{enum}"')
