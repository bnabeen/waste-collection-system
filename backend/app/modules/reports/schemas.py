from typing import Annotated

from pydantic import AwareDatetime, Field

from ...lib.geo import LatLng
from ...schemas import CamelModel, Text, UuidField
from .categories import Category, WasteAmount


class GpsFix(CamelModel, LatLng):
    """The phone's GPS reading. `accuracyM` is the radius (metres) the phone reports."""

    accuracy_m: Annotated[float, Field(ge=0, le=10_000)] | None = None


class ReportIn(CamelModel):
    """Send either `location` (a GPS fix) or `useHomeLocation: true`, not both."""

    category: Category
    description: Text(5, 1000, "Describe the problem in a few words (at least 5 characters).")
    waste_amount: WasteAmount
    location: GpsFix | None = None
    use_home_location: bool = False
    captured_at: AwareDatetime
    photo_ids: Annotated[list[UuidField("Photo id is not valid.")], Field(max_length=3)] = []


