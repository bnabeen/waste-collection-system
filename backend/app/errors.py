"""Error contract from sysem-design.md §12.5.

Every error response has the shape `{ "error": { "code", "message", "requestId", "details" } }`.
Both clients read `details` (a list of `{ field, message }`) to show errors next to form fields.
"""

import logging
from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy.exc import IntegrityError
from starlette.exceptions import HTTPException as StarletteHTTPException

log = logging.getLogger("safairoute")


class AppError(Exception):
    def __init__(self, status: int, code: str, message: str, details: Any = None):
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message
        self.details = details


def not_found(message: str = "Not found.") -> AppError:
    return AppError(404, "NOT_FOUND", message)


def forbidden(message: str = "You do not have permission to do this.") -> AppError:
    return AppError(403, "FORBIDDEN", message)


def conflict(message: str, code: str = "CONFLICT") -> AppError:
    return AppError(409, code, message)


def unauthenticated(message: str = "Please sign in.") -> AppError:
    return AppError(401, "UNAUTHENTICATED", message)


def field_error(field: str, message: str) -> AppError:
    return AppError(422, "VALIDATION_FAILED", "Some fields are invalid.", [{"field": field, "message": message}])


def error_response(request: Request, status: int, code: str, message: str, details: Any = None) -> JSONResponse:
    body: dict[str, Any] = {"code": code, "message": message, "requestId": getattr(request.state, "request_id", None)}
    if details is not None:
        body["details"] = details
    return JSONResponse({"error": body}, status_code=status)


# Where the value came from is not part of the field name the clients use.
_LOCATIONS = {"body", "query", "path", "header", "cookie"}


def _validation_details(exc: RequestValidationError) -> list[dict[str, str]]:
    details = []
    for err in exc.errors():
        loc = [str(p) for p in err.get("loc", ()) if p not in _LOCATIONS]
        message = str(err.get("msg", "Invalid value."))
        # Our own validators raise ValueError("..."); Pydantic prefixes those messages.
        message = message.removeprefix("Value error, ")
        details.append({"field": ".".join(loc), "message": message})
    return details


def install_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(AppError)
    async def _app_error(request: Request, exc: AppError):
        return error_response(request, exc.status, exc.code, exc.message, exc.details)

    @app.exception_handler(RequestValidationError)
    async def _validation(request: Request, exc: RequestValidationError):
        if any(e.get("type") == "json_invalid" for e in exc.errors()):
            return error_response(request, 400, "BAD_JSON", "Request body is not valid JSON.")
        return error_response(request, 422, "VALIDATION_FAILED", "Some fields are invalid.", _validation_details(exc))

    @app.exception_handler(IntegrityError)
    async def _integrity(request: Request, exc: IntegrityError):
        # 23505 = unique_violation: two requests raced to create the same record.
        if getattr(getattr(exc, "orig", None), "sqlstate", None) == "23505":
            return error_response(request, 409, "DUPLICATE", "A record with these values already exists.")
        log.exception("database integrity error", exc_info=exc)
        return error_response(request, 500, "INTERNAL", "Something went wrong.")

    @app.exception_handler(StarletteHTTPException)
    async def _http(request: Request, exc: StarletteHTTPException):
        if exc.status_code == 404:
            return error_response(request, 404, "NOT_FOUND", "Unknown API endpoint.")
        if exc.status_code == 405:
            return error_response(request, 405, "METHOD_NOT_ALLOWED", "This method is not allowed here.")
        return error_response(request, exc.status_code, "HTTP_ERROR", str(exc.detail))

    @app.exception_handler(Exception)
    async def _unhandled(request: Request, exc: Exception):
        log.exception("unhandled error", exc_info=exc)
        return error_response(request, 500, "INTERNAL", "Something went wrong.")
