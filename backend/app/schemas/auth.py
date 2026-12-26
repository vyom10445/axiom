"""Request and response schemas for /api/v1/auth.

Passwords are `SecretStr`: printing or logging a body shows '**********'. A refused body is
never echoed back either (app/api/errors.py drops `input` for these routes).
"""

import re
import uuid
from datetime import datetime
from typing import Annotated, Literal

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, SecretStr, StringConstraints, field_validator

# The same limits as services/passwords.py (schemas import nothing from app; a test checks
# that the two agree).
MIN_LENGTH = 12
MAX_LENGTH = 128

# The pattern browsers use for <input type="email">, plus a dot in the domain. It only
# catches typing mistakes: nothing but sending a message proves that an address exists.
EMAIL_PATTERN = r"^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$"
Email = Annotated[str, StringConstraints(strip_whitespace=True, max_length=320)]


def printable(value: str) -> str:
    if not value.isprintable():
        raise ValueError("This contains characters that can't be shown.")
    return value


DisplayName = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120), AfterValidator(printable)
]
Interest = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80), AfterValidator(printable)
]
Experience = Literal["new", "some", "regular"]
OnboardingStep = Literal["name", "interests", "workspace", "start"]


def check_email(value: str) -> str:
    if not re.fullmatch(EMAIL_PATTERN, value):
        raise ValueError("Enter an email address like name@example.org.")
    return value


class SignUpRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    email: Email
    display_name: DisplayName
    password: SecretStr
    invite_code: Annotated[str, Field(max_length=200)] = ""  # needed only if SIGNUP_INVITE_CODE is set

    @field_validator("email")
    @classmethod
    def email_is_valid(cls, value: str) -> str:
        return check_email(value)

    @field_validator("password")
    @classmethod
    def password_length(cls, value: SecretStr) -> SecretStr:
        if not MIN_LENGTH <= len(value.get_secret_value()) <= MAX_LENGTH:
            raise ValueError(f"Use {MIN_LENGTH} to {MAX_LENGTH} characters for the password.")
        return value


class SignUpOptions(BaseModel):
    invite_required: bool


class SignInRequest(BaseModel):
    """Only sizes are checked: saying "that password is too short" here would be a hint, and
    a malformed email is simply one with no account."""

    model_config = ConfigDict(extra="forbid")

    email: Email
    password: Annotated[SecretStr, Field(max_length=MAX_LENGTH)]


class ProfileUpdate(BaseModel):
    """PATCH: an omitted field is unchanged. `"experience": null` clears it; the others can't be null."""

    model_config = ConfigDict(extra="forbid")

    display_name: DisplayName | None = None
    research_interests: Annotated[list[Interest], Field(max_length=10)] | None = None
    experience: Experience | None = None
    onboarding_step: OnboardingStep | None = None
    # Only `true`: onboarding is finished (or skipped) once, and the server records when.
    onboarding_completed: Literal[True] | None = None

    @field_validator("display_name", "research_interests", "onboarding_step", "onboarding_completed", mode="before")
    @classmethod
    def not_null(cls, value: object) -> object:
        # Validators don't run on defaults, so this only fires for an explicit null.
        if value is None:
            raise ValueError("This can't be null.")
        return value

    @field_validator("research_interests")
    @classmethod
    def without_repeats(cls, value: list[str]) -> list[str]:
        return list({interest.casefold(): interest for interest in reversed(value)}.values())[::-1]


class UserRead(BaseModel):
    """The signed-in user. Never the password hash."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    email: str
    display_name: str
    research_interests: list[str]
    experience: Experience | None
    onboarding_step: OnboardingStep
    onboarding_completed_at: datetime | None
