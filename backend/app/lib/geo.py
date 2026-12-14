"""Map helpers (PostGIS). All coordinates are GPS latitude/longitude (WGS 84, SRID 4326).

GeoJSON writes positions as [longitude, latitude]; the API's point objects use named
`latitude` / `longitude` fields so the order can't be mixed up.
"""

import json
import uuid
from typing import Annotated, Any, Literal

from pydantic import AfterValidator, BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..models import ServiceArea, Zone

SRID = 4326


class LatLng(BaseModel):
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)


def point_sql(latitude: float, longitude: float):
    """A PostGIS point. Note ST_MakePoint takes (x = longitude, y = latitude)."""
    return func.ST_SetSRID(func.ST_MakePoint(longitude, latitude), SRID)


# ───────── GeoJSON polygons from the client ─────────

Position = list[float]


def _check_position(pos: Position) -> None:
    if len(pos) < 2:
        raise ValueError("Each position needs a longitude and a latitude.")
    lng, lat = pos[0], pos[1]
    if not (-180 <= lng <= 180 and -90 <= lat <= 90):
        raise ValueError("Positions must be [longitude, latitude] within valid ranges.")


def _check_ring(ring: list[Position]) -> None:
    if len(ring) < 4:
        raise ValueError("A boundary ring needs at least 4 positions (the first repeated at the end).")
    if ring[0][:2] != ring[-1][:2]:
        raise ValueError("A boundary ring must end at its first position.")
    for pos in ring:
        _check_position(pos)


class PolygonGeoJson(BaseModel):
    type: Literal["Polygon", "MultiPolygon"]
    coordinates: list[Any]

    def polygons(self) -> list[list[list[Position]]]:
        return [self.coordinates] if self.type == "Polygon" else self.coordinates


def _check_polygon(value: PolygonGeoJson) -> PolygonGeoJson:
    polygons = value.polygons()
    if not polygons:
        raise ValueError("The boundary has no polygons.")
    for polygon in polygons:
        if not isinstance(polygon, list) or not polygon:
            raise ValueError("Each polygon needs at least one ring.")
        for ring in polygon:
            _check_ring(ring)
    return value


Boundary = Annotated[PolygonGeoJson, AfterValidator(_check_polygon)]


def multipolygon_sql(boundary: PolygonGeoJson):
    """GeoJSON → PostGIS MultiPolygon (SRID 4326)."""
    return func.ST_Multi(func.ST_SetSRID(func.ST_GeomFromGeoJSON(json.dumps(boundary.model_dump())), SRID))


def to_geojson(db: Session, geometry: Any) -> dict | None:
    if geometry is None:
        return None
    return json.loads(db.scalar(select(func.ST_AsGeoJSON(geometry, 6))))


# ───────── Finding the zone for a point ─────────


def find_zone(db: Session, latitude: float, longitude: float, organization_id: uuid.UUID | None = None) -> Zone | None:
    """The active zone (in an active ward) that contains the point, or None if it is outside every zone.

    ST_Covers also counts points exactly on a boundary line. If zones ever overlap, the smaller zone wins.
    """
    query = (
        select(Zone)
        .join(ServiceArea, ServiceArea.id == Zone.service_area_id)
        .where(Zone.active.is_(True), ServiceArea.active.is_(True), func.ST_Covers(Zone.boundary, point_sql(latitude, longitude)))
        .order_by(func.ST_Area(Zone.boundary))
        .limit(1)
    )
    if organization_id:
        query = query.where(Zone.organization_id == organization_id)
    return db.scalar(query)


def refresh_ward_boundary(db: Session, service_area_id: uuid.UUID) -> None:
    """Recompute a ward's outline as the union of its active zones."""
    union = (
        select(func.ST_Multi(func.ST_Union(Zone.boundary)))
        .where(Zone.service_area_id == service_area_id, Zone.active.is_(True))
        .scalar_subquery()
    )
    db.query(ServiceArea).filter(ServiceArea.id == service_area_id).update({ServiceArea.boundary: union}, synchronize_session=False)
