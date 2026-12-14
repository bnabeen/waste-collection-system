from typing import Annotated

from pydantic import AwareDatetime, Field

from ...lib.geo import LatLng
from ...schemas import CamelModel


class PositionIn(CamelModel, LatLng):
    """One reading from the phone's GPS (expo-location `coords` plus its timestamp)."""

    accuracy_m: Annotated[float, Field(ge=0, le=100_000)]
    speed_mps: Annotated[float, Field(ge=0, le=200)] | None = None
    heading_deg: Annotated[float, Field(ge=0, le=360)] | None = None
    recorded_at: AwareDatetime


class PositionsIn(CamelModel):
    """A batch of readings; the phone sends what it collected since the last successful upload."""

    trip_id: Annotated[str, Field(pattern=r"^[0-9a-fA-F-]{36}$")] | None = None
    points: Annotated[list[PositionIn], Field(min_length=1, max_length=100)]
