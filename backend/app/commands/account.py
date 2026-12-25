"""Manage an account from the terminal.

    uv run python -m app.commands.account claim          # give the pre-accounts local user a real account
    uv run python -m app.commands.account set-password   # forgotten password; signs out every browser

`claim` keeps the user's id, so the papers, workspaces and experiments made before accounts
existed stay with it. Passwords are typed here, hidden, and never passed as an argument:
arguments end up in the shell's history.
"""

import argparse
import getpass
import sys

from pydantic import ValidationError

from app.db.session import session_scope
from app.schemas.auth import SignUpRequest
from app.services import auth as auth_service
from app.services.errors import ServiceError

LOCAL_USER = "dev@axiom.local"  # who every request acted as before Session 5.6


def _new_password() -> str:
    password = getpass.getpass("New password (12 to 128 characters, hidden): ")
    if getpass.getpass("Again: ") != password:
        raise SystemExit("The passwords don't match. Nothing was changed.")
    return password


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m app.commands.account", description=__doc__.split("\n\n")[0])
    commands = parser.add_subparsers(dest="command", required=True)
    claim = commands.add_parser("claim", help="turn a user without a password into an account")
    claim.add_argument("--from", dest="from_email", default=LOCAL_USER, help=f"the user to claim (default: {LOCAL_USER})")
    commands.add_parser("set-password", help="set a new password and sign out every browser")
    args = parser.parse_args(argv)

    if not sys.stdin.isatty():
        print("Run this in a terminal window (PowerShell): it asks for a password.", file=sys.stderr)
        return 2

    try:
        with session_scope() as db:
            email = input("Email: ")
            if args.command == "claim":
                name = input("Your name: ")
                body = SignUpRequest(email=email, display_name=name, password=_new_password())  # sign-up's own rules
                user = auth_service.claim_account(
                    db, from_email=args.from_email, email=body.email, display_name=body.display_name,
                    password=body.password.get_secret_value(),
                )  # fmt: skip
                print(f"Done. Sign in as {user.email}: everything {args.from_email} owned is there.")
            else:
                user = auth_service.set_password(db, email=email, password=_new_password())
                print(f"Done. {user.email} has a new password and is signed out everywhere.")
    except ValidationError as error:
        # Only the messages: the error's own text would print what was typed.
        for problem in error.errors(include_input=False):
            print(f"{problem['loc'][0]}: {problem['msg'].removeprefix('Value error, ')}", file=sys.stderr)
        return 1
    except ServiceError as error:
        print(error.message, file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
