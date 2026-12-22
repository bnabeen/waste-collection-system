import uuid
from typing import Annotated, Literal

from pydantic import Field, model_validator

from ...errors import field_error
from ...schemas import CamelModel, Email, Phone, Text
from ..auth.schemas import Password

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


class CreateUserIn(CamelModel):
    """An administrator makes an account that can sign in at once with the password they set
    (staff invitation links were dropped on 2026-12-22 as impractical for the municipality)."""

    display_name: Text(2, 120, "Enter a name.")
    email: Email | None = None
    phone: Phone | None = None
    role: RoleCode
    service_area_id: uuid.UUID | None
    password: Password

    @model_validator(mode="after")
    def _contact(self):
        if not self.email and not self.phone:
            raise field_error("phone", "Enter a phone number or an email to sign in with.")
        return self


class SetPasswordIn(CamelModel):
    password: Password
    expected_version: Version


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
