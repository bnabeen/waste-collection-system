import uuid
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy.orm import Session

from ...db import get_db
from ...lib.authz import CurrentUser
from . import service
from .schemas import IncidentIn, OrderIn, PlanIn, PublishIn, ReoptimizeIn, SkipIn, StopDoneIn, VersionIn

router = APIRouter()
Db = Annotated[Session, Depends(get_db)]
RouteStatus = Literal["LIVE", "PROPOSED", "PUBLISHED", "IN_PROGRESS", "COMPLETED", "CANCELLED"]


@router.get("/routes")
def list_routes(
    auth: CurrentUser, db: Db, service_area_id: Annotated[uuid.UUID | None, Query(alias="serviceAreaId")] = None,
    status: RouteStatus | None = None, limit: Annotated[int, Query(ge=1, le=200)] = 50,
):
    """Admin/supervisor: routes of their wards, newest first. `status=LIVE` = published or in progress."""
    return {"items": service.list_routes(db, auth, service_area_id, status, limit)}


@router.get("/collection-log")
def collection_log(
    auth: CurrentUser, db: Db, service_area_id: Annotated[uuid.UUID | None, Query(alias="serviceAreaId")] = None,
    days: Annotated[int, Query(ge=1, le=90)] = 30, limit: Annotated[int, Query(ge=1, le=500)] = 200,
):
    """Admin/supervisor: collected and skipped stops of their wards in the last `days` days, newest first."""
    return {"items": service.collection_log(db, auth, service_area_id, days, limit)}


@router.get("/routes/demand")
def demand(
    auth: CurrentUser, db: Db, service_area_id: Annotated[uuid.UUID, Query(alias="serviceAreaId")],
    include_households: Annotated[bool, Query(alias="includeHouseholds")] = True,
    radius_m: Annotated[int, Query(alias="radiusM", ge=20, le=300)] = 75,
):
    """Stage 3 preview: requests waiting in the ward, how they group into collection points, open blockages."""
    return service.demand_preview(db, auth, service_area_id, include_households, radius_m)


@router.post("/routes/plan", status_code=201)
def plan(body: PlanIn, request: Request, auth: CurrentUser, db: Db):
    """Stages 3–4: generate a PROPOSED route for one vehicle. Staff review it, then publish."""
    return {"route": service.plan_route(db, request, auth, body)}


@router.get("/routes/mine")
def mine(auth: CurrentUser, db: Db):
    """Driver: their published or in-progress route, else the one they completed today, or null."""
    return {"route": service.my_route(db, auth)}


@router.get("/routes/{route_id}")
def get_route(route_id: uuid.UUID, auth: CurrentUser, db: Db):
    return {"route": service.get_route(db, auth, route_id)}


@router.post("/routes/{route_id}/publish")
def publish(route_id: uuid.UUID, body: PublishIn, request: Request, auth: CurrentUser, db: Db):
    """Send the reviewed plan to a driver (the truck's own, or the collector chosen in `driverId`).
    Its requests become ASSIGNED to that driver."""
    return {"route": service.publish_route(db, request, auth, route_id, body.expected_version, body.driver_id)}


@router.post("/routes/{route_id}/cancel")
def cancel(route_id: uuid.UUID, body: VersionIn, request: Request, auth: CurrentUser, db: Db):
    """Discard a proposal or stop a live route; requests not collected go back to the waiting list."""
    return {"route": service.cancel_route(db, request, auth, route_id, body.expected_version)}


@router.post("/routes/{route_id}/reoptimize")
def reoptimize(route_id: uuid.UUID, body: ReoptimizeIn, request: Request, auth: CurrentUser, db: Db):
    """Staff: re-plan the remaining stops now, optionally adding requests verified since."""
    return {"route": service.manual_reoptimize(db, request, auth, route_id, body)}


@router.put("/routes/{route_id}/order")
def reorder(route_id: uuid.UUID, body: OrderIn, request: Request, auth: CurrentUser, db: Db):
    """Staff: set the order of the remaining stops; a remaining stop left out is removed."""
    return {"route": service.reorder(db, request, auth, route_id, body)}


@router.post("/routes/{route_id}/start")
def start(route_id: uuid.UUID, request: Request, auth: CurrentUser, db: Db):
    return {"route": service.start_route(db, request, auth, route_id)}


@router.post("/routes/{route_id}/stops/{stop_id}/arrive")
def arrive(route_id: uuid.UUID, stop_id: uuid.UUID, request: Request, auth: CurrentUser, db: Db):
    return {"route": service.arrive(db, request, auth, route_id, stop_id)}


@router.post("/routes/{route_id}/stops/{stop_id}/complete")
def complete(route_id: uuid.UUID, stop_id: uuid.UUID, body: StopDoneIn, request: Request, auth: CurrentUser, db: Db):
    """Driver: collected. The stop's requests are closed and the citizen sees "Collected"."""
    return {"route": service.complete(db, request, auth, route_id, stop_id, body)}


@router.post("/routes/{route_id}/stops/{stop_id}/skip")
def skip(route_id: uuid.UUID, stop_id: uuid.UUID, body: SkipIn, request: Request, auth: CurrentUser, db: Db):
    return {"route": service.skip(db, request, auth, route_id, stop_id, body)}


@router.post("/routes/{route_id}/incidents", status_code=201)
def incident(route_id: uuid.UUID, body: IncidentIn, request: Request, auth: CurrentUser, db: Db):
    """Driver or staff: road blockage, breakdown, delay or full vehicle. The route is re-planned (stage 5)."""
    return service.report_incident(db, request, auth, route_id, body)


@router.post("/route-incidents/{incident_id}/resolve")
def resolve(incident_id: uuid.UUID, request: Request, auth: CurrentUser, db: Db):
    """Staff: the problem is over. Clearing a blockage re-plans the ward's live routes."""
    return {"incident": service.resolve_incident(db, request, auth, incident_id)}
