from fastapi import APIRouter, Depends
from fastapi import File, HTTPException, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.dependencies import get_current_user
from app.core.avatar_storage import MAX_AVATAR_BYTES, InvalidAvatar, delete_avatar_file, resolve_avatar_file, save_avatar
from app.core.config import settings
from app.db.session import get_db
from app.models.user import User
from app.models.workspace import Workspace
from app.models.workspace_member import WorkspaceMember
from app.models.user_preferences import UserPreferences
from app.core.security import hash_password, verify_password
from app.schemas.user import ChangePasswordRequest, UserProfileUpdate, UserResponse
from app.schemas.user_preferences import DEFAULT_NOTIFICATIONS, UserPreferencesResponse, UserPreferencesUpdate
from app.schemas.workspace import WorkspaceMembershipResponse


router = APIRouter(
    prefix="/api/users",
    tags=["users"],
)


@router.get("/me", response_model=UserResponse)
def get_me(
    current_user: User = Depends(get_current_user),
):
    return current_user


@router.get("/me/avatar")
def get_my_avatar(current_user: User = Depends(get_current_user)):
    return avatar_file_response(current_user.avatar_path)


def avatar_file_response(avatar_path: str | None) -> FileResponse:
    if not avatar_path:
        raise HTTPException(status_code=404, detail="Profile photo not found")
    try:
        path = resolve_avatar_file(settings.media_root, avatar_path)
    except InvalidAvatar as exc:
        raise HTTPException(status_code=404, detail="Profile photo not found") from exc
    if not path.is_file():
        raise HTTPException(status_code=404, detail="Profile photo not found")
    return FileResponse(
        path,
        media_type="image/webp",
        headers={"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"},
    )


@router.post("/me/avatar", response_model=UserResponse)
async def upload_my_avatar(
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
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
    current_user: User = Depends(get_current_user),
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
        select(Workspace, WorkspaceMember.role)
        .join(WorkspaceMember, Workspace.id == WorkspaceMember.workspace_id)
        .where(WorkspaceMember.user_id == current_user.id)
        .order_by(Workspace.id)
    )

    results = db.execute(statement).all()

    return [
        {
            "workspace": workspace,
            "role": role,
        }
        for workspace, role in results
    ]
