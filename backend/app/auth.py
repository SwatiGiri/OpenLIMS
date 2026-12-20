import hashlib
import os
import secrets
from datetime import UTC, datetime, timedelta
from typing import Annotated

from fastapi import APIRouter, Cookie, Depends, HTTPException, Response
from pwdlib import PasswordHash
from pydantic import BaseModel, ConfigDict, SecretStr, StringConstraints
from sqlalchemy import delete, select
from sqlalchemy.orm import undefer

from .db import Database
from .models import AuthSession, LabUser, UserRole
from .schemas import UserView

DEMO_MODE = os.getenv("OPENLIMS_DEMO_MODE") == "1"
DEMO_LAB_EMAIL = "lab-user@openlims.example"
DEMO_ADMIN_EMAIL = "admin@openlims.example"
DEMO_MANAGER_EMAIL = "manager@openlims.example"
DEMO_EMAILS = {DEMO_LAB_EMAIL, DEMO_ADMIN_EMAIL, DEMO_MANAGER_EMAIL}
SESSION_COOKIE = "openlims_session"
SESSION_LIFETIME = timedelta(hours=12)
PASSWORD_MIN_LENGTH = 12
PASSWORD_MAX_LENGTH = 128
password_hasher = PasswordHash.recommended()
dummy_password_hash = password_hasher.hash(secrets.token_urlsafe(32))

router = APIRouter(prefix="/api/auth", tags=["authentication"])
Email = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True, max_length=254, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$"
    ),
]
SessionCookie = Annotated[str | None, Cookie(alias=SESSION_COOKIE)]


class Credentials(BaseModel):
    model_config = ConfigDict(extra="forbid")

    email: Email
    password: SecretStr


class AccountView(UserView):
    id: int
    email: str
    role: UserRole


def token_digest(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def may_sign_in(user: LabUser) -> bool:
    return DEMO_MODE or user.email not in DEMO_EMAILS


def current_user(session: Database, token: SessionCookie = None) -> LabUser:
    user = None
    if token:
        user = session.scalar(
            select(LabUser)
            .join(AuthSession, AuthSession.user_id == LabUser.id)
            .where(
                AuthSession.token_digest == token_digest(token),
                AuthSession.expires_at > datetime.now(UTC),
            )
        )
    if user is None or not may_sign_in(user):
        raise HTTPException(401, "Sign in to continue.")
    return user


CurrentUser = Annotated[LabUser, Depends(current_user)]


def require_lab_user(user: CurrentUser) -> LabUser:
    if user.role != UserRole.LAB_USER:
        raise HTTPException(403, "A lab user account is required for this action.")
    return user


def require_admin(user: CurrentUser) -> LabUser:
    if user.role != UserRole.ADMIN:
        raise HTTPException(403, "An admin account is required for this action.")
    return user


LabOperator = Annotated[LabUser, Depends(require_lab_user)]
Admin = Annotated[LabUser, Depends(require_admin)]


@router.get("/me")
def read_current_user(user: CurrentUser) -> AccountView:
    return AccountView.model_validate(user)


@router.post("/login")
def login(
    credentials: Credentials,
    response: Response,
    session: Database,
    previous_token: SessionCookie = None,
) -> AccountView:
    password = credentials.password.get_secret_value()
    if not 1 <= len(password) <= PASSWORD_MAX_LENGTH:
        raise HTTPException(401, "Email or password is incorrect.")

    account = session.scalar(
        select(LabUser)
        .where(LabUser.email == credentials.email.lower())
        .options(undefer(LabUser.password_hash))
    )
    stored_hash = account.password_hash if account else None
    valid = password_hasher.verify(password, stored_hash or dummy_password_hash)
    if account is None or not may_sign_in(account) or not stored_hash or not valid:
        raise HTTPException(401, "Email or password is incorrect.")

    now = datetime.now(UTC)
    session.execute(delete(AuthSession).where(AuthSession.expires_at <= now))
    if previous_token:
        session.execute(
            delete(AuthSession).where(
                AuthSession.token_digest == token_digest(previous_token)
            )
        )
    token = secrets.token_urlsafe(32)
    session.add(
        AuthSession(
            token_digest=token_digest(token),
            user_id=account.id,
            expires_at=now + SESSION_LIFETIME,
        )
    )
    result = AccountView.model_validate(account)
    session.commit()
    response.set_cookie(
        SESSION_COOKIE,
        token,
        max_age=int(SESSION_LIFETIME.total_seconds()),
        httponly=True,
        secure=not DEMO_MODE,
        samesite="strict",
    )
    return result


@router.post("/logout", status_code=204)
def logout(response: Response, session: Database, token: SessionCookie = None) -> None:
    if token:
        session.execute(
            delete(AuthSession).where(AuthSession.token_digest == token_digest(token))
        )
        session.commit()
    response.delete_cookie(
        SESSION_COOKIE, httponly=True, secure=not DEMO_MODE, samesite="strict"
    )
