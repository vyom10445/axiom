"""Who is making this request: the session cookie, and the check on where a write comes from.

    set_session_cookie / clear_session_cookie   write the cookie
    get_current_user                            cookie → User, or 401 (`CurrentUser` in deps.py)
    TrustedOriginMiddleware                     CSRF: refuses writes from other sites

Authentication ends here. Authorization (may this user touch this record?) is in the
services, which filter every query by `owner_id`.
"""

from typing import Annotated

from fastapi import Depends, Request, Response, status
from fastapi.responses import JSONResponse
from sqlalchemy.orm import Session
from starlette.types import ASGIApp, Receive, Scope, Send

from app.core.config import Settings, get_settings
from app.db.session import get_db
from app.models import User
from app.services import auth as auth_service

SAFE_METHODS = frozenset({"GET", "HEAD", "OPTIONS"})


def session_cookie_name(settings: Settings) -> str:
    # Browsers accept a `__Host-` cookie only if it is Secure, has Path=/ and no Domain, so
    # another subdomain can't overwrite it. It needs HTTPS, which development doesn't have.
    return "__Host-axiom_session" if settings.app_env == "production" else "axiom_session"


def session_token(request: Request, settings: Settings) -> str | None:
    return request.cookies.get(session_cookie_name(settings))


def set_session_cookie(response: Response, settings: Settings, token: str) -> None:
    response.set_cookie(
        session_cookie_name(settings),
        token,
        max_age=int(auth_service.MAX_AGE.total_seconds()),
        path="/",
        httponly=True,  # page scripts can't read it, so an injected script can't steal it
        secure=settings.app_env == "production",  # HTTPS only
        samesite="lax",  # not sent with writes, images or fetches started by another site
    )


def clear_session_cookie(response: Response, settings: Settings) -> None:
    response.delete_cookie(
        session_cookie_name(settings), path="/", httponly=True, secure=settings.app_env == "production", samesite="lax"
    )


def get_current_user(
    request: Request,
    db: Annotated[Session, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> User:
    """Raises NotSignedInError (401) without a valid session. Runs once per request: FastAPI
    reuses the result when both the router and the route ask for it."""
    return auth_service.user_for_token(db, session_token(request, settings))


class TrustedOriginMiddleware:
    """Refuse writes that don't come from Axiom's own pages (CSRF protection).

    Browsers attach cookies by themselves, so a page on another site could submit a form to
    this API as the signed-in user. CORS wouldn't stop it: it controls who may *read* the
    response, and a plain form or multipart POST is sent without asking first. Browsers do
    put the page's origin in `Origin` on every write, and scripts can't change it.

    SameSite=Lax already blocks most of this. This check covers what it doesn't: another
    subdomain of the same site, and signing someone in to an attacker's account.
    A request with no Origin isn't from a browser page: refused too, to keep the rule simple.
    """

    def __init__(self, app: ASGIApp, allowed_origins: list[str]) -> None:
        self.app = app
        self.allowed = {origin.encode() for origin in allowed_origins}

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] == "http" and scope["method"] not in SAFE_METHODS:
            origin = next((value for name, value in scope["headers"] if name == b"origin"), None)
            if origin not in self.allowed:
                refusal = JSONResponse(
                    {"detail": "This request didn't come from an Axiom page.", "code": "untrusted_origin"},
                    status_code=status.HTTP_403_FORBIDDEN,
                )
                await refusal(scope, receive, send)
                return
        await self.app(scope, receive, send)
