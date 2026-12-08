from fastapi import APIRouter, Depends
from fastapi import File, HTTPException, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from datetime import datetime
from pathlib import Path
import logging
import smtplib

from app.api.dependencies import get_authenticated_user, get_current_user
from app.core.avatar_storage import MAX_AVATAR_BYTES, InvalidAvatar, delete_avatar_file, resolve_avatar_file, save_avatar
from app.core.config import settings
from app.core.email import EmailNotConfiguredError, send_email_change_confirmation
from app.core.email_tokens import (
    TOKEN_PURPOSE_CHANGE,
    clear_inactive_pending_email,
    get_pending_email_code,
    prepare_email_code,
    resend_after_seconds,
    verify_email_code as check_email_code,
)
from app.db.session import get_db
from app.models.user import User
from app.models.email_token import EmailToken
from app.models.workspace import Workspace
from app.models.workspace_member import WorkspaceMember
from app.models.user_preferences import UserPreferences
from app.core.security import hash_password, verify_password
from app.schemas.user import (
    ChangePasswordRequest,
    EmailChangeRequest,
    EmailCodeOnlyRequest,
    PendingEmailChangeResponse,
    UserOnboardingResponse,
    UserOnboardingUpdate,
    UserProfileUpdate,
    UserResponse,
)
from app.schemas.user_preferences import DEFAULT_NOTIFICATIONS, UserPreferencesResponse, UserPreferencesUpdate
from app.schemas.workspace import WorkspaceMembershipResponse


router = APIRouter(
    prefix="/api/users",
    tags=["users"],
)
logger = logging.getLogger(__name__)


def _send_email_change_code(email: str, code: str) -> None:
    send_email_change_confirmation(
        recipient=email,
        code=code,
        expires_minutes=settings.email_verification_expire_minutes,
    )


@router.post("/me/email-change/request", status_code=202)
def request_email_change(
    payload: EmailChangeRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    email = str(payload.email).strip().lower()
    if not verify_password(payload.current_password, current_user.password_hash):
        raise HTTPException(status_code=400, detail="Current password is incorrect")
    if email == current_user.email.lower():
        raise HTTPException(status_code=409, detail="New email must be different from the current email")
    clear_inactive_pending_email(db, email)
    if db.scalar(select(User.id).where(func.lower(User.email) == email, User.id != current_user.id)):
        raise HTTPException(status_code=409, detail="Email address is already in use")
    if db.scalar(select(EmailToken.user_id).where(
        func.lower(EmailToken.pending_email) == email,
        EmailToken.user_id != current_user.id,
    )):
        raise HTTPException(status_code=409, detail="Email address is already pending verification")

    code, token_record = prepare_email_code(
        db,
        user_id=current_user.id,
        purpose=TOKEN_PURPOSE_CHANGE,
        pending_email=email,
        enforce_cooldown=True,
    )
    if code is None:
        raise HTTPException(status_code=429, detail="Please wait before requesting another verification code")
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(status_code=409, detail="Email address is already pending verification") from exc

    try:
        _send_email_change_code(email, code or "")
    except (EmailNotConfiguredError, OSError, smtplib.SMTPException) as exc:
        logger.warning("Email change confirmation delivery failed for user_id=%s", current_user.id)
        raise HTTPException(status_code=502, detail="Confirmation email could not be delivered. Please try again.") from exc
    return {
        "message": "A verification code was sent to the new email address",
        "resend_after_seconds": resend_after_seconds(token_record),
    }


@router.get("/me/email-change/pending", response_model=PendingEmailChangeResponse)
def pending_email_change(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    record = get_pending_email_code(db, user_id=current_user.id, purpose=TOKEN_PURPOSE_CHANGE)
    if record is None or record.pending_email is None or record.used_at is not None:
        return PendingEmailChangeResponse()
    if record.expires_at <= datetime.utcnow():
        record.pending_email = None
        db.commit()
        return PendingEmailChangeResponse()
    return PendingEmailChangeResponse(
        pending_email=record.pending_email,
        expires_at=record.expires_at,
        resend_after_seconds=resend_after_seconds(record),
    )


@router.post("/me/email-change/resend-code", status_code=202)
def resend_email_change_code(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    record = get_pending_email_code(db, user_id=current_user.id, purpose=TOKEN_PURPOSE_CHANGE)
    if record is None or record.pending_email is None or record.used_at is not None:
        raise HTTPException(status_code=404, detail="There is no pending email change")
    if record.expires_at <= datetime.utcnow():
        record.pending_email = None
        db.commit()
        raise HTTPException(status_code=410, detail="Email change request has expired. Start again.")
    email = record.pending_email
    clear_inactive_pending_email(db, email)
    if db.scalar(select(User.id).where(func.lower(User.email) == email.lower(), User.id != current_user.id)):
        raise HTTPException(status_code=409, detail="Email address is already in use")
    code, token_record = prepare_email_code(
        db,
        user_id=current_user.id,
        purpose=TOKEN_PURPOSE_CHANGE,
        pending_email=email,
        enforce_cooldown=True,
    )
    if code is None:
        raise HTTPException(status_code=429, detail="Please wait before requesting another code")
    db.commit()
    try:
        _send_email_change_code(email, code)
    except (EmailNotConfiguredError, OSError, smtplib.SMTPException) as exc:
        logger.warning("Email change code delivery failed for user_id=%s", current_user.id)
        raise HTTPException(status_code=502, detail="Verification code could not be delivered. Please try again later.") from exc
    return {
        "message": "A new verification code was sent. The previous code is no longer valid.",
        "resend_after_seconds": resend_after_seconds(token_record),
    }


@router.post("/me/email-change/cancel", status_code=204)
def cancel_email_change(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    record = get_pending_email_code(db, user_id=current_user.id, purpose=TOKEN_PURPOSE_CHANGE)
    if record and record.used_at is None:
        record.used_at = datetime.utcnow()
        record.pending_email = None
        db.commit()


@router.post("/me/email-change/confirm-code", response_model=UserResponse)
def confirm_email_change(
    payload: EmailCodeOnlyRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    record = get_pending_email_code(db, user_id=current_user.id, purpose=TOKEN_PURPOSE_CHANGE)
    if record is None or not record.pending_email:
        raise HTTPException(status_code=400, detail="There is no pending email change")
    pending_email = record.pending_email
    record = check_email_code(
        db,
        user_id=current_user.id,
        purpose=TOKEN_PURPOSE_CHANGE,
        code=payload.code,
        pending_email=pending_email,
    )
    if db.scalar(select(User.id).where(
        func.lower(User.email) == pending_email.lower(),
        User.id != current_user.id,
    )):
        raise HTTPException(status_code=409, detail="Email address is already in use")

    current_user.email = pending_email
    current_user.email_verified_at = datetime.utcnow()
    record.used_at = datetime.utcnow()
    record.pending_email = None
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(status_code=409, detail="Email address is already in use") from exc
    db.refresh(current_user)
    return current_user


@router.get("/me", response_model=UserResponse)
def get_me(
    current_user: User = Depends(get_authenticated_user),
):
    return current_user


def _get_personal_workspace(db: Session, user_id: int) -> Workspace:
    workspace = db.scalar(
        select(Workspace)
        .join(WorkspaceMember, WorkspaceMember.workspace_id == Workspace.id)
        .where(
            Workspace.created_by == user_id,
            WorkspaceMember.user_id == user_id,
            WorkspaceMember.role == "Admin",
        )
        .order_by(Workspace.id)
        .limit(1)
    )
    if workspace is None:
        raise HTTPException(status_code=404, detail="Personal Workspace not found")
    return workspace


def _onboarding_response(user: User, workspace: Workspace) -> UserOnboardingResponse:
    return UserOnboardingResponse(
        first_name=user.first_name or "",
        last_name=user.last_name or "",
        about_me=user.about_me,
        purposes=user.onboarding_purposes or [],
        avatar_url=user.avatar_url,
        onboarding_completed=user.onboarding_completed,
        onboarding_required=user.onboarding_required,
        workspace=workspace,
    )


@router.get("/me/onboarding", response_model=UserOnboardingResponse)
def get_my_onboarding(
    current_user: User = Depends(get_authenticated_user),
    db: Session = Depends(get_db),
):
    workspace = _get_personal_workspace(db, current_user.id)
    return _onboarding_response(current_user, workspace)


@router.put("/me/onboarding", response_model=UserOnboardingResponse)
def save_my_onboarding(
    payload: UserOnboardingUpdate,
    current_user: User = Depends(get_authenticated_user),
    db: Session = Depends(get_db),
):
    workspace = _get_personal_workspace(db, current_user.id)
    current_user.first_name = payload.first_name
    current_user.last_name = payload.last_name
    current_user.about_me = payload.about_me
    current_user.onboarding_purposes = payload.purposes
    workspace.name = payload.workspace_name
    workspace.team_type = payload.team_type
    workspace.team_size = payload.team_size
    workspace.workspace_type = payload.workspace_type
    workspace.description = payload.workspace_description
    if payload.complete:
        if current_user.onboarding_completed_at is None:
            current_user.onboarding_completed_at = datetime.utcnow()
        current_user.onboarding_required = False

    try:
        db.commit()
    except Exception as exc:
        db.rollback()
        logger.exception("Onboarding update failed for user_id=%s", current_user.id)
        raise HTTPException(status_code=500, detail="Onboarding data could not be saved") from exc

    db.refresh(current_user)
    db.refresh(workspace)
    return _onboarding_response(current_user, workspace)


@router.get("/me/avatar")
def get_my_avatar(current_user: User = Depends(get_authenticated_user)):
    return avatar_file_response(current_user.avatar_path)


def avatar_file_response(
    avatar_path: str | None,
    *,
    media_root: Path | None = None,
    missing_detail: str = "Profile photo not found",
) -> FileResponse:
    if not avatar_path:
        raise HTTPException(status_code=404, detail=missing_detail)
    try:
        path = resolve_avatar_file(media_root or settings.media_root, avatar_path)
    except InvalidAvatar as exc:
        raise HTTPException(status_code=404, detail=missing_detail) from exc
    if not path.is_file():
        raise HTTPException(status_code=404, detail=missing_detail)
    return FileResponse(
        path,
        media_type="image/webp",
        headers={"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"},
    )


@router.post("/me/avatar", response_model=UserResponse)
async def upload_my_avatar(
    file: UploadFile = File(...),
    current_user: User = Depends(get_authenticated_user),
    db: Session = Depends(get_db),
):
    if file.size is not None and file.size > MAX_AVATAR_BYTES:
        raise HTTPException(status_code=413, detail="Profile photos must be 5 MB or smaller")
    content = await file.read(MAX_AVATAR_BYTES + 1)
    await file.close()
    if len(content) > MAX_AVATAR_BYTES:
        raise HTTPException(status_code=413, detail="Profile photos must be 5 MB or smaller")
    try:
        new_path = save_avatar(content, settings.media_root)
    except InvalidAvatar as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    old_path = current_user.avatar_path
    current_user.avatar_path = new_path
    try:
        db.commit()
    except Exception:
        db.rollback()
        delete_avatar_file(settings.media_root, new_path)
        raise
    if old_path:
        delete_avatar_file(settings.media_root, old_path)
    db.refresh(current_user)
    return current_user


@router.delete("/me/avatar", response_model=UserResponse)
def delete_my_avatar(
    current_user: User = Depends(get_authenticated_user),
    db: Session = Depends(get_db),
):
    old_path = current_user.avatar_path
    if not old_path:
        return current_user
    current_user.avatar_path = None
    db.commit()
    delete_avatar_file(settings.media_root, old_path)
    db.refresh(current_user)
    return current_user


@router.patch("/me", response_model=UserResponse)
def update_me(
    payload: UserProfileUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    current_user.first_name = payload.first_name
    current_user.last_name = payload.last_name
    if "about_me" in payload.model_fields_set:
        current_user.about_me = payload.about_me
    db.commit()
    db.refresh(current_user)
    return current_user


@router.post("/me/change-password", status_code=status.HTTP_204_NO_CONTENT)
def change_password(
    payload: ChangePasswordRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not verify_password(payload.current_password, current_user.password_hash):
        raise HTTPException(status_code=400, detail="Current password is incorrect")
    current_user.password_hash = hash_password(payload.new_password)
    db.commit()


def _get_or_create_preferences(db: Session, user_id: int) -> UserPreferences:
    preferences = db.get(UserPreferences, user_id)
    if preferences is None:
        preferences = UserPreferences(user_id=user_id, notifications=dict(DEFAULT_NOTIFICATIONS))
        db.add(preferences)
        db.commit()
        db.refresh(preferences)
    return preferences


@router.get("/me/preferences", response_model=UserPreferencesResponse)
def get_my_preferences(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return _get_or_create_preferences(db, current_user.id)


@router.patch("/me/preferences", response_model=UserPreferencesResponse)
def update_my_preferences(
    payload: UserPreferencesUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    preferences = _get_or_create_preferences(db, current_user.id)
    preferences.notifications = payload.notifications.model_dump()
    db.commit()
    db.refresh(preferences)
    return preferences


@router.get("/me/workspaces", response_model=list[WorkspaceMembershipResponse])
def get_my_workspaces(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    statement = (
        select(Workspace, WorkspaceMember.role, WorkspaceMember.qualification)
        .join(WorkspaceMember, Workspace.id == WorkspaceMember.workspace_id)
        .where(WorkspaceMember.user_id == current_user.id)
        .order_by(Workspace.id)
    )

    results = db.execute(statement).all()

    return [
        {
            "workspace": workspace,
            "role": role,
            "qualification": qualification,
        }
        for workspace, role, qualification in results
    ]
