from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.dependencies import get_current_user
from app.db.session import get_db
from app.models.user import User
from app.models.workspace import Workspace
from app.models.workspace_member import WorkspaceMember
from app.models.invitation import WorkspaceInvitation
from app.schemas.workspace import WorkspaceCreate, WorkspaceMembershipResponse, WorkspaceSettingsResponse, WorkspaceUpdate
from app.schemas.workspace_users import WorkspaceMemberResponse


router = APIRouter(prefix="/api/workspaces", tags=["workspaces"])


@router.post("", response_model=WorkspaceMembershipResponse, status_code=201)
def create_workspace(
    payload: WorkspaceCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    workspace = Workspace(name=payload.name, created_by=current_user.id)
    db.add(workspace)
    db.flush()
    membership = WorkspaceMember(
        workspace_id=workspace.id,
        user_id=current_user.id,
        role="Admin",
    )
    db.add(membership)
    db.commit()
    db.refresh(workspace)
    return {"workspace": workspace, "role": membership.role}


def _membership_or_404(db: Session, workspace_id: int, user_id: int) -> WorkspaceMember:
    membership = db.scalar(select(WorkspaceMember).where(
        WorkspaceMember.workspace_id == workspace_id,
        WorkspaceMember.user_id == user_id,
    ))
    if membership is None:
        raise HTTPException(status_code=404, detail="Workspace not found")
    return membership


def _lock_workspace_for_admin(db: Session, workspace_id: int, user_id: int) -> tuple[Workspace, WorkspaceMember]:
    workspace = db.scalar(select(Workspace).where(Workspace.id == workspace_id).with_for_update())
    if workspace is None:
        raise HTTPException(status_code=404, detail="Workspace not found")
    membership = _membership_or_404(db, workspace_id, user_id)
    if membership.role != "Admin":
        raise HTTPException(status_code=403, detail="Workspace Admin role required")
    return workspace, membership


def _workspace_settings(db: Session, workspace: Workspace, membership: WorkspaceMember):
    member_count = db.scalar(select(func.count()).select_from(WorkspaceMember).where(
        WorkspaceMember.workspace_id == workspace.id
    )) or 0
    admin_count = db.scalar(select(func.count()).select_from(WorkspaceMember).where(
        WorkspaceMember.workspace_id == workspace.id,
        WorkspaceMember.role == "Admin",
    )) or 0
    pending_count = None
    if membership.role == "Admin":
        pending_count = db.scalar(select(func.count()).select_from(WorkspaceInvitation).where(
            WorkspaceInvitation.workspace_id == workspace.id,
            WorkspaceInvitation.status == "Pending",
        )) or 0
    return {
        "id": workspace.id,
        "name": workspace.name,
        "description": workspace.description,
        "time_zone": workspace.time_zone,
        "working_days": workspace.working_days,
        "daily_work_hours": workspace.daily_work_hours,
        "project_creation_policy": workspace.project_creation_policy,
        "created_by": workspace.created_by,
        "created_at": workspace.created_at,
        "updated_at": workspace.updated_at,
        "current_user_role": membership.role,
        "member_count": member_count,
        "admin_count": admin_count,
        "regular_member_count": member_count - admin_count,
        "current_user_qualification": membership.qualification,
        "pending_invitation_count": pending_count,
    }


@router.get("/{workspace_id}", response_model=WorkspaceSettingsResponse)
def get_workspace_settings(
    workspace_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    membership = _membership_or_404(db, workspace_id, current_user.id)
    workspace = db.get(Workspace, workspace_id)
    if workspace is None:
        raise HTTPException(status_code=404, detail="Workspace not found")
    return _workspace_settings(db, workspace, membership)


@router.patch("/{workspace_id}", response_model=WorkspaceSettingsResponse)
def update_workspace_settings(
    workspace_id: int,
    payload: WorkspaceUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    workspace, membership = _lock_workspace_for_admin(db, workspace_id, current_user.id)
    changes = payload.model_dump(exclude_unset=True, mode="json")
    for field, value in changes.items():
        setattr(workspace, field, value)
    db.commit()
    db.refresh(workspace)
    return _workspace_settings(db, workspace, membership)




@router.get("/{workspace_id}/members", response_model=list[WorkspaceMemberResponse])
def list_workspace_members(
    workspace_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    access = db.scalar(select(WorkspaceMember.id).where(
        WorkspaceMember.workspace_id == workspace_id,
        WorkspaceMember.user_id == current_user.id,
    ))
    if access is None:
        raise HTTPException(status_code=404, detail="Workspace not found")
    rows = db.execute(
        select(WorkspaceMember, User)
        .join(User, User.id == WorkspaceMember.user_id)
        .where(WorkspaceMember.workspace_id == workspace_id)
        .order_by(func.lower(User.username), User.id)
    ).all()
    return [
        {
            "id": membership.id,
            "user_id": user.id,
            "username": user.username,
            "first_name": user.first_name,
            "last_name": user.last_name,
            "email": user.email,
            "role": membership.role,
            "qualification": membership.qualification,
            "joined_at": membership.joined_at,
            "last_login_at": user.last_login_at,
            "avatar_url": f"/api/workspaces/{workspace_id}/members/{membership.id}/avatar" if user.avatar_path else None,
            "updated_at": user.updated_at,
        }
        for membership, user in rows
    ]
