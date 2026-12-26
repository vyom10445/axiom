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


class NotSignedInError(ServiceError):
    """No valid session: never signed in, signed out, or expired."""

    def __init__(self) -> None:
        super().__init__("Sign in to continue.")


class InvalidInviteError(ServiceError):
    """Creating an account needs the invite code, and this isn't it."""

    def __init__(self) -> None:
        super().__init__("That invite code isn't right. Ask the person who invited you for the current one.")


class InvalidCredentialsError(ServiceError):
    """Wrong email or password. It never says which: that would reveal who has an account."""

    def __init__(self) -> None:
        super().__init__("That email and password don't match an account.")


class TooManyAttemptsError(ServiceError):
    """Too many sign-in or sign-up attempts. `retry_after` is in seconds."""

    def __init__(self, *, retry_after: int) -> None:
        minutes = -(-retry_after // 60)
        super().__init__(f"Too many attempts. Try again in {minutes} minute{'' if minutes == 1 else 's'}.")
        self.retry_after = retry_after


class InvalidRequestError(ServiceError):
    """The request is well-formed but contradicts stored data, so the schema couldn't catch
    it (e.g. a completion time before the run's stored start time)."""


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


class SourceError(ServiceError):
    """An external research source (OpenAlex, arXiv) couldn't answer usefully
    (services/openalex.py, services/arxiv.py).

    `code` decides the HTTP status (app/api/errors.py):
        rate_limited, quota_exhausted   the source's limits (429, with retry_after)
        unavailable                     the source is down or refused us (503)
        timeout                         it didn't answer in time (504)
        bad_response                    it answered, but not in a form we can read (502)
    The message is safe to show: never a key, never the source's raw body.
    """

    def __init__(self, code: str, message: str, *, retry_after: float | None = None) -> None:
        super().__init__(message)
        self.code = code
        self.retry_after = retry_after


class LLMError(ServiceError):
    """The language model couldn't produce a usable response (services/llm.py).

    `code` says why, and decides the HTTP status (app/api/errors.py):
        not_configured, auth_failed, model_not_found   the server's setup (503)
        rate_limited, quota_exhausted                    provider limits (429, with retry_after)
        daily_limit_reached                              the user's own share (services/ai_usage.py; 429)
        unavailable, timeout                             the provider is down or slow (503)
        invalid_request                                  the request was refused as malformed or too long (502)
        blocked, empty_response, bad_response            the response can't be used (502)
    `retry_after` (seconds), when the provider said how long to wait.
    The message is safe to show: never the key, never the provider's raw error body.
    """

    def __init__(self, code: str, message: str, *, retry_after: float | None = None) -> None:
        super().__init__(message)
        self.code = code
        self.retry_after = retry_after
