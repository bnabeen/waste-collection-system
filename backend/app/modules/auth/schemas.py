from typing import Annotated, Literal

from pydantic import StringConstraints

from ...schemas import CamelModel, Email, Phone, Text, UuidField, min_length_message

Client = Literal["web", "mobile"]
Password = Annotated[str, StringConstraints(max_length=128), min_length_message(8, "Password must be at least 8 characters.")]


class LoginIn(CamelModel):
    identifier: Text(1, 254, "Enter your email or phone.")
    password: Annotated[str, StringConstraints(max_length=128), min_length_message(1, "Enter your password.")]
    client: Client = "web"


class RegisterIn(CamelModel):
    """Resident self-registration (mobile "Create account"). Staff accounts come from invitations."""

    display_name: Text(2, 120, "Enter your full name.")
    phone: Phone
    email: Email | None = None
    service_area_id: UuidField("Select your service area.")
    password: Password
    client: Client = "web"


class AcceptInvitationIn(CamelModel):
    password: Password
    display_name: Text(2, 120, "Enter your full name.") | None = None
    phone: Phone | None = None
