from fastapi import APIRouter, Depends, HTTPException
from datetime import datetime

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.core.jwt import create_access_token
from app.core.security import hash_password, verify_password
from app.db.session import get_db
from app.models.user import User
from app.models.workspace import Workspace
from app.models.workspace_member import WorkspaceMember
from app.api.workspace_users import _get_invitation
from app.schemas.user import (
    InvitationRegistrationResponse,
    LoginRequest,
    TokenResponse,
    UserCreate,
    UserCreateWithInvitation,
    UserResponse,
)


router = APIRouter(
    prefix="/api/auth",
    tags=["auth"],
)


@router.post("/register", response_model=UserResponse)
def register(user_data: UserCreate, db: Session = Depends(get_db)):
    email = str(user_data.email).strip().lower()
    existing_email = db.scalar(select(User).where(func.lower(User.email) == email))
    if existing_email:
        raise HTTPException(status_code=409, detail="Email already registered")

    existing_username = db.scalar(select(User).where(User.username == user_data.username))
    if existing_username:
        raise HTTPException(status_code=409, detail="Username already registered")

    user = User(
        username=user_data.username,
        email=email,
        first_name=user_data.first_name,
        last_name=user_data.last_name,
        password_hash=hash_password(user_data.password),
    )

    try:
        db.add(user)
        db.flush()

        workspace = Workspace(
            name=f"{user.username}'s Workspace",
            created_by=user.id,
        )
        db.add(workspace)
        db.flush()

        membership = WorkspaceMember(
            workspace_id=workspace.id,
            user_id=user.id,
            role="Admin",
        )
        db.add(membership)

        db.commit()
        db.refresh(user)
        return user
    except Exception:
        db.rollback()
        raise


@router.post("/login", response_model=TokenResponse)
def login(
    login_data: LoginRequest,
    db: Session = Depends(get_db),
):
    user = db.scalar(
        select(User).where(
            or_(
                func.lower(User.email) == login_data.identifier.strip().lower(),
                User.username == login_data.identifier,
            )
        )
    )

    if not user or not verify_password(
        login_data.password,
        user.password_hash,
    ):
        raise HTTPException(
            status_code=401,
            detail="Invalid email or username or password",
        )

    user.last_login_at = datetime.utcnow()
    db.commit()

    access_token = create_access_token(user.id)

    return TokenResponse(
        access_token=access_token,
        token_type="bearer",
    )


@router.post("/register-with-invitation", response_model=InvitationRegistrationResponse, status_code=201)
def register_with_invitation(
    payload: UserCreateWithInvitation,
    db: Session = Depends(get_db),
):
    invitation = _get_invitation(db, payload.token)
    email = str(payload.email).strip().lower()
    if email != invitation.email.lower():
        raise HTTPException(status_code=400, detail="Account email must match the invitation recipient")
    if db.scalar(select(User.id).where(func.lower(User.email) == email)):
        raise HTTPException(status_code=409, detail="Email already registered. Sign in and accept the invitation.")
    if db.scalar(select(User.id).where(User.username == payload.username)):
        raise HTTPException(status_code=409, detail="Username already registered")

    user = User(
        username=payload.username,
        email=email,
        first_name=payload.first_name.strip(),
        last_name=payload.last_name.strip(),
        password_hash=hash_password(payload.password),
        last_login_at=datetime.utcnow(),
    )
    try:
        db.add(user)
        db.flush()
        personal_workspace = Workspace(name=f"{user.username}'s Workspace", created_by=user.id)
        db.add(personal_workspace)
        db.flush()
        db.add(WorkspaceMember(workspace_id=personal_workspace.id, user_id=user.id, role="Admin"))
        db.add(WorkspaceMember(workspace_id=invitation.workspace_id, user_id=user.id, role="Member"))
        invitation.status = "Accepted"
        invitation.accepted_at = datetime.utcnow()
        access_token = create_access_token(user.id)
        db.commit()
        db.refresh(user)
        return InvitationRegistrationResponse(
            **UserResponse.model_validate(user).model_dump(),
            access_token=access_token,
            token_type="bearer",
        )
    except Exception:
        db.rollback()
        raise
