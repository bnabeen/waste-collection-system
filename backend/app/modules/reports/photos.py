"""Report photos (proposal §5.3.1 step 2: "Citizens can attach photographs").

Rules (sysem-design.md §15.2 and §18.3):
- at most 5 MB, JPEG, PNG or WebP; the type is read from the file's first bytes, never from the
  file name or the Content-Type the client claims,
- files get a random server-side name in UPLOAD_DIR and are only served through the API after a
  permission check,
- a photo is uploaded first and attached when the report is created; photos nobody attached
  within a day are deleted.
"""

import hashlib
import logging
import uuid
from datetime import timedelta
from pathlib import Path

from fastapi import Request, UploadFile
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from ...config import get_settings
from ...errors import AppError, not_found
from ...lib.authz import AuthContext, has_role
from ...lib.request_info import utcnow
from ...models import Report, ReportPhoto

log = logging.getLogger("safairoute.photos")

MAX_PHOTO_BYTES = 5 * 1024 * 1024
MAX_PENDING_PER_USER = 10
UNATTACHED_TTL = timedelta(hours=24)
EXTENSION = {"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp"}


def sniff_image_type(head: bytes) -> str | None:
    """The image type from the file signature ("magic bytes"), or None if it is not a supported image."""
    if head.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if head.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if len(head) >= 12 and head[:4] == b"RIFF" and head[8:12] == b"WEBP":
        return "image/webp"
    return None


def _path(storage_key: str) -> Path:
    return get_settings().uploads_path / storage_key


def photo_dto(photo: ReportPhoto) -> dict:
    return {"id": str(photo.id), "url": f"/api/v1/report-photos/{photo.id}", "mimeType": photo.mime_type, "sizeBytes": photo.size_bytes}


async def save_photo(db: Session, request: Request, auth: AuthContext, file: UploadFile) -> dict:
    _delete_expired(db)
    pending = db.scalar(
        select(func.count()).select_from(ReportPhoto).where(ReportPhoto.uploaded_by_id == auth.user_id, ReportPhoto.report_id.is_(None))
    )
    if pending >= MAX_PENDING_PER_USER:
        raise AppError(429, "TOO_MANY_PHOTOS", "Too many photos waiting to be sent. Submit your report first.")

    data = await file.read(MAX_PHOTO_BYTES + 1)
    if len(data) > MAX_PHOTO_BYTES:
        raise AppError(413, "PHOTO_TOO_LARGE", "The photo is larger than 5 MB.", [{"field": "file", "message": "Choose a photo smaller than 5 MB."}])
    mime_type = sniff_image_type(data[:16])
    if mime_type is None:
        raise AppError(415, "UNSUPPORTED_PHOTO", "Send a JPEG, PNG or WebP photo.", [{"field": "file", "message": "This file is not a supported photo."}])

    photo_id = uuid.uuid4()
    storage_key = f"{photo_id}.{EXTENSION[mime_type]}"
    target = _path(storage_key)
    target.parent.mkdir(parents=True, exist_ok=True)
    temp = target.with_suffix(".part")
    temp.write_bytes(data)
    temp.replace(target)  # the final name appears only once the whole file is written

    photo = ReportPhoto(
        id=photo_id,
        organization_id=auth.organization_id,
        uploaded_by_id=auth.user_id,
        storage_key=storage_key,
        mime_type=mime_type,
        size_bytes=len(data),
        sha256=hashlib.sha256(data).hexdigest(),
    )
    db.add(photo)
    try:
        db.commit()
    except Exception:
        target.unlink(missing_ok=True)
        raise
    return photo_dto(photo)


def open_photo(db: Session, auth: AuthContext, photo_id: uuid.UUID) -> tuple[Path, str]:
    """The file and type of a photo the user may see: their own upload, or a report they may see."""
    photo = db.scalar(select(ReportPhoto).where(ReportPhoto.id == photo_id, ReportPhoto.organization_id == auth.organization_id))
    if photo is None:
        raise not_found("Photo not found.")
    allowed = photo.uploaded_by_id == auth.user_id
    if not allowed and photo.report_id is not None:
        report = db.get(Report, photo.report_id)
        allowed = report is not None and can_view(auth, report)
    path = _path(photo.storage_key)
    if not allowed or not path.is_file():
        raise not_found("Photo not found.")
    return path, photo.mime_type


def can_view(auth: AuthContext, report: Report) -> bool:
    """The reporter, the assigned collector, and admins/supervisors of the report's ward."""
    return (
        report.reporter_id == auth.user_id
        or report.assigned_to_id == auth.user_id
        or has_role(auth, ["ADMIN", "SUPERVISOR"], report.service_area_id)
    )


def _delete_expired(db: Session) -> None:
    """Remove photos that were uploaded but never attached to a report."""
    cutoff = utcnow() - UNATTACHED_TTL
    expired = db.scalars(select(ReportPhoto).where(ReportPhoto.report_id.is_(None), ReportPhoto.created_at < cutoff).limit(50)).all()
    if not expired:
        return
    db.execute(delete(ReportPhoto).where(ReportPhoto.id.in_([p.id for p in expired])))
    db.commit()
    for p in expired:
        try:
            _path(p.storage_key).unlink(missing_ok=True)
        except OSError:
            log.warning("Could not delete expired photo file %s", p.storage_key)
