"""User service.

Only what the development identity needs for now. Registration, credentials and
profiles arrive with the authentication session.
"""

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.models import User


def ensure_user(db: Session, email: str, display_name: str) -> User:
    """Return the user with this email, creating it if it doesn't exist yet.

    `INSERT ... ON CONFLICT DO NOTHING` followed by a SELECT is safe when two
    requests arrive at once: a check-then-insert in Python would let both see "no
    user" and the second INSERT would fail on the unique email.
    """
    email = email.strip().lower()  # the table requires lowercase (ck_users_email_lowercase)
    db.execute(
        # The model's id default (uuid7) is a Core column default, so it applies here too.
        insert(User)
        .values(email=email, display_name=display_name)
        .on_conflict_do_nothing(index_elements=["email"])
    )
    user = db.scalars(select(User).where(User.email == email)).one()
    db.commit()
    return user
