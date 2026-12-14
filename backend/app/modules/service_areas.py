"""Wards. Public and read-only for now, because resident registration needs the list before
sign-in. Zones with map boundaries and collection locations come with task T1 (PostGIS)."""

from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import get_db
from ..models import Organization, ServiceArea

router = APIRouter()


@router.get("/service-areas")
def list_service_areas(db: Annotated[Session, Depends(get_db)]):
    rows = db.execute(
        select(ServiceArea.id, ServiceArea.code, ServiceArea.name)
        .join(Organization, Organization.id == ServiceArea.organization_id)
        .where(ServiceArea.active.is_(True), Organization.active.is_(True))
        .order_by(ServiceArea.code)
    ).all()
    return {"items": [{"id": str(r.id), "code": r.code, "name": r.name} for r in rows]}
