"""Shared base for request bodies: Python uses snake_case, the JSON API uses camelCase."""

import uuid
from typing import Annotated

from pydantic import AfterValidator, BaseModel, BeforeValidator, ConfigDict, StringConstraints
from pydantic.alias_generators import to_camel

from .lib.contact import check_email, check_phone


class CamelModel(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, str_strip_whitespace=False)


def _uuid_with_message(message: str):
    def parse(value: object) -> uuid.UUID:
        if isinstance(value, uuid.UUID):
            return value
        try:
            return uuid.UUID(str(value))
        except ValueError:
            raise ValueError(message) from None

    return BeforeValidator(parse)


def UuidField(message: str = "Must be a valid id."):  # noqa: N802 - reads like a type
    return Annotated[uuid.UUID, _uuid_with_message(message)]


def min_length_message(min_length: int, message: str):
    def check(value: str) -> str:
        if len(value) < min_length:
            raise ValueError(message)
        return value

    return AfterValidator(check)


def Text(min_length: int, max_length: int, message: str):  # noqa: N802
    """Trimmed text between min_length and max_length characters, with a friendly message."""
    return Annotated[str, StringConstraints(strip_whitespace=True, max_length=max_length), min_length_message(min_length, message)]


Email = Annotated[str, AfterValidator(check_email)]
Phone = Annotated[str, AfterValidator(check_phone)]
