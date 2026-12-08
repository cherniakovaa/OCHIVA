from datetime import date

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.api.dependencies import get_current_user
from app.db.session import get_db
from app.models.personal_task import PersonalTask
from app.models.project import Project
from app.models.project_member import ProjectMember
from app.models.user import User
from app.models.workspace_member import WorkspaceMember
from app.schemas.pm_work import (
    PMWorkManagerResponse,
    PMWorkProjectResponse,
    PMWorkResponse,
    PMWorkTaskResponse,
    ProjectManagerResponse,
)


router = APIRouter(prefix="/api/workspaces", tags=["pm work"])


def require_workspace_admin(
    db: Session,
    workspace_id: int,
    user_id: int,
) -> None:
    membership = db.scalar(
        select(WorkspaceMember).where(
            WorkspaceMember.workspace_id == workspace_id,
            WorkspaceMember.user_id == user_id,
        )
    )
    if membership is None:
        raise HTTPException(status_code=404, detail="Workspace not found")
    if membership.role != "Admin":
        raise HTTPException(status_code=403, detail="Workspace Admin role required")


def get_project_managers(
    db: Session,
    workspace_id: int,
    selected_user_id: int | None = None,
) -> list[tuple[WorkspaceMember, User]]:
    manages_project_in_workspace = (
        select(ProjectMember.id)
        .join(Project, Project.id == ProjectMember.project_id)
        .where(
            ProjectMember.user_id == WorkspaceMember.user_id,
            Project.workspace_id == WorkspaceMember.workspace_id,
            or_(ProjectMember.role == "PM", ProjectMember.is_project_head.is_(True)),
        )
        .exists()
    )
    statement = (
        select(WorkspaceMember, User)
        .join(User, User.id == WorkspaceMember.user_id)
        .where(
            WorkspaceMember.workspace_id == workspace_id,
            manages_project_in_workspace,
        )
        .order_by(User.first_name, User.last_name, User.username)
    )
    if selected_user_id is not None:
        statement = statement.where(WorkspaceMember.user_id == selected_user_id)
    return list(db.execute(statement).all())


def manager_projects(
    db: Session,
    workspace_id: int,
    user_id: int,
) -> list[Project]:
    return list(
        db.scalars(
            select(Project)
            .join(ProjectMember, ProjectMember.project_id == Project.id)
            .where(
                Project.workspace_id == workspace_id,
                ProjectMember.user_id == user_id,
                or_(ProjectMember.role == "PM", ProjectMember.is_project_head.is_(True)),
            )
            .order_by(Project.name)
        ).all()
    )


def personal_task_response(task: PersonalTask) -> PMWorkTaskResponse:
    return PMWorkTaskResponse(
        id=task.id,
        project_id=task.project_id,
        project_name=None,
        title=task.title,
        description=task.description,
        status=task.status,
        priority=task.priority,
        due_date=task.due_date,
        owner_id=task.owner_id,
        created_at=task.created_at,
        updated_at=task.updated_at,
        visibility=task.visibility,
    )


def build_manager_work(
    db: Session,
    workspace_id: int,
    membership: WorkspaceMember,
    user: User,
) -> PMWorkManagerResponse:
    projects = manager_projects(db, workspace_id, user.id)
    personal_tasks = list(
        db.scalars(
            select(PersonalTask)
            .where(
                PersonalTask.workspace_id == workspace_id,
                PersonalTask.owner_id == user.id,
                PersonalTask.visibility == "work",
            )
            .order_by(PersonalTask.created_at.desc())
        ).all()
    )

    personal = [personal_task_response(task) for task in personal_tasks]
    active = [task for task in personal_tasks if task.status != "Done"]
    completed = [task for task in personal_tasks if task.status == "Done"]
    overdue = [
        task
        for task in active
        if task.due_date is not None and task.due_date < date.today()
    ]

    return PMWorkManagerResponse(
        user_id=user.id,
        username=user.username,
        first_name=user.first_name,
        last_name=user.last_name,
        avatar_url=(
            f"/api/workspaces/{workspace_id}/members/{membership.id}/avatar"
            if user.avatar_path
            else None
        ),
        projects=[PMWorkProjectResponse(id=project.id, name=project.name) for project in projects],
        personal_tasks=personal,
        # Kept as empty compatibility fields. PM Work is Personal Work only;
        # Project Tasks belong in Projects -> Tasks.
        managed_project_tasks=[],
        assigned_to_pm=[],
        active_task_count=len(active),
        completed_task_count=len(completed),
        overdue_task_count=len(overdue),
    )


@router.get(
    "/{workspace_id}/project-managers",
    response_model=list[ProjectManagerResponse],
)
def list_project_managers(
    workspace_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_workspace_admin(db, workspace_id, current_user.id)
    return [
        ProjectManagerResponse(
            user_id=user.id,
            username=user.username,
            first_name=user.first_name,
            last_name=user.last_name,
            avatar_url=(
                f"/api/workspaces/{workspace_id}/members/{membership.id}/avatar"
                if user.avatar_path
                else None
            ),
            projects=[
                PMWorkProjectResponse(id=project.id, name=project.name)
                for project in manager_projects(db, workspace_id, user.id)
            ],
        )
        for membership, user in get_project_managers(db, workspace_id)
    ]


@router.get(
    "/{workspace_id}/pm-work",
    response_model=PMWorkResponse,
)
def read_pm_work(
    workspace_id: int,
    project_manager_id: int | None = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_workspace_admin(db, workspace_id, current_user.id)
    managers = get_project_managers(db, workspace_id, project_manager_id)
    if project_manager_id is not None and not managers:
        raise HTTPException(status_code=404, detail="Project Manager not found")
    return PMWorkResponse(
        project_managers=[
            build_manager_work(db, workspace_id, membership, user)
            for membership, user in managers
        ]
    )
