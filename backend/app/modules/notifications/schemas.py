from typing import Annotated, Literal

from pydantic import StringConstraints

from ...schemas import CamelModel


class PushTokenIn(CamelModel):
    token: Annotated[str, StringConstraints(strip_whitespace=True, min_length=20, max_length=4096)]
    platform: Literal["android"] = "android"
