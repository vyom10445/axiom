"""Accounts and sessions under /api/v1/auth. Sign-up, sign-in and
sign-out are open to everyone.

    GET  /auth/signup    does it need an invite code?   → 200
    POST /auth/signup    create an account and sign in  → 201 | 403 | 409 | 422 | 429
    POST /auth/signin    start a session                → 200 | 401 | 429
    POST /auth/signout   end this session               → 204, always
    GET  /auth/me        who is signed in               → 200 | 401
    PATCH /auth/me       profile and onboarding progress → 200 | 401 | 422

The session token travels only in an HttpOnly cookie, never in a body: page scripts never see it.
"""

from fastapi import APIRouter, Request, Response, status

from app.api.deps import CurrentUser, DbSession, SettingsDep, ThrottleDep
from app.api.identity import clear_session_cookie, session_token, set_session_cookie
from app.schemas.auth import ProfileUpdate, SignInRequest, SignUpOptions, SignUpRequest, UserRead
from app.schemas.common import ErrorResponse
from app.services import auth as auth_service
from app.services import users as user_service

router = APIRouter(prefix="/auth", tags=["auth"])

MINUTE, HOUR = 60, 3600
TOO_MANY = {status.HTTP_429_TOO_MANY_REQUESTS: {"model": ErrorResponse, "description": "Too many attempts; see Retry-After"}}
UNAUTHORIZED = {status.HTTP_401_UNAUTHORIZED: {"model": ErrorResponse}}
INVITE = {status.HTTP_403_FORBIDDEN: {"model": ErrorResponse, "description": "The invite code is missing or wrong"}}
CONFLICT = {status.HTTP_409_CONFLICT: {"model": ErrorResponse, "description": "The email has an account"}}


def _address(request: Request) -> str:
    # Behind a reverse proxy this is the proxy, so everyone shares one count. That's on purpose
    # until the proxies are known to be trustworthy: believing X-Forwarded-For would let
    # someone calling the API directly write a new address in it for every guess.
    return request.client.host if request.client else "unknown"


@router.get("/signup", response_model=SignUpOptions)
def sign_up_options(settings: SettingsDep) -> SignUpOptions:
    return SignUpOptions(invite_required=settings.signup_invite_code is not None)


@router.post("/signup", status_code=status.HTTP_201_CREATED, response_model=UserRead, responses={**INVITE, **CONFLICT, **TOO_MANY})
def sign_up(
    body: SignUpRequest, request: Request, response: Response, db: DbSession, settings: SettingsDep, throttle: ThrottleDep
) -> UserRead:
    by_address = f"signup:{_address(request)}"
    throttle.attempt(by_address, limit=10, window=HOUR)
    # Before anything else: without the code, not even whether an email has an account is said.
    invite = settings.signup_invite_code
    auth_service.check_invite(body.invite_code, invite.get_secret_value() if invite else None)
    if invite:  # someone who was invited isn't what the limit is for
        throttle.forgive(by_address)
    user, token = auth_service.sign_up(
        db, email=body.email, display_name=body.display_name, password=body.password.get_secret_value()
    )
    auth_service.sign_out(db, session_token(request, settings))  # the browser's previous session, if any
    set_session_cookie(response, settings, token)
    return UserRead.model_validate(user)


@router.post("/signin", response_model=UserRead, responses={**UNAUTHORIZED, **TOO_MANY})
def sign_in(
    body: SignInRequest, request: Request, response: Response, db: DbSession, settings: SettingsDep, throttle: ThrottleDep
) -> UserRead:
    # Per address: one machine trying many accounts. Per address *and* email: many passwords
    # for one account. Not per email alone, or anyone could lock its owner out.
    by_address = f"signin:{_address(request)}"
    by_account = f"{by_address}:{auth_service.normalize_email(body.email)}"
    throttle.attempt(by_address, limit=50, window=15 * MINUTE)
    throttle.attempt(by_account, limit=10, window=15 * MINUTE)
    user, token = auth_service.sign_in(db, email=body.email, password=body.password.get_secret_value())
    throttle.forgive(by_address)
    throttle.forgive(by_account)
    auth_service.sign_out(db, session_token(request, settings))
    set_session_cookie(response, settings, token)
    return UserRead.model_validate(user)


@router.post("/signout", status_code=status.HTTP_204_NO_CONTENT)
def sign_out(request: Request, response: Response, db: DbSession, settings: SettingsDep) -> None:
    auth_service.sign_out(db, session_token(request, settings))
    clear_session_cookie(response, settings)


@router.get("/me", response_model=UserRead, responses=UNAUTHORIZED)
def current_user(user: CurrentUser, response: Response) -> UserRead:
    response.headers["Cache-Control"] = "no-store"
    return UserRead.model_validate(user)


@router.patch("/me", response_model=UserRead, responses=UNAUTHORIZED)
def update_current_user(body: ProfileUpdate, user: CurrentUser, db: DbSession) -> UserRead:
    changes = body.model_dump(exclude_unset=True)
    completed = changes.pop("onboarding_completed", False)
    return UserRead.model_validate(user_service.update_profile(db, user, changes, complete_onboarding=completed))
