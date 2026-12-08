
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.attachment_deletion import commit_protected_deletion, stage_project_deletion
from app.api.dependencies import get_current_user
from app.db.session import get_db
from app.models.project import Project
from app.models.project_member import ProjectMember
from app.models.task import Task, TaskAssignment
from app.models.user import User
from app.models.workspace import Workspace
from app.models.workspace_member import WorkspaceMember
from app.schemas.project import (PROJECT_HEAD_WORKSPACE_ROLES, ProjectCreate, ProjectHeadsUpdate, ProjectMemberAdd, ProjectMemberDetailResponse,
    ProjectMemberResponse, ProjectMemberRoleUpdate, ProjectResponse, ProjectUpdate)


router = APIRouter(
    prefix="/api/projects",
    tags=["projects"],
)


def get_project_or_404(project_id: int, db: Session) -> Project:
    project = db.get(Project, project_id)
    if project is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Project not found",
        )
    return project


def require_project_member(project: Project, user: User, db: Session) -> None:
    member = db.scalar(select(ProjectMember.id).where(
        ProjectMember.project_id == project.id, ProjectMember.user_id == user.id
    ))
    if member is None:
        raise HTTPException(status_code=404, detail="Project not found")


def can_manage_project(project: Project, user: User, db: Session) -> bool:
    member = db.scalar(select(ProjectMember).where(
        ProjectMember.project_id == project.id,
        ProjectMember.user_id == user.id,
    ))
    return member is not None and (
        member.is_project_head or member.role.lower() == "pm" or is_workspace_admin_project_member(project, user, db)
    )


def is_project_head(project: Project, user: User, db: Session) -> bool:
    member = db.scalar(select(ProjectMember).where(
        ProjectMember.project_id == project.id,
        ProjectMember.user_id == user.id,
    ))
    return member is not None and bool(member.is_project_head)


def is_workspace_admin_project_member(project: Project, user: User, db: Session) -> bool:
    return db.scalar(select(ProjectMember.id).join(
        WorkspaceMember, WorkspaceMember.user_id == ProjectMember.user_id,
    ).where(
        ProjectMember.project_id == project.id,
        ProjectMember.user_id == user.id,
        WorkspaceMember.workspace_id == project.workspace_id,
        WorkspaceMember.role == "Admin",
    )) is not None


def has_project_head_permissions(project: Project, user: User, db: Session) -> bool:
    return is_project_head(project, user, db) or is_workspace_admin_project_member(project, user, db)


def can_delete_project(project: Project, user: User, db: Session) -> bool:
    return has_project_head_permissions(project, user, db)


def projects_with_progress(projects: list[Project], db: Session, current_user: User | None = None) -> list[ProjectResponse]:
    if not projects:
        return []

    if current_user is None:
        counts = {
            project_id: {"total_tasks": total, "completed_tasks": completed}
            for project_id, total, completed in db.execute(
                select(Task.project_id, func.count(), func.count().filter(Task.status == "Done"))
                .where(Task.project_id.in_([project.id for project in projects]))
                .group_by(Task.project_id)
            )
        }
    else:
        counts = {}
        for project in projects:
            member = db.scalar(select(ProjectMember).where(
                ProjectMember.project_id == project.id,
                ProjectMember.user_id == current_user.id,
            ))
            workspace_admin = db.scalar(select(WorkspaceMember.id).where(
                WorkspaceMember.workspace_id == project.workspace_id,
                WorkspaceMember.user_id == current_user.id,
                WorkspaceMember.role == "Admin",
            )) is not None
            tasks = db.scalars(select(Task).where(Task.project_id == project.id)).all()
            visible_tasks = [
                task for task in tasks
                if task.visibility != "restricted"
                or workspace_admin
                or (member is not None and (member.is_project_head or member.role == "PM"))
                or current_user.id in task.assignee_ids
                or current_user.id in task.access_user_ids
                or current_user.id == task.tester_id
            ]
            counts[project.id] = {
                "total_tasks": len(visible_tasks),
                "completed_tasks": sum(task.status == "Done" for task in visible_tasks),
            }
    return [
        ProjectResponse.model_validate(project).model_copy(update=counts.get(project.id))
        for project in projects
    ]


@router.post("", response_model=ProjectResponse, status_code=status.HTTP_201_CREATED)
def create_project(payload: ProjectCreate, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    workspace = db.get(Workspace, payload.workspace_id, with_for_update={"key_share": True})
    if workspace is None:
        raise HTTPException(status_code=404, detail="Workspace not found")
    workspace_member = db.scalar(select(WorkspaceMember).where(
        WorkspaceMember.workspace_id == payload.workspace_id,
        WorkspaceMember.user_id == current_user.id,
    ))
    if workspace_member is None:
        raise HTTPException(status_code=404, detail="Workspace not found")
    policy = workspace.project_creation_policy
    if workspace_member.role != "Admin" and (
        policy == "admins_only" or (policy == "admins_and_pms" and workspace_member.role != "PM")
    ):
        raise HTTPException(status_code=403, detail="Workspace project creation settings do not allow your role to create projects")
    head_user_id = payload.owner_user_id
    if head_user_id is None:
        if workspace_member.role != "Admin":
            raise HTTPException(status_code=422, detail="Select a project head")
        head_user_id = current_user.id

    head_workspace_role = db.scalar(select(WorkspaceMember.role).where(
        WorkspaceMember.workspace_id == payload.workspace_id,
        WorkspaceMember.user_id == head_user_id,
    ).with_for_update())
    if head_workspace_role is None:
        raise HTTPException(status_code=400, detail="The project head must belong to this workspace")
    if head_workspace_role not in PROJECT_HEAD_WORKSPACE_ROLES:
        raise HTTPException(status_code=400, detail="Project heads must be Workspace Admins or Project Managers")

    project = Project(**payload.model_dump(exclude={"owner_user_id"}), created_by=current_user.id)
    db.add(project)
    db.flush()
    db.add(ProjectMember(project_id=project.id, user_id=head_user_id, role="Employee", is_project_head=True))
    if head_user_id != current_user.id:
        db.add(ProjectMember(project_id=project.id, user_id=current_user.id, role="Employee", is_project_head=False))
    db.commit()
    db.refresh(project)
    return project


@router.get("", response_model=list[ProjectResponse])
def list_projects(workspace_id: int | None = None, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    statement = select(Project).join(ProjectMember, ProjectMember.project_id == Project.id).where(ProjectMember.user_id == current_user.id)
    if workspace_id is not None:
        statement = statement.where(Project.workspace_id == workspace_id)
    return projects_with_progress(list(db.scalars(statement.order_by(Project.updated_at.desc())).all()), db, current_user)


@router.get("/{project_id}", response_model=ProjectResponse)
def read_project(project_id: int, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    project = get_project_or_404(project_id, db)
    require_project_member(project, current_user, db)
    return projects_with_progress([project], db, current_user)[0]


@router.patch("/{project_id}", response_model=ProjectResponse)
def update_project(project_id: int, payload: ProjectUpdate, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    project = get_project_or_404(project_id, db)
    if not can_manage_project(project, current_user, db):
        raise HTTPException(status_code=403, detail="You do not have permission to manage this project")
    changes = payload.model_dump(exclude_unset=True)
    if any(changes[required] is None for required in ("name", "status") if required in changes):
        raise HTTPException(status_code=422, detail="Name and status cannot be null")
    for key, value in changes.items():
        setattr(project, key, value)
    db.commit()
    db.refresh(project)
    return projects_with_progress([project], db, current_user)[0]


@router.delete("/{project_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_project(project_id: int, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    project = get_project_or_404(project_id, db)
    if not can_delete_project(project, current_user, db):
        raise HTTPException(status_code=403, detail="Only a project head or a Workspace Admin in the project can delete it")
    stage_project_deletion(db, project)
    commit_protected_deletion(db)


@router.get("/{project_id}/members", response_model=list[ProjectMemberDetailResponse])
def list_project_members(project_id: int, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    project = get_project_or_404(project_id, db)
    require_project_member(project, current_user, db)
    rows = db.execute(select(ProjectMember, User.username).join(User, User.id == ProjectMember.user_id).where(ProjectMember.project_id == project_id)).all()
    return [{**member.__dict__, "username": username} for member, username in rows]


@router.put("/{project_id}/heads", response_model=list[ProjectMemberDetailResponse])
def update_project_heads(
    project_id: int,
    payload: ProjectHeadsUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    project = get_project_or_404(project_id, db)
    # Use the same workspace lock as workspace member changes.
    db.scalar(select(Workspace.id).where(Workspace.id == project.workspace_id).with_for_update(key_share=True))
    if db.scalar(select(Project.id).where(Project.id == project_id).with_for_update(key_share=True)) is None:
        raise HTTPException(status_code=404, detail="Project not found")
    require_project_member(project, current_user, db)
    workspace_members = dict(db.execute(select(WorkspaceMember.user_id, WorkspaceMember.role).where(
        WorkspaceMember.workspace_id == project.workspace_id,
    )).all())
    if workspace_members.get(current_user.id) != "Admin" and not is_project_head(project, current_user, db):
        raise HTTPException(status_code=403, detail="Only a project head or a Workspace Admin in the project can edit project heads")

    selected = set(payload.user_ids)
    if not selected.issubset(workspace_members):
        raise HTTPException(status_code=400, detail="Project heads must belong to the project's workspace")
    if any(workspace_members[user_id] not in PROJECT_HEAD_WORKSPACE_ROLES for user_id in selected):
        raise HTTPException(status_code=400, detail="Project heads must be Workspace Admins or Project Managers")

    members = db.scalars(select(ProjectMember).where(
        ProjectMember.project_id == project_id,
    ).order_by(ProjectMember.id).with_for_update()).all()
    legacy_owner_heads = {
        member.user_id for member in members
        if member.is_project_head and member.role.lower() == "owner" and member.user_id not in selected
    }
    missing_role_resolutions = legacy_owner_heads.difference(payload.role_resolutions)
    if missing_role_resolutions:
        raise HTTPException(
            status_code=409,
            detail="Choose a continuing project role for each legacy Owner before removing head status",
        )
    unexpected_role_resolutions = set(payload.role_resolutions).difference(legacy_owner_heads)
    if unexpected_role_resolutions:
        raise HTTPException(
            status_code=400,
            detail="Role resolutions are only accepted for legacy Owner heads being removed",
        )
    for member in members:
        if member.user_id in selected:
            member.is_project_head = True
        else:
            if member.user_id in legacy_owner_heads:
                member.role = payload.role_resolutions[member.user_id]
            member.is_project_head = False
    for user_id in sorted(selected - {member.user_id for member in members}):
        db.add(ProjectMember(project_id=project_id, user_id=user_id, role="Employee", is_project_head=True))
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(status_code=409, detail="Project membership changed. Try again.") from exc
    return list_project_members(project_id, current_user, db)


def can_manage_members(
    project: Project,
    user: User,
    db: Session,
) -> bool:
    return can_manage_project(project, user, db)


def can_add_project_members(project: Project, user: User, db: Session) -> bool:
    return can_manage_members(project, user, db)


@router.post(
    "/{project_id}/members",
    response_model=ProjectMemberResponse,
    status_code=status.HTTP_201_CREATED,
)
def add_project_member(
    project_id: int,
    payload: ProjectMemberAdd,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    project = get_project_or_404(project_id, db)

    if not can_add_project_members(project, current_user, db):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have permission to manage project members",
        )

    if payload.role == "PM" and not has_project_head_permissions(project, current_user, db):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only a project head or a Workspace Admin in the project can appoint a Project Manager",
        )

    target_user = db.get(User, payload.user_id)
    if target_user is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User not found",
        )

    workspace_membership = db.scalar(
        select(WorkspaceMember).where(
            WorkspaceMember.workspace_id == project.workspace_id,
            WorkspaceMember.user_id == payload.user_id,
        )
    )
    if workspace_membership is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="User must belong to the project's workspace",
        )

    existing_member = db.scalar(
        select(ProjectMember).where(
            ProjectMember.project_id == project_id,
            ProjectMember.user_id == payload.user_id,
        )
    )
    if existing_member is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="User is already a project member",
        )

    member = ProjectMember(
        project_id=project_id,
        user_id=payload.user_id,
        role=payload.role,
        is_project_head=False,
    )
    db.add(member)

    try:
        db.commit()
        db.refresh(member)
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Could not add project member; membership may already exist",
        )

    return member


@router.patch(
    "/{project_id}/members/{user_id}/role",
    response_model=ProjectMemberResponse,
)
def update_project_member_role(
    project_id: int,
    user_id: int,
    payload: ProjectMemberRoleUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    project = get_project_or_404(project_id, db)

    if not has_project_head_permissions(project, current_user, db):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only a project head or a Workspace Admin in the project can change project roles",
        )

    member = db.scalar(select(ProjectMember).where(
        ProjectMember.project_id == project_id,
        ProjectMember.user_id == user_id,
    ).with_for_update())
    if member is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project member not found")
    if member.is_project_head:
        raise HTTPException(status_code=409, detail="Change this member's project head status before changing their project role")

    member.role = payload.role
    db.commit()
    db.refresh(member)
    return member


@router.delete(
    "/{project_id}/members/{user_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def remove_project_member(
    project_id: int,
    user_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    project = get_project_or_404(project_id, db)

    if not can_manage_members(project, current_user, db):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have permission to manage project members",
        )

    member = db.scalar(
        select(ProjectMember).where(
            ProjectMember.project_id == project_id,
            ProjectMember.user_id == user_id,
        ).with_for_update()
    )
    if member is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Project member not found",
        )
    if member.is_project_head:
        raise HTTPException(status_code=409, detail="Change this member's project head status before removing them")

    assigned_tasks = db.scalar(
        select(TaskAssignment.task_id).where(
            TaskAssignment.project_id == project_id,
            TaskAssignment.user_id == user_id,
        ).limit(1)
    )
    if assigned_tasks is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot remove this member while they are assigned to project tasks. Reassign or unassign their tasks first.",
        )

    db.delete(member)
    db.commit()
