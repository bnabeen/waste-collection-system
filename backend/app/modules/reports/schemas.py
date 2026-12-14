from typing import Annotated

from pydantic import AwareDatetime, Field, StringConstraints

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




Version = Annotated[int, Field(gt=0, strict=True)]
Note = Annotated[str, StringConstraints(strip_whitespace=True, max_length=1000)]


class VerifyIn(CamelModel):
    """Accept the report as genuine and rate how urgent it is (1 = can wait, 5 = urgent)."""

    urgency: Annotated[int, Field(ge=1, le=5)]
    internal_note: Note | None = None
    expected_version: Version


class RejectIn(CamelModel):
    reason: Text(5, 500, "Tell the citizen why the report was not accepted (at least 5 characters).")
    internal_note: Note | None = None
    expected_version: Version


class AssignIn(CamelModel):
    collector_id: UuidField("Select a collector.")
    internal_note: Note | None = None
    expected_version: Version


class CloseIn(CamelModel):
    resolution: Text(5, 500, "Tell the citizen what was done (at least 5 characters).")
    internal_note: Note | None = None
    expected_version: Version
