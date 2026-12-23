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


class InvalidFileError(ServiceError):
    """An uploaded file can't be accepted as it is (e.g. it is empty)."""


class UnsupportedFileTypeError(InvalidFileError):
    """The file isn't of an accepted type (wrong extension, declared type, or content)."""


class FileTooLargeError(InvalidFileError):
    """The file is bigger than the configured limit."""


class StorageError(ServiceError):
    """Stored bytes couldn't be written or read (disk full, permissions, missing file).

    The message is generic on purpose: the real cause (paths, OS errors) goes to the
    server log, never to the client.
    """


class ModelUnavailableError(ServiceError):
    """The embedding model couldn't be loaded or run, so a search can't be answered now
    (e.g. the first download failed). Temporary: retrying later may work."""
