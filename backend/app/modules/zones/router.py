import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy.orm import Session

from ...db import get_db
from ...lib.authz import CurrentUser, assert_any_role
from . import service
from .schemas import ZoneCreateIn, ZoneUpdateIn

router = APIRouter()
Db = Annotated[Session, Depends(get_db)]


@router.get("/zones")
def list_zones(
    auth: CurrentUser,
    db: Db,
    service_area_id: Annotated[uuid.UUID | None, Query(alias="serviceAreaId")] = None,
    include_inactive: Annotated[bool, Query(alias="includeInactive")] = False,
):
    """Zones with their boundaries as GeoJSON. Admins: all wards; supervisors: their wards."""
    assert_any_role(auth, ["ADMIN", "SUPERVISOR"])
    return {"items": service.list_zones(db, auth, service_area_id, include_inactive)}


@router.post("/zones", status_code=201)
def create_zone(body: ZoneCreateIn, request: Request, auth: CurrentUser, db: Db):
    assert_any_role(auth, ["ADMIN"])
    return {"zone": service.create_zone(db, request, auth, body)}


@router.patch("/zones/{zone_id}")
def update_zone(zone_id: uuid.UUID, body: ZoneUpdateIn, request: Request, auth: CurrentUser, db: Db):
    assert_any_role(auth, ["ADMIN"])
    return {"zone": service.update_zone(db, request, auth, zone_id, body)}


@router.get("/zones/locate")
def locate(
    db: Db,
    latitude: Annotated[float, Query(ge=-90, le=90)],
    longitude: Annotated[float, Query(ge=-180, le=180)],
):
    """Public: the zone and ward containing a point, so the app can show it before registration."""
    return service.locate(db, latitude, longitude)
