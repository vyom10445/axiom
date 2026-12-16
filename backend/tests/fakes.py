"""Test doubles shared across test modules."""

from sqlalchemy.exc import SQLAlchemyError


class BrokenSession:
    """Stands in for a Session whose database connection fails."""

    def execute(self, *args: object, **kwargs: object) -> None:
        raise SQLAlchemyError("connection refused (simulated)")
