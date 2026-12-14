import uuid
from typing import Annotated, Literal

from pydantic import Field

from ...schemas import CamelModel, Email, Text

RoleCode = Literal["RESIDENT", "COLLECTOR", "SUPERVISOR", "ADMIN"]
StaffRole = Literal["COLLECTOR", "SUPERVISOR", "ADMIN"]
UserStatus = Literal["INVITED", "ACTIVE", "SUSPENDED"]
Version = Annotated[int, Field(gt=0, strict=True)]


class UpdateAccessIn(CamelModel):
    role: RoleCode
    service_area_id: uuid.UUID | None  # required key; null = organization-wide
    expected_version: Version


class VersionIn(CamelModel):
    expected_version: Version


class InviteIn(CamelModel):
    display_name: Text(2, 120, "Enter a name.")
    email: Email
    role: StaffRole
    service_area_id: uuid.UUID | None


def scope_for(role: str, service_area_id: uuid.UUID | None) -> tuple[str, uuid.UUID | None] | None:
    """Residents and collectors work in one ward; admins are organization-wide; supervisors either.

    Returns (scope_kind, service_area_id), or None if the combination is not allowed.
    """
    if role == "ADMIN":
        return "ORGANIZATION", None
    if role == "SUPERVISOR" and service_area_id is None:
        return "ORGANIZATION", None
    if service_area_id is None:
        return None
    return "SERVICE_AREA", service_area_id
