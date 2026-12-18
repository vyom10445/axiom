"""Domain errors raised by services.

Services describe *what went wrong* in application terms ("that workspace doesn't
exist", "that name is taken"). They don't know HTTP. The API layer maps each class
to a status code in one place (app/api/errors.py), so every route reports the same
problem the same way, and a background job calling the same service can catch the
same exception.
"""


class ServiceError(Exception):
    """Base class. `message` is safe to show to the client."""

    def __init__(self, message: str) -> None:
        super().__init__(message)
        self.message = message


class NotFoundError(ServiceError):
    """The record doesn't exist, or it isn't visible to the current user."""


class ConflictError(ServiceError):
    """The request clashes with existing data (e.g. a duplicate name)."""
