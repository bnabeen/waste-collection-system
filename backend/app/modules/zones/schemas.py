from typing import Annotated

from pydantic import Field, StringConstraints

from ...lib.geo import Boundary
from ...schemas import CamelModel, Text, UuidField

Code = Annotated[str, StringConstraints(strip_whitespace=True, to_upper=True, min_length=1, max_length=20, pattern=r"^[A-Za-z0-9-]+$")]
Version = Annotated[int, Field(gt=0, strict=True)]


class ZoneCreateIn(CamelModel):
    code: Code
    name: Text(2, 80, "Enter a zone name.")
    service_area_id: UuidField("Select a ward.")
    boundary: Boundary


class ZoneUpdateIn(CamelModel):
    """Only the fields that are sent change."""

    name: Text(2, 80, "Enter a zone name.") | None = None
    boundary: Boundary | None = None
    active: bool | None = None
    expected_version: Version


def zone_dto(zone, boundary: dict | None, area_sq_m: float | None, location_count: int) -> dict:
    return {
        "id": str(zone.id),
        "code": zone.code,
        "name": zone.name,
        "serviceArea": {"id": str(zone.service_area.id), "code": zone.service_area.code, "name": zone.service_area.name},
        "active": zone.active,
        "version": zone.version,
        "boundary": boundary,
        "areaSqM": round(area_sq_m) if area_sq_m is not None else None,
        "locationCount": location_count,
    }


