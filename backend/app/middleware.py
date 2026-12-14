"""Request middleware: request id, security headers, body size limit and the CSRF origin check."""

import logging
import time
import uuid

from fastapi import FastAPI, Request
from starlette.middleware.cors import CORSMiddleware

from .config import get_settings
from .errors import error_response

log = logging.getLogger("safairoute.http")

SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}
MAX_BODY_BYTES = 100 * 1024
# Photo uploads are the one exception: 5 MB file plus room for the multipart wrapper.
UPLOAD_PATHS = {"/api/v1/report-photos"}
MAX_UPLOAD_BODY_BYTES = 5 * 1024 * 1024 + 64 * 1024

SECURITY_HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "SAMEORIGIN",
    "Referrer-Policy": "no-referrer",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Cross-Origin-Resource-Policy": "same-origin",
}


def install_middleware(app: FastAPI) -> None:
    settings = get_settings()
    allowed = set(settings.allowed_origins)

    @app.middleware("http")
    async def guard(request: Request, call_next):
        # CSRF protection for cookie sessions: a state-changing request that carries an Origin
        # header must come from an allowed origin. The native mobile app sends no Origin and
        # signs in with a bearer token instead of the cookie.
        if request.method not in SAFE_METHODS:
            origin = request.headers.get("origin")
            if origin and origin not in allowed:
                return error_response(request, 403, "FORBIDDEN", "Request origin is not allowed.")
            length = request.headers.get("content-length")
            limit = MAX_UPLOAD_BODY_BYTES if request.url.path in UPLOAD_PATHS else MAX_BODY_BYTES
            if length and length.isdigit() and int(length) > limit:
                return error_response(request, 413, "PAYLOAD_TOO_LARGE", "Request body is too large.")
        return await call_next(request)

    # Registered after `guard`, so it runs first: every response, errors included, gets an id.
    @app.middleware("http")
    async def request_context(request: Request, call_next):
        request.state.request_id = request.headers.get("x-request-id") or str(uuid.uuid4())
        started = time.perf_counter()
        response = await call_next(request)
        response.headers["X-Request-Id"] = request.state.request_id
        for name, value in SECURITY_HEADERS.items():
            response.headers.setdefault(name, value)
        if not settings.is_test:
            log.info(
                "%s %s %s %.0fms id=%s",
                request.method,
                request.url.path,
                response.status_code,
                (time.perf_counter() - started) * 1000,
                request.state.request_id,
            )
        return response

    # Outermost: browsers from these origins may call the API with the session cookie.
    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(allowed),
        allow_credentials=True,
        allow_methods=["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
        allow_headers=["Content-Type", "Authorization", "X-Request-Id"],
    )
