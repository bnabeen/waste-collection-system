from datetime import date, time
from typing import Annotated, Literal

from pydantic import Field

from ...schemas import CamelModel, Text, UuidField

WasteType = Literal["MIXED", "ORGANIC", "RECYCLABLE"]
Kind = Literal["WEEKLY", "ONE_OFF"]
Weekday = Annotated[int, Field(ge=1, le=7)]
Note = Annotated[str, Field(max_length=200)]


class ScheduleIn(CamelModel):
    """A weekly schedule (`weekdays`, 1 = Monday ... 7 = Sunday, from `startsOn`, until `endsOn` if given)
    or a one-off pickup on `startsOn`. Times are Kathmandu time, e.g. "07:00"."""

    zone_id: UuidField("Choose the zone.")
    waste_type: WasteType = "MIXED"
    kind: Kind = "WEEKLY"
    weekdays: list[Weekday] = []
    starts_on: date
    ends_on: date | None = None
    window_start: time
    window_end: time
    note: Note | None = None


class SchedulePatch(CamelModel):
    """Send only what changes. `active: false` stops the schedule (it is kept, not deleted)."""

    waste_type: WasteType | None = None
    weekdays: list[Weekday] | None = None
    starts_on: date | None = None
    ends_on: date | None = None
    clear_ends_on: bool = False
    window_start: time | None = None
    window_end: time | None = None
    note: Note | None = None
    active: bool | None = None
    expected_version: Annotated[int, Field(gt=0, strict=True)]


class CancellationIn(CamelModel):
    date: date
    reason: Text(3, 200, "Say why there is no pickup that day (at least 3 characters), residents will see it.")
