from fastapi import APIRouter, Depends, HTTPException
from datetime import datetime
import logging
import smtplib

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session
from sqlalchemy.exc import IntegrityError

from app.core.jwt import create_access_token
from app.core.config import settings
from app.core.email import EmailNotConfiguredError, send_account_verification
from app.core.email_tokens import (
    TOKEN_PURPOSE_VERIFY,
    clear_inactive_pending_email,
    prepare_email_code,
    verify_email_code as check_email_code,
)
from app.core.security import hash_password, verify_password
from app.db.session import get_db
from app.models.email_token import EmailToken
from app.models.user import User
from app.models.workspace import Workspace
from app.models.workspace_member import WorkspaceMember
from app.api.workspace_users import _get_invitation
from app.schemas.user import (
    AccountVerificationResponse,
    InvitationRegistrationResponse,
    LoginRequest,
    TokenResponse,
    UserCreate,
    UserCreateWithInvitation,
    UserResponse,
    RegistrationPendingResponse,
    EmailCodeRequest,
    ResendVerificationRequest,
)


router = APIRouter(
    prefix="/api/auth",
    tags=["auth"],
)
logger = logging.getLogger(__name__)


def _send_verification(user: User, code: str) -> bool:
    try:
        send_account_verification(
            recipient=user.email,
            code=code,
            expires_minutes=settings.email_verification_expire_minutes,
        )
        return True
    except (EmailNotConfiguredError, OSError, smtplib.SMTPException):
        logger.warning("Email verification delivery failed for user_id=%s", user.id)
        return False


@router.post("/register", response_model=RegistrationPendingResponse)
def register(user_data: UserCreate, db: Session = Depends(get_db)):
    email = str(user_data.email).strip().lower()
    clear_inactive_pending_email(db, email)
    existing_email = db.scalar(select(User).where(func.lower(User.email) == email))
    pending_email = db.scalar(select(EmailToken.id).where(func.lower(EmailToken.pending_email) == email))
    if existing_email or pending_email:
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
        email_verification_required=True,
        onboarding_required=True,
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

        code, token_record = prepare_email_code(
            db, user_id=user.id, purpose=TOKEN_PURPOSE_VERIFY
        )

        db.commit()
        db.refresh(user)
    except IntegrityError as exc:
        db.rollback()
        if db.scalar(select(User.id).where(func.lower(User.email) == email)):
            raise HTTPException(status_code=409, detail="Email already registered") from exc
        if db.scalar(select(User.id).where(User.username == user_data.username)):
            raise HTTPException(status_code=409, detail="Username already registered") from exc
        raise
    except Exception:
        db.rollback()
        raise

    email_sent = _send_verification(user, code or "")
    return RegistrationPendingResponse(
        email=user.email,
        verification_required=True,
        email_sent=email_sent,
        resend_after_seconds=60,
    )


@router.post("/verify-email-code", response_model=AccountVerificationResponse)
def verify_email(payload: EmailCodeRequest, db: Session = Depends(get_db)):
    email = str(payload.email).strip().lower()
    user = db.scalar(select(User).where(func.lower(User.email) == email))
    if user is None or not user.email_verification_required or user.email_verified_at is not None:
        raise HTTPException(status_code=400, detail="Verification code is invalid or no longer needed")
    record = check_email_code(
        db, user_id=user.id, purpose=TOKEN_PURPOSE_VERIFY, code=payload.code
    )
    verified_at = datetime.utcnow()
    record.used_at = verified_at
    user.email_verified_at = verified_at
    user.last_login_at = verified_at
    access_token = create_access_token(user.id)
    db.commit()
    return AccountVerificationResponse(
        access_token=access_token,
        token_type="bearer",
        message="Email address verified",
    )


@router.post("/resend-verification", status_code=202)
def resend_verification(payload: ResendVerificationRequest, db: Session = Depends(get_db)):
    email = str(payload.email).strip().lower()
    user = db.scalar(select(User).where(func.lower(User.email) == email))
    if user is not None and user.email_verification_required and user.email_verified_at is None:
        code, _ = prepare_email_code(
            db,
            user_id=user.id,
            purpose=TOKEN_PURPOSE_VERIFY,
            enforce_cooldown=True,
        )
        db.commit()
        if code:
            _send_verification(user, code)
    return {
        "message": "If the account needs verification, an email will be sent.",
        # Keep this generic for existing and unknown addresses alike.
        "resend_after_seconds": 60,
    }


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

    if user.email_verification_required and user.email_verified_at is None:
        raise HTTPException(
            status_code=403,
            detail="Email verification is required before you can sign in",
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
    invitation = _get_invitation(db, payload.token, lock_workspace=True)
    email = str(payload.email).strip().lower()
    clear_inactive_pending_email(db, email)
    if email != invitation.email.lower():
        raise HTTPException(status_code=400, detail="Account email must match the invitation recipient")
    if db.scalar(select(User.id).where(func.lower(User.email) == email)):
        raise HTTPException(status_code=409, detail="Email already registered. Sign in and accept the invitation.")
    if db.scalar(select(EmailToken.id).where(func.lower(EmailToken.pending_email) == email)):
        raise HTTPException(status_code=409, detail="Email address is already pending verification")
    if db.scalar(select(User.id).where(User.username == payload.username)):
        raise HTTPException(status_code=409, detail="Username already registered")

    user = User(
        username=payload.username,
        email=email,
        first_name=payload.first_name.strip(),
        last_name=payload.last_name.strip(),
        password_hash=hash_password(payload.password),
        last_login_at=datetime.utcnow(),
        # The invitation link is single-use, expires, and is bound to this
        # exact recipient email, so it proves ownership of that address.
        email_verified_at=datetime.utcnow(),
        onboarding_required=True,
    )
    try:
        db.add(user)
        db.flush()
        personal_workspace = Workspace(name=f"{user.username}'s Workspace", created_by=user.id)
        db.add(personal_workspace)
        db.flush()
        db.add(WorkspaceMember(workspace_id=personal_workspace.id, user_id=user.id, role="Admin"))
        db.add(WorkspaceMember(
            workspace_id=invitation.workspace_id, user_id=user.id,
            role=invitation.role, qualification=invitation.qualification,
        ))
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
    except IntegrityError as exc:
        db.rollback()
        if db.scalar(select(User.id).where(func.lower(User.email) == email)):
            raise HTTPException(status_code=409, detail="Email already registered. Sign in and accept the invitation.") from exc
        if db.scalar(select(User.id).where(User.username == payload.username)):
            raise HTTPException(status_code=409, detail="Username already registered") from exc
        raise HTTPException(status_code=409, detail="Invitation is no longer available") from exc
    except Exception:
        db.rollback()
        raise
