import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy.orm import Session

from ...db import get_db
from ...lib.authz import CurrentUser
from . import service
from .schemas import VehicleIn, VehiclePatch

router = APIRouter()
Db = Annotated[Session, Depends(get_db)]


@router.get("/vehicles")
def list_vehicles(auth: CurrentUser, db: Db, service_area_id: Annotated[uuid.UUID | None, Query(alias="serviceAreaId")] = None):
    """Admin/supervisor: vehicles of their wards, with driver, depot and the live route if any."""
    return {"items": service.list_vehicles(db, auth, service_area_id)}


@router.post("/vehicles", status_code=201)
def create_vehicle(body: VehicleIn, request: Request, auth: CurrentUser, db: Db):
    return {"vehicle": service.create_vehicle(db, request, auth, body)}


@router.get("/vehicles/drivers")
def drivers(auth: CurrentUser, db: Db, service_area_id: Annotated[uuid.UUID, Query(alias="serviceAreaId")]):
    """Active collectors who can drive in a ward, and the vehicle each already drives."""
    return {"items": service.drivers(db, auth, service_area_id)}


@router.get("/vehicles/{vehicle_id}")
def get_vehicle(vehicle_id: uuid.UUID, auth: CurrentUser, db: Db):
    return {"vehicle": service.get_vehicle(db, auth, vehicle_id)}


@router.patch("/vehicles/{vehicle_id}")
def update_vehicle(vehicle_id: uuid.UUID, body: VehiclePatch, request: Request, auth: CurrentUser, db: Db):
    return {"vehicle": service.update_vehicle(db, request, auth, vehicle_id, body)}
