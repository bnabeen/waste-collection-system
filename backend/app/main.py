"""SafaiRoute API entry point.

Run from backend/:  .venv\\Scripts\\python -m uvicorn app.main:app --reload --host 0.0.0.0 --port 4000
Interactive API docs: http://localhost:4000/docs
"""

import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.responses import RedirectResponse

from .config import get_settings
from .errors import install_error_handlers
from .middleware import install_middleware
from .modules import service_areas
from .modules.analytics.router import router as analytics_router
from .modules.auth.router import router as auth_router
from .modules.fleet.router import router as fleet_router
from .modules.locations.router import router as locations_router
from .modules.notifications.router import router as notifications_router
from .modules.schedules.router import router as schedules_router
from .modules.reports.router import router as reports_router
from .modules.routing.router import router as routing_router
from .modules.tracking.router import router as tracking_router
from .modules.users.router import router as users_router
from .modules.zones.router import router as zones_router
from .worker import Worker

API_PREFIX = "/api/v1"


@asynccontextmanager
async def lifespan(_: FastAPI):
    """Run the background jobs while the server runs."""
    settings = get_settings()
    worker = Worker() if settings.background_jobs and not settings.is_test else None
    if worker:
        worker.start()
    yield
    if worker:
        worker.stop()


def create_app() -> FastAPI:
    """Build the app without starting a server (used by uvicorn and by the tests)."""
    settings = get_settings()
    logging.basicConfig(level=logging.WARNING if settings.is_test else logging.INFO, format="%(levelname)s %(name)s: %(message)s")

    app = FastAPI(
        title="SafaiRoute API",
        version="1.0.0",
        lifespan=lifespan,
        description="Citizen-centric smart waste collection and dynamic route management.",
        docs_url=None if settings.is_production else "/docs",
        redoc_url=None,
        openapi_url=None if settings.is_production else "/openapi.json",
    )
    install_middleware(app)
    install_error_handlers(app)

    @app.get("/health", tags=["health"])
    def health():
        return {"ok": True}

    if not settings.is_production:

        @app.get("/", include_in_schema=False)
        def root():
            return RedirectResponse("/docs")

    app.include_router(auth_router, prefix=API_PREFIX, tags=["auth"])
    app.include_router(users_router, prefix=API_PREFIX, tags=["users"])
    app.include_router(service_areas.router, prefix=API_PREFIX, tags=["service areas"])
    app.include_router(zones_router, prefix=API_PREFIX, tags=["zones"])
    app.include_router(locations_router, prefix=API_PREFIX, tags=["collection locations"])
    app.include_router(reports_router, prefix=API_PREFIX, tags=["reports"])
    app.include_router(tracking_router, prefix=API_PREFIX, tags=["tracking"])
    app.include_router(fleet_router, prefix=API_PREFIX, tags=["vehicles"])
    app.include_router(routing_router, prefix=API_PREFIX, tags=["routes"])
    app.include_router(notifications_router, prefix=API_PREFIX, tags=["notifications"])
    app.include_router(schedules_router, prefix=API_PREFIX, tags=["pickup schedules"])
    app.include_router(analytics_router, prefix=API_PREFIX, tags=["analytics"])
    return app


app = create_app()
