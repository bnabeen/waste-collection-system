import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy.orm import Session

from ...db import get_db
from ...lib.authz import CurrentUser, assert_any_role
from ...lib.geo import LatLng
from ...schemas import CamelModel, Text
from . import service

router = APIRouter()
Db = Annotated[Session, Depends(get_db)]


class LocationIn(CamelModel, LatLng):
    label: Text(2, 120, "Enter a name for this location.")
    address: Text(0, 255, "") | None = None


class MyLocationIn(CamelModel, LatLng):
    address: Text(0, 255, "") | None = None


@router.get("/collection-locations")
def list_locations(
    auth: CurrentUser,
    db: Db,
    service_area_id: Annotated[uuid.UUID | None, Query(alias="serviceAreaId")] = None,
    zone_id: Annotated[uuid.UUID | None, Query(alias="zoneId")] = None,
    limit: Annotated[int, Query(ge=1, le=1000)] = 500,
):
    assert_any_role(auth, ["ADMIN", "SUPERVISOR"])
    return {"items": service.list_locations(db, auth, service_area_id=service_area_id, zone_id=zone_id, limit=limit)}


@router.post("/collection-locations", status_code=201)
def create_location(body: LocationIn, request: Request, auth: CurrentUser, db: Db):
    assert_any_role(auth, ["ADMIN"])
    return {
        "location": service.create_location(
            db, request, auth, label=body.label, address=body.address or None, latitude=body.latitude, longitude=body.longitude
        )
    }


@router.get("/me/location")
def get_my_location(auth: CurrentUser, db: Db):
    """The signed-in resident's home collection location (null if not set yet)."""
    return {"location": service.get_my_location(db, auth)}


@router.put("/me/location")
def set_my_location(body: MyLocationIn, request: Request, auth: CurrentUser, db: Db):
    return {
        "location": service.set_my_location(
            db, request, auth, latitude=body.latitude, longitude=body.longitude, address=body.address or None
        )
    }
