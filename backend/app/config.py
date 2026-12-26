"""Environment settings, read from backend/.env and validated once at start-up (backend-foundation.md §3.2)."""

from functools import lru_cache
from pathlib import Path
from typing import Literal
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parent.parent


def sqlalchemy_url(url: str) -> str:
    """Accept a plain `postgresql://` URL (the old Prisma format included) and use the psycopg 3 driver.

    Prisma's `?schema=public` parameter is dropped because psycopg does not understand it.
    """
    parts = urlsplit(url)
    scheme = "postgresql+psycopg" if parts.scheme in ("postgres", "postgresql") else parts.scheme
    query = urlencode([(k, v) for k, v in parse_qsl(parts.query) if k != "schema"])
    return urlunsplit((scheme, parts.netloc, parts.path, query, parts.fragment))


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=BACKEND_DIR / ".env", extra="ignore")

    app_env: Literal["development", "test", "production"] = "development"
    port: int = 4000
    database_url: str
    test_database_url: str | None = None
    cors_origin: str = "http://127.0.0.1:5173"
    admin_portal_url: str = "http://127.0.0.1:5173"
    session_ttl_hours: float = 12
    mobile_session_ttl_days: float = 30
    invitation_ttl_hours: float = 72
    seed_password: str | None = None
    # Report photos are stored here (private: served only through the API after a permission check).
    upload_dir: Path = BACKEND_DIR / "uploads"
    # Road routing (OSRM, e.g. http://127.0.0.1:5000). Empty: distances are estimated (routing/distances.py).
    osrm_url: str | None = None
    # How long OR-Tools may search for a better route, in seconds.
    routing_time_limit_s: float = 2.0
    # Phone push alerts: path to the Firebase service-account key (JSON). Empty: in-app notifications only.
    fcm_credentials_file: str = ""
    # Background work in the API process (pickup reminders, push delivery). Off in tests.
    background_jobs: bool = True

    @property
    def allowed_origins(self) -> list[str]:
        return [o.strip() for o in self.cors_origin.split(",") if o.strip()]

    @property
    def uploads_path(self) -> Path:
        """UPLOAD_DIR, with a relative path taken from backend/ (not from wherever the server started)."""
        return self.upload_dir if self.upload_dir.is_absolute() else BACKEND_DIR / self.upload_dir

    @property
    def fcm_credentials_path(self) -> Path | None:
        """FCM_CREDENTIALS_FILE, with a relative path taken from backend/. None when it is not set."""
        return BACKEND_DIR / self.fcm_credentials_file.strip() if self.fcm_credentials_file.strip() else None

    @property
    def is_production(self) -> bool:
        return self.app_env == "production"

    @property
    def is_test(self) -> bool:
        return self.app_env == "test"


@lru_cache
def get_settings() -> Settings:
    return Settings()  # type: ignore[call-arg]
