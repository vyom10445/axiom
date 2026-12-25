"""Request and response schemas for /api/v1/auth.

Passwords are `SecretStr`: printing or logging a body shows '**********'. A refused body is
never echoed back either (app/api/errors.py drops `input` for these routes).
"""

import re
import uuid
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, SecretStr, StringConstraints, field_validator

# The same limits as services/passwords.py (schemas import nothing from app; a test checks
# that the two agree).
MIN_LENGTH = 12
MAX_LENGTH = 128

# The pattern browsers use for <input type="email">, plus a dot in the domain. It only
# catches typing mistakes: nothing but sending a message proves that an address exists.
EMAIL_PATTERN = r"^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$"
Email = Annotated[str, StringConstraints(strip_whitespace=True, max_length=320)]
DisplayName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]


def check_email(value: str) -> str:
    if not re.fullmatch(EMAIL_PATTERN, value):
        raise ValueError("Enter an email address like name@example.org.")
    return value


class SignUpRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    email: Email
    display_name: DisplayName
    password: SecretStr

    @field_validator("email")
    @classmethod
    def email_is_valid(cls, value: str) -> str:
        return check_email(value)

    @field_validator("display_name")
    @classmethod
    def name_is_printable(cls, value: str) -> str:
        if not value.isprintable():
            raise ValueError("The name contains characters that can't be shown.")
        return value

    @field_validator("password")
    @classmethod
    def password_length(cls, value: SecretStr) -> SecretStr:
        if not MIN_LENGTH <= len(value.get_secret_value()) <= MAX_LENGTH:
            raise ValueError(f"Use {MIN_LENGTH} to {MAX_LENGTH} characters for the password.")
        return value


class SignInRequest(BaseModel):
    """Only sizes are checked: saying "that password is too short" here would be a hint, and
    a malformed email is simply one with no account."""

    model_config = ConfigDict(extra="forbid")

    email: Email
    password: Annotated[SecretStr, Field(max_length=MAX_LENGTH)]


class UserRead(BaseModel):
    """The signed-in user. Never the password hash."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    email: str
    display_name: str
