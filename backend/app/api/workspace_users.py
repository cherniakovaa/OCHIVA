from datetime import datetime, timedelta
import smtplib
import hashlib
import secrets

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.api.dependencies import get_authenticated_user, get_current_user
from app.api.users import avatar_file_response
from app.core.config import settings
from app.core.email import EmailNotConfiguredError, send_workspace_invitation
from app.db.session import get_db
from app.models.invitation import WorkspaceInvitation
from app.models.project import Project
from app.models.project_member import ProjectMember
from app.models.user import User
from app.models.workspace import Workspace
from app.models.workspace_member import WorkspaceMember, WorkspaceQualification
from app.schemas.project import PROJECT_HEAD_WORKSPACE_ROLES
from app.schemas.workspace_users import (
    InvitationCreate,
    InvitationCreated,
    InvitationResponse,
    InvitationValidation,
    QualificationCreate,
    RoleUpdate,
    TimeSpentStats,
    WorkspaceActivityStats,
    WorkspaceMemberResponse,
)
from app.schemas.workspace_users import InvitationAcceptance

router = APIRouter(tags=["workspace users"])
TOKEN_LIFETIME = timedelta(days=7)
RECENT_ACTIVITY_DAYS = 30
DEFAULT_QUALIFICATIONS = {
    "Employee": (
        "Frontend Developer", "Backend Developer", "Full Stack Developer", "Mobile Developer",
        "Software Developer", "Game Developer", "DevOps Engineer", "UI/UX Designer",
        "Data Analyst", "Database Engineer", "System Analyst", "AI/ML Engineer",
    ),
    "Tester": (
        "Manual QA Tester", "QA Automation Engineer", "API Tester", "Performance Tester",
        "Security Tester", "Mobile QA Tester", "Game Tester",
    ),
}


def _member_or_404(db: Session, workspace_id: int, user_id: int) -> WorkspaceMember:
    member = db.scalar(select(WorkspaceMember).where(
        WorkspaceMember.workspace_id == workspace_id,
        WorkspaceMember.user_id == user_id,
    ))
    if member is None:
        raise HTTPException(status_code=404, detail="Workspace not found")
    return member


def _require_admin(db: Session, workspace_id: int, user_id: int) -> WorkspaceMember:
    member = _member_or_404(db, workspace_id, user_id)
    if member.role != "Admin":
        raise HTTPException(status_code=403, detail="Workspace Admin role required")
    return member


def _lock_admin_change(db: Session, workspace_id: int, user_id: int) -> None:
    workspace = db.scalar(
        select(Workspace).where(Workspace.id == workspace_id).with_for_update()
    )
    if workspace is None:
        raise HTTPException(status_code=404, detail="Workspace not found")
    _require_admin(db, workspace_id, user_id)


def _qualification_catalog(db: Session, workspace_id: int, *, custom_only: bool = False) -> dict[str, list[str]]:
    catalog = {role: [] if custom_only else list(names) for role, names in DEFAULT_QUALIFICATIONS.items()}
    items = db.scalars(select(WorkspaceQualification).where(
        WorkspaceQualification.workspace_id == workspace_id
    ).order_by(WorkspaceQualification.name_key))
    for item in items:
        catalog[item.role].append(item.name)
    return catalog


def _validate_qualification(db: Session, workspace_id: int, role: str, name: str | None) -> str | None:
    if role not in DEFAULT_QUALIFICATIONS:
        if name is not None:
            raise HTTPException(status_code=422, detail="This role does not use qualifications")
        return None
    if not name or not name.strip():
        raise HTTPException(status_code=422, detail="Choose a qualification for this role")
    canonical = next((item for item in _qualification_catalog(db, workspace_id)[role]
                      if item.casefold() == name.strip().casefold()), None)
    if canonical is None:
        raise HTTPException(status_code=422, detail="Qualification is unavailable for this role in this Workspace")
    return canonical


@router.get("/api/workspaces/{workspace_id}/qualifications", response_model=dict[str, list[str]])
def list_qualifications(workspace_id: int, current_user: User = Depends(get_current_user),
                        db: Session = Depends(get_db), custom_only: bool = False):
    _require_admin(db, workspace_id, current_user.id)
    return _qualification_catalog(db, workspace_id, custom_only=custom_only)


@router.post("/api/workspaces/{workspace_id}/qualifications", response_model=str, status_code=201)
def create_qualification(workspace_id: int, payload: QualificationCreate,
                         current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    _lock_admin_change(db, workspace_id, current_user.id)
    name = " ".join(payload.name.split())
    if not name:
        raise HTTPException(status_code=422, detail="Enter a qualification name")
    key = name.casefold()
    if any(item.casefold() == key for item in _qualification_catalog(db, workspace_id)[payload.role]):
        raise HTTPException(status_code=409, detail="This qualification already exists for the selected role")
    db.add(WorkspaceQualification(workspace_id=workspace_id, role=payload.role, name=name, name_key=key))
    db.commit()
    return name


@router.delete("/api/workspaces/{workspace_id}/qualifications", status_code=status.HTTP_204_NO_CONTENT)
def delete_qualification(workspace_id: int, payload: QualificationCreate,
                         current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    _lock_admin_change(db, workspace_id, current_user.id)
    key = " ".join(payload.name.split()).casefold()
    if any(name.casefold() == key for name in DEFAULT_QUALIFICATIONS[payload.role]):
        raise HTTPException(status_code=403, detail="Standard qualifications cannot be deleted")
    qualification = db.scalar(select(WorkspaceQualification).where(
        WorkspaceQualification.workspace_id == workspace_id,
        WorkspaceQualification.role == payload.role,
        WorkspaceQualification.name_key == key,
    ))
    if qualification is None:
        raise HTTPException(status_code=404, detail="Custom qualification not found")
    if db.scalar(select(WorkspaceInvitation.id).where(
        WorkspaceInvitation.workspace_id == workspace_id,
        WorkspaceInvitation.role == qualification.role,
        WorkspaceInvitation.qualification == qualification.name,
        WorkspaceInvitation.status == "Pending",
        WorkspaceInvitation.expires_at > datetime.utcnow(),
    ).limit(1)) is not None:
        raise HTTPException(status_code=409, detail="Revoke pending invitations using this qualification before deleting it")
    if db.scalar(select(WorkspaceMember.id).where(
        WorkspaceMember.workspace_id == workspace_id,
        WorkspaceMember.role == qualification.role,
        WorkspaceMember.qualification == qualification.name,
    ).limit(1)) is not None:
        raise HTTPException(status_code=409, detail="Reassign members using this qualification before deleting it")
    db.delete(qualification)
    db.commit()


def _token_hash(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def _get_invitation(db: Session, token: str, *, require_pending: bool = True,
                    lock_workspace: bool = False) -> WorkspaceInvitation:
    token_hash = _token_hash(token)
    if lock_workspace:
        db.scalar(select(Workspace.id).join(
            WorkspaceInvitation, WorkspaceInvitation.workspace_id == Workspace.id
        ).where(WorkspaceInvitation.token_hash == token_hash).with_for_update(of=Workspace))
    invitation = db.scalar(select(WorkspaceInvitation).where(
        WorkspaceInvitation.token_hash == token_hash
    ))
    if invitation is None:
        raise HTTPException(status_code=404, detail="Invitation is invalid")
    if invitation.status == "Pending" and invitation.expires_at <= datetime.utcnow():
        invitation.status = "Expired"
        db.commit()
    if require_pending and invitation.status != "Pending":
        raise HTTPException(status_code=410, detail=f"Invitation is {invitation.status.lower()}")
    return invitation


def _get_workspace_member_profile(db: Session, workspace_id: int, member_id: int):
    row = db.execute(
        select(WorkspaceMember, User)
        .join(User, User.id == WorkspaceMember.user_id)
        .where(WorkspaceMember.workspace_id == workspace_id, WorkspaceMember.id == member_id)
    ).first()
    if row is None:
        raise HTTPException(status_code=404, detail="Workspace member not found")
    return row


@router.get("/api/workspaces/{workspace_id}/members/{member_id}", response_model=WorkspaceMemberResponse)
def get_workspace_member(
    workspace_id: int,
    member_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    _member_or_404(db, workspace_id, current_user.id)
    membership, user = _get_workspace_member_profile(db, workspace_id, member_id)
    return {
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


@router.get("/api/workspaces/{workspace_id}/members/{member_id}/avatar")
def get_workspace_member_avatar(
    workspace_id: int,
    member_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    _member_or_404(db, workspace_id, current_user.id)
    _, user = _get_workspace_member_profile(db, workspace_id, member_id)
    return avatar_file_response(user.avatar_path)


@router.patch("/api/workspaces/{workspace_id}/members/{member_id}/role", response_model=WorkspaceMemberResponse)
def update_workspace_member_role(
    workspace_id: int,
    member_id: int,
    payload: RoleUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    _lock_admin_change(db, workspace_id, current_user.id)
    membership = db.scalar(select(WorkspaceMember).where(
        WorkspaceMember.workspace_id == workspace_id,
        WorkspaceMember.id == member_id,
    ))
    if membership is None:
        raise HTTPException(status_code=404, detail="Workspace member not found")
    if membership.role in PROJECT_HEAD_WORKSPACE_ROLES and payload.role not in PROJECT_HEAD_WORKSPACE_ROLES:
        head_membership = db.scalar(select(ProjectMember.id).join(Project, Project.id == ProjectMember.project_id).where(
            Project.workspace_id == workspace_id,
            ProjectMember.user_id == membership.user_id,
            ProjectMember.is_project_head.is_(True),
        ).limit(1))
        if head_membership is not None:
            raise HTTPException(status_code=409, detail="Change the project's head designation before assigning this Workspace role")
    if membership.role == "Admin" and payload.role != "Admin":
        admins = db.scalar(select(func.count()).select_from(WorkspaceMember).where(
            WorkspaceMember.workspace_id == workspace_id,
            WorkspaceMember.role == "Admin",
        )) or 0
        if admins <= 1:
            raise HTTPException(status_code=409, detail="The last Workspace Admin cannot be demoted")
    membership.qualification = _validate_qualification(db, workspace_id, payload.role, payload.qualification)
    membership.role = payload.role
    db.commit()
    return get_workspace_member(workspace_id, member_id, current_user, db)


@router.delete("/api/workspaces/{workspace_id}/members/{member_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_workspace_member(
    workspace_id: int,
    member_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    _lock_admin_change(db, workspace_id, current_user.id)
    membership = db.scalar(select(WorkspaceMember).where(
        WorkspaceMember.workspace_id == workspace_id,
        WorkspaceMember.id == member_id,
    ).with_for_update())
    if membership is None:
        raise HTTPException(status_code=404, detail="Workspace member not found")
    if membership.role == "Admin":
        admins = db.scalar(select(func.count()).select_from(WorkspaceMember).where(
            WorkspaceMember.workspace_id == workspace_id,
            WorkspaceMember.role == "Admin",
        )) or 0
        if admins <= 1:
            raise HTTPException(status_code=409, detail="The last Workspace Admin cannot be removed")
    project_ids = select(Project.id).where(Project.workspace_id == workspace_id)
    owns_project = db.scalar(select(ProjectMember.id).where(
        ProjectMember.project_id.in_(project_ids),
        ProjectMember.user_id == membership.user_id,
        ProjectMember.is_project_head.is_(True),
    ).limit(1))
    if owns_project is not None:
        raise HTTPException(status_code=409, detail="Change the member's project head designation before removing them from this workspace")
    db.execute(delete(ProjectMember).where(
        ProjectMember.project_id.in_(project_ids),
        ProjectMember.user_id == membership.user_id,
    ))
    db.delete(membership)
    db.commit()


@router.post("/api/workspaces/{workspace_id}/invitations", response_model=InvitationCreated, status_code=201)
def create_invitation(
    workspace_id: int,
    payload: InvitationCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    _lock_admin_change(db, workspace_id, current_user.id)
    qualification = _validate_qualification(db, workspace_id, payload.role, payload.qualification)
    email = str(payload.email).strip().lower()
    if db.scalar(select(WorkspaceMember.id).join(User).where(
        WorkspaceMember.workspace_id == workspace_id, func.lower(User.email) == email
    )):
        raise HTTPException(status_code=409, detail="This user is already a Workspace member")
    existing = db.scalar(select(WorkspaceInvitation).where(
        WorkspaceInvitation.workspace_id == workspace_id,
        func.lower(WorkspaceInvitation.email) == email,
        WorkspaceInvitation.status == "Pending",
    ))
    if existing and existing.expires_at > datetime.utcnow():
        raise HTTPException(status_code=409, detail="A pending invitation already exists for this email")
    if existing:
        existing.status = "Expired"
    token = secrets.token_urlsafe(32)
    invitation = WorkspaceInvitation(
        workspace_id=workspace_id,
        email=email,
        invited_by=current_user.id,
        role=payload.role,
        qualification=qualification,
        token_hash=_token_hash(token),
        status="Pending",
        expires_at=datetime.utcnow() + TOKEN_LIFETIME,
    )
    db.add(invitation)
    db.commit()
    db.refresh(invitation)
    invitation_url = f"{settings.frontend_url.rstrip('/')}/invite/{token}"
    workspace = db.get(Workspace, workspace_id)
    try:
        send_workspace_invitation(
            recipient=email,
            workspace_name=workspace.name if workspace else "OCHIVA Workspace",
            invitation_url=invitation_url,
        )
    except EmailNotConfiguredError as exc:
        invitation.status = "Revoked"
        db.commit()
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except (OSError, smtplib.SMTPException) as exc:
        invitation.status = "Revoked"
        db.commit()
        raise HTTPException(status_code=502, detail="Invitation email could not be delivered. Check SMTP settings and try again.") from exc
    return {
        "id": invitation.id,
        "workspace_id": workspace_id,
        "email": invitation.email,
        "role": invitation.role,
        "qualification": invitation.qualification,
        "status": invitation.status,
        "created_at": invitation.created_at,
        "expires_at": invitation.expires_at,
        "email_sent": True,
    }


@router.get("/api/workspaces/{workspace_id}/invitations", response_model=list[InvitationResponse])
def list_invitations(
    workspace_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    _require_admin(db, workspace_id, current_user.id)
    invitations = db.scalars(select(WorkspaceInvitation).where(
        WorkspaceInvitation.workspace_id == workspace_id
    ).order_by(WorkspaceInvitation.created_at.desc())).all()
    now = datetime.utcnow()
    for item in invitations:
        if item.status == "Pending" and item.expires_at <= now:
            item.status = "Expired"
    db.commit()
    return invitations


@router.post("/api/workspaces/{workspace_id}/invitations/{invitation_id}/revoke", response_model=InvitationResponse)
def revoke_invitation(
    workspace_id: int,
    invitation_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    _require_admin(db, workspace_id, current_user.id)
    invitation = db.scalar(select(WorkspaceInvitation).where(
        WorkspaceInvitation.workspace_id == workspace_id,
        WorkspaceInvitation.id == invitation_id,
    ))
    if invitation is None:
        raise HTTPException(status_code=404, detail="Invitation not found")
    if invitation.status != "Pending":
        raise HTTPException(status_code=409, detail=f"Invitation is already {invitation.status.lower()}")
    invitation.status = "Revoked"
    db.commit()
    db.refresh(invitation)
    return invitation


@router.get("/api/invitations/{token}", response_model=InvitationValidation)
def validate_invitation(token: str, db: Session = Depends(get_db)):
    invitation = _get_invitation(db, token)
    workspace = db.get(Workspace, invitation.workspace_id)
    if workspace is None:
        raise HTTPException(status_code=410, detail="Invitation workspace is no longer available")
    return {
        "workspace_id": workspace.id,
        "workspace_name": workspace.name,
        "email": invitation.email,
        "account_exists": db.scalar(select(User.id).where(
            func.lower(User.email) == invitation.email.lower()
        )) is not None,
        "role": invitation.role,
        "qualification": invitation.qualification,
        "expires_at": invitation.expires_at,
        "status": invitation.status,
    }


@router.post("/api/invitations/{token}/accept", response_model=InvitationAcceptance)
def accept_invitation(
    token: str,
    current_user: User = Depends(get_authenticated_user),
    db: Session = Depends(get_db),
):
    invitation = _get_invitation(db, token, require_pending=False, lock_workspace=True)
    if current_user.email_verified_at is None:
        raise HTTPException(status_code=403, detail="Verify your email address before accepting this Workspace invitation")
    if current_user.email.lower() != invitation.email.lower():
        raise HTTPException(status_code=403, detail="Sign in with the email address invited to this Workspace")
    membership = db.scalar(select(WorkspaceMember).where(
        WorkspaceMember.workspace_id == invitation.workspace_id,
        WorkspaceMember.user_id == current_user.id,
    ))
    if invitation.status == "Accepted":
        if membership is None:
            raise HTTPException(status_code=410, detail="Invitation has already been used")
        return {"message": "Invitation already accepted"}
    if invitation.status != "Pending":
        raise HTTPException(status_code=410, detail=f"Invitation is {invitation.status.lower()}")
    if membership is None:
        db.add(WorkspaceMember(
            workspace_id=invitation.workspace_id,
            user_id=current_user.id,
            role=invitation.role,
            qualification=invitation.qualification,
        ))
    invitation.status = "Accepted"
    invitation.accepted_at = datetime.utcnow()
    db.commit()
    return {"message": "Invitation accepted"}


@router.get("/api/workspaces/{workspace_id}/stats/activity", response_model=WorkspaceActivityStats)
def workspace_activity_stats(
    workspace_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    _member_or_404(db, workspace_id, current_user.id)
    memberships = db.execute(
        select(WorkspaceMember.role, User.last_login_at)
        .join(User, User.id == WorkspaceMember.user_id)
        .where(WorkspaceMember.workspace_id == workspace_id)
    ).all()
    cutoff = datetime.utcnow() - timedelta(days=RECENT_ACTIVITY_DAYS)
    counts = {"Admin": 0, "PM": 0, "Employee": 0, "Tester": 0}
    recently_active = 0
    for role, last_login_at in memberships:
        counts[role] = counts.get(role, 0) + 1
        if last_login_at is not None and last_login_at >= cutoff:
            recently_active += 1
    return {
        "member_count": len(memberships),
        "recently_active_count": recently_active,
        "role_counts": counts,
    }


@router.get("/api/workspaces/{workspace_id}/stats/time", response_model=TimeSpentStats)
def workspace_time_stats(
    workspace_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    _member_or_404(db, workspace_id, current_user.id)
    # Time entries are not part of the current database schema yet.
    return {"tracking_available": False, "entries": []}
