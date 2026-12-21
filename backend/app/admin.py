from typing import Annotated

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict, StringConstraints
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert

from .auth import (
    PASSWORD_MAX_LENGTH,
    PASSWORD_MIN_LENGTH,
    AccountView,
    Admin,
    Credentials,
    password_hasher,
    require_admin,
)
from .db import Database
from .models import LabUser, UserRole

router = APIRouter(prefix="/api/admin/users", tags=["user administration"])


class AccountCreate(Credentials):
    name: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)
    ]
    role: UserRole


class RoleUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    role: UserRole


@router.get("")
def list_accounts(_admin: Admin, session: Database) -> list[AccountView]:
    return [
        AccountView.model_validate(account)
        for account in session.scalars(
            select(LabUser)
            .where(LabUser.password_hash.is_not(None))
            .order_by(LabUser.name, LabUser.id)
        )
    ]


@router.post("", status_code=201)
def create_account(body: AccountCreate, admin: Admin, session: Database) -> AccountView:
    password = body.password.get_secret_value()
    if not PASSWORD_MIN_LENGTH <= len(password) <= PASSWORD_MAX_LENGTH:
        raise HTTPException(
            422,
            f"Use a password with {PASSWORD_MIN_LENGTH} to {PASSWORD_MAX_LENGTH} characters.",
        )
    password_hash = password_hasher.hash(password)
    # Hold the admin's current role through the account write.
    current = session.get(
        LabUser, admin.id, populate_existing=True, with_for_update={"read": True}
    )
    if current is None:
        raise HTTPException(401, "Sign in to continue.")
    require_admin(current)
    account = session.scalar(
        insert(LabUser)
        .values(
            email=body.email.lower(),
            name=body.name,
            role=body.role,
            password_hash=password_hash,
        )
        .on_conflict_do_nothing(index_elements=[LabUser.email])
        .returning(LabUser)
    )
    if account is None:
        raise HTTPException(409, "An account with this email already exists.")

    result = AccountView.model_validate(account)
    session.commit()
    return result


@router.patch("/{account_id}")
def change_role(
    account_id: int, body: RoleUpdate, admin: Admin, session: Database
) -> AccountView:
    if account_id == admin.id:
        raise HTTPException(409, "Ask another admin to change your role.")

    # Lock both users in ID order so concurrent role changes cannot remove every admin.
    accounts = {
        account.id: account
        for account in session.scalars(
            select(LabUser)
            .where(
                LabUser.id.in_((admin.id, account_id)),
                LabUser.password_hash.is_not(None),
            )
            .order_by(LabUser.id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
    }
    current = accounts.get(admin.id)
    if current is None:
        raise HTTPException(401, "Sign in to continue.")
    require_admin(current)
    account = accounts.get(account_id)
    if account is None:
        raise HTTPException(404, "Account not found.")

    account.role = body.role
    result = AccountView.model_validate(account)
    session.commit()
    return result
