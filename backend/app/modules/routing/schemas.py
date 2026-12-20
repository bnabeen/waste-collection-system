from typing import Annotated, Literal

from pydantic import AwareDatetime, Field, StringConstraints, model_validator

from ...lib.geo import LatLng
from ...schemas import CamelModel, Text, UuidField

Version = Annotated[int, Field(gt=0, strict=True)]
Note = Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)]
IncidentKind = Literal["ROAD_BLOCKAGE", "VEHICLE_BREAKDOWN", "DELAY", "CAPACITY_THRESHOLD", "OTHER"]


class PlanIn(CamelModel):
    """Generate a route proposal for one vehicle in one ward (stages 3 and 4)."""

    service_area_id: UuidField("Choose a ward.")
    vehicle_id: UuidField("Choose a vehicle.")
    include_households: bool = True  # the zone's regular door-to-door round, not only citizen requests
    zone_ids: Annotated[list[UuidField("Zone id is not valid.")], Field(max_length=50)] = []
    shift_start: AwareDatetime | None = None
    shift_end: AwareDatetime | None = None
    cluster_radius_m: Annotated[int, Field(ge=20, le=300)] = 75

    @model_validator(mode="after")
    def _shift(self):
        if self.shift_start and self.shift_end and self.shift_end <= self.shift_start:
            raise ValueError("The shift must end after it starts.")
        return self


class VersionIn(CamelModel):
    expected_version: Version


class PublishIn(VersionIn):
    """Send a proposal to a driver. `driverId` picks who drives it today; left out, it goes to the truck's own driver."""

    driver_id: UuidField("Choose a collector.") | None = None


class ReoptimizeIn(CamelModel):
    include_new_requests: bool = True
    expected_version: Version


class OrderIn(CamelModel):
    """Staff edit: the remaining stops in the order they should be visited. A remaining stop left out
    is removed from the route (its requests go back to the waiting list)."""

    stop_ids: Annotated[list[UuidField("Stop id is not valid.")], Field(max_length=200)]
    expected_version: Version


class StopDoneIn(CamelModel):
    collected_kg: Annotated[float, Field(ge=0, le=50_000)] | None = None
    note: Note | None = None


class SkipIn(CamelModel):
    reason: Text(3, 300, "Say why this stop could not be collected (at least 3 characters).")


class IncidentIn(CamelModel):
    """Something that changes the route (proposal §5.3.3 step 5). The fields needed depend on `kind`:
    a blockage needs `location` (and optionally `radiusM`), a delay `delayMinutes`, a full vehicle
    `loadPercent`."""

    kind: IncidentKind
    note: Note | None = None
    location: LatLng | None = None
    radius_m: Annotated[float, Field(ge=10, le=1000)] | None = None
    delay_minutes: Annotated[int, Field(ge=1, le=600)] | None = None
    load_percent: Annotated[int, Field(ge=0, le=100)] | None = None
