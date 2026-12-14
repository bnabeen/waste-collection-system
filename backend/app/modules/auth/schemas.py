from typing import Annotated, Literal

from pydantic import StringConstraints

from ...lib.geo import LatLng
from ...schemas import CamelModel, Email, Phone, Text, UuidField, min_length_message

Client = Literal["web", "mobile"]
Password = Annotated[str, StringConstraints(max_length=128), min_length_message(8, "Password must be at least 8 characters.")]


class LoginIn(CamelModel):
    identifier: Text(1, 254, "Enter your email or phone.")
    password: Annotated[str, StringConstraints(max_length=128), min_length_message(1, "Enter your password.")]
    client: Client = "web"


class RegisterIn(CamelModel):
    """Resident self-registration (mobile "Create account"). Staff accounts come from invitations.

    Send `location` (preferred, proposal §5.3.1 step 1): the zone and ward are found from it and it
    becomes the resident's home collection location. Without a location, `serviceAreaId` is required.
    """

    display_name: Text(2, 120, "Enter your full name.")
    phone: Phone
    email: Email | None = None
    service_area_id: UuidField("Select your service area.") | None = None
    location: LatLng | None = None
    address: Text(0, 255, "") | None = None
    password: Password
    client: Client = "web"


class AcceptInvitationIn(CamelModel):
    password: Password
    display_name: Text(2, 120, "Enter your full name.") | None = None
    phone: Phone | None = None
