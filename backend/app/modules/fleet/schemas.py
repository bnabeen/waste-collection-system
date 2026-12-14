from typing import Annotated, Literal

from pydantic import Field, StringConstraints

from ...lib.geo import LatLng
from ...schemas import CamelModel, Text, UuidField

VehicleStatus = Literal["AVAILABLE", "MAINTENANCE", "OUT_OF_SERVICE"]
Registration = Annotated[str, StringConstraints(strip_whitespace=True, to_upper=True, min_length=2, max_length=20, pattern=r"^[A-Z0-9][A-Z0-9 \-]*$")]
Capacity = Annotated[int, Field(ge=50, le=50_000)]


class VehicleIn(CamelModel):
    registration_number: Registration
    label: Text(2, 80, "Give the vehicle a name the team uses (at least 2 characters).")
    capacity_kg: Capacity
    service_area_id: UuidField("Choose the ward this vehicle serves.")
    driver_id: UuidField("Choose a driver.") | None = None
    depot: LatLng | None = None
    status: VehicleStatus = "AVAILABLE"


class VehiclePatch(CamelModel):
    """Send only what changes. `driverId: null` / `depot: null` remove them."""

    registration_number: Registration | None = None
    label: Text(2, 80, "Give the vehicle a name the team uses (at least 2 characters).") | None = None
    capacity_kg: Capacity | None = None
    service_area_id: UuidField("Choose the ward this vehicle serves.") | None = None
    driver_id: UuidField("Choose a driver.") | None = None
    depot: LatLng | None = None
    status: VehicleStatus | None = None
    expected_version: Annotated[int, Field(gt=0, strict=True)]
