import uuid
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, File, Query, Request, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from ...db import get_db
from ...lib.authz import CurrentUser, assert_any_role
from ..routing import service as routing
from . import photos, service
from .categories import Status
from .schemas import AssignIn, CloseIn, RejectIn, ReportIn, VerifyIn

router = APIRouter()
Db = Annotated[Session, Depends(get_db)]


@router.post("/report-photos", status_code=201)
async def upload_photo(request: Request, auth: CurrentUser, db: Db, file: Annotated[UploadFile, File()]):
    """Upload one photo (multipart field `file`, JPEG/PNG/WebP, at most 5 MB), then send its id with the report."""
    assert_any_role(auth, ["RESIDENT"])
    return {"photo": await photos.save_photo(db, request, auth, file)}


@router.get("/report-photos/{photo_id}")
def get_photo(photo_id: uuid.UUID, auth: CurrentUser, db: Db):
    path, mime_type = photos.open_photo(db, auth, photo_id)
    return FileResponse(path, media_type=mime_type, headers={"Cache-Control": "private, max-age=3600"})


@router.post("/reports", status_code=201)
def create_report(body: ReportIn, request: Request, auth: CurrentUser, db: Db):
    return {"report": service.create_report(db, request, auth, body)}


@router.get("/reports")
def list_reports(
    auth: CurrentUser,
    db: Db,
    status: Status | None = None,
    open_only: Annotated[bool, Query(alias="open")] = False,
    service_area_id: Annotated[uuid.UUID | None, Query(alias="serviceAreaId")] = None,
    limit: Annotated[int, Query(ge=1, le=500)] = 200,
    sort: Literal["newest", "priority"] = "newest",
):
    """Residents: their own reports, newest first. Admins and supervisors: reports in their wards.
    `sort=priority` (staff only) returns the priority list: verified, open reports by score, highest first."""
    return {
        "items": service.list_reports(
            db, auth, status=status, open_only=open_only, service_area_id=service_area_id, limit=limit, by_priority=sort == "priority"
        )
    }


@router.get("/reports/{report_id}")
def get_report(report_id: uuid.UUID, auth: CurrentUser, db: Db):
    """One report with its status history (staff also see internal notes and the reporter)."""
    return {"report": service.get_report(db, auth, report_id)}


@router.post("/reports/{report_id}/verify")
def verify(report_id: uuid.UUID, body: VerifyIn, request: Request, auth: CurrentUser, db: Db):
    """SUBMITTED → VERIFIED with an urgency of 1–5 (used by the priority score).

    If the request scores high enough and a route is on the road in its ward, the nearest such
    route is re-planned to include it (stage 5); `routeUpdate` then says which and how."""
    report = service.verify_report(db, request, auth, report_id, body)
    update = routing.on_report_verified(db, request, auth, report_id)
    if update:
        report = service.get_report(db, auth, report_id)
    return {"report": report, "routeUpdate": update}


@router.post("/reports/{report_id}/reject")
def reject(report_id: uuid.UUID, body: RejectIn, request: Request, auth: CurrentUser, db: Db):
    """SUBMITTED or VERIFIED → REJECTED. The reason is shown to the citizen."""
    return {"report": service.reject_report(db, request, auth, report_id, body)}


@router.post("/reports/{report_id}/assign")
def assign(report_id: uuid.UUID, body: AssignIn, request: Request, auth: CurrentUser, db: Db):
    """VERIFIED → ASSIGNED, or reassign to another collector of the ward. If the collector is out on a
    live route, the request is added to it (`routeUpdate.added`); `routeUpdate.message` says what happened."""
    report = service.assign_report(db, request, auth, report_id, body)
    update = routing.on_report_assigned(db, request, auth, report_id)
    if update.get("added"):
        report = service.get_report(db, auth, report_id)
    return {"report": report, "routeUpdate": update}


@router.post("/reports/{report_id}/close")
def close(report_id: uuid.UUID, body: CloseIn, request: Request, auth: CurrentUser, db: Db):
    """VERIFIED or ASSIGNED → CLOSED. The resolution is shown to the citizen."""
    return {"report": service.close_report(db, request, auth, report_id, body)}
