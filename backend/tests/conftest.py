"""Tests run against the separate smartwaste_test database (created by docker/init-test-db.sql).

The database container must be running (`docker compose up -d`). Migrations are applied once per
test run, and every test starts from an empty database with one organization, Ward A, Ward B and
one administrator.
"""

import os
from dataclasses import dataclass

import pytest

from app.config import Settings, get_settings

# Point the app at the test database before anything connects.
_settings = Settings()  # type: ignore[call-arg]
if not _settings.test_database_url:
    raise RuntimeError("TEST_DATABASE_URL is not set in backend/.env.")
os.environ["DATABASE_URL"] = _settings.test_database_url
os.environ["APP_ENV"] = "test"
get_settings.cache_clear()

from alembic import command  # noqa: E402
from alembic.config import Config  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import text  # noqa: E402

from app.config import BACKEND_DIR  # noqa: E402
from app.db import SessionLocal, engine  # noqa: E402
from app.lib.security import hash_password  # noqa: E402
from app.main import create_app  # noqa: E402
from app.models import Organization, RoleAssignment, ServiceArea, User  # noqa: E402

PASSWORD = "test-password-123"
ORIGIN = "http://127.0.0.1:5173"
_PASSWORD_HASH = hash_password(PASSWORD)

app = create_app()


@pytest.fixture(scope="session", autouse=True)
def migrated():
    config = Config(str(BACKEND_DIR / "alembic.ini"))
    config.attributes["database_url"] = os.environ["DATABASE_URL"]
    command.upgrade(config, "head")
    yield
    engine.dispose()


@dataclass
class Ctx:
    org_id: str
    ward_a: str
    ward_b: str
    admin_id: str


@pytest.fixture
def ctx() -> Ctx:
    """Empty the tables, then create one organization, two wards and an admin."""
    with SessionLocal() as db:
        db.execute(
            text("TRUNCATE audit_events, invitations, sessions, role_assignments, users, service_areas, organizations CASCADE")
        )
        org = Organization(name="Test org")
        db.add(org)
        db.flush()
        ward_a = ServiceArea(organization_id=org.id, code="WARD-A", name="Ward A")
        ward_b = ServiceArea(organization_id=org.id, code="WARD-B", name="Ward B")
        admin = User(
            organization_id=org.id,
            display_name="Admin",
            email="admin@test.local",
            password_hash=_PASSWORD_HASH,
            status="ACTIVE",
            role_assignments=[RoleAssignment(role="ADMIN", scope_kind="ORGANIZATION")],
        )
        db.add_all([ward_a, ward_b, admin])
        db.commit()
        return Ctx(str(org.id), str(ward_a.id), str(ward_b.id), str(admin.id))


@pytest.fixture
def client() -> TestClient:
    """A client with no cookies (a fresh device)."""
    return TestClient(app)


def web_login(identifier: str, password: str = PASSWORD) -> TestClient:
    """Sign in the way the admin portal does and return a client that keeps the session cookie."""
    browser = TestClient(app, headers={"Origin": ORIGIN})
    res = browser.post("/api/v1/auth/login", json={"identifier": identifier, "password": password})
    assert res.status_code == 200, res.text
    return browser


def count_audit(action: str) -> int:
    with SessionLocal() as db:
        return db.scalar(text("SELECT count(*) FROM audit_events WHERE action = :a"), {"a": action})
