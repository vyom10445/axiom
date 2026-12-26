"""Password hashing: the only module that touches argon2.

A password is never stored, only its Argon2id hash. Argon2id is slow and needs 64 MiB per
guess *on purpose*: one sign-in doesn't notice, but someone guessing billions of passwords
against a stolen table does. The hash string carries its own random salt and settings
(`$argon2id$v=19$m=65536,t=3,p=4$<salt>$<hash>`), so equal passwords get different hashes,
and the settings can be raised later without breaking old hashes (`needs_rehash`).
"""

import unicodedata
from functools import cache
from threading import BoundedSemaphore

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError

MIN_LENGTH = 12
MAX_LENGTH = 128  # long enough for any passphrase; bounds the work one request can ask for

_hasher = PasswordHasher()  # argon2-cffi's defaults: RFC 9106's "low memory" profile, 64 MiB

# Each hash holds 64 MiB. FastAPI runs up to 40 requests at once, which could take 2.5 GB, and
# the smallest server Axiom runs on has 512 MB in all: one at a time, and the others wait.
_slots = BoundedSemaphore(1)


def _normalized(password: str) -> str:
    # "é" can be typed as one code point or as e + accent, depending on the keyboard.
    return unicodedata.normalize("NFKC", password)


def hash_password(password: str) -> str:
    with _slots:
        return _hasher.hash(_normalized(password))


@cache
def _decoy() -> str:
    return hash_password("no account has this password")


def verify_password(password: str, stored: str | None) -> bool:
    """Whether the password matches. With no stored hash (no such account), the same work is
    done against a decoy, so the response time doesn't reveal which emails have accounts."""
    expected = stored or _decoy()
    try:
        with _slots:
            _hasher.verify(expected, _normalized(password))
    except (VerificationError, InvalidHashError):
        return False
    return stored is not None


def needs_rehash(stored: str) -> bool:
    return _hasher.check_needs_rehash(stored)
