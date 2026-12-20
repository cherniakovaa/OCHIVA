from datetime import date, timedelta

from fastapi import APIRouter, Depends, HTTPException
from pydantic import AwareDatetime
from sqlalchemy import and_, or_, select
from sqlalchemy.orm import Session

from app.api.dependencies import get_current_user
from app.core.time_tracking import as_utc, clipped_interval
from app.db.session import get_db
from app.models.personal_task import PersonalTask
from app.models.project import Project
from app.models.project_member import ProjectMember
from app.models.time_tracking import TimeEntry, utc_now
from app.models.user import User
from app.models.workspace_member import WorkspaceMember
from app.schemas.pm_work import (
    PMWorkManagerResponse,
    PMWorkProjectResponse,
    PMWorkResponse,
    PMWorkTaskResponse,
    PMWorkTaskTimeSummary,
    PMWorkTimeSummaryResponse,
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


@router.get(
    "/{workspace_id}/pm-work/time-summary",
    response_model=PMWorkTimeSummaryResponse,
)
def read_pm_work_time_summary(
    workspace_id: int,
    start: AwareDatetime,
    end: AwareDatetime,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    start, end = as_utc(start), as_utc(end)
    if not timedelta(0) < end - start <= timedelta(days=367):
        raise HTTPException(422, "Select a positive date range of up to 367 days.")

    require_workspace_admin(db, workspace_id, current_user.id)
    manager_ids = [user.id for _, user in get_project_managers(db, workspace_id)]
    if not manager_ids:
        return PMWorkTimeSummaryResponse(tasks=[])

    now = utc_now()
    matching_entries = and_(
        TimeEntry.personal_task_id == PersonalTask.id,
        TimeEntry.user_id == PersonalTask.owner_id,
        TimeEntry.workspace_id == workspace_id,
        TimeEntry.context_kind == "personal_task",
        TimeEntry.entry_type == "work",
        TimeEntry.voided_at.is_(None),
        TimeEntry.started_at < min(end, now),
        or_(TimeEntry.ended_at.is_(None), TimeEntry.ended_at > start),
    )
    rows = db.execute(
        select(
            PersonalTask.id,
            PersonalTask.owner_id,
            TimeEntry.started_at,
            TimeEntry.ended_at,
        )
        .outerjoin(TimeEntry, matching_entries)
        .where(
            PersonalTask.workspace_id == workspace_id,
            PersonalTask.owner_id.in_(manager_ids),
            PersonalTask.visibility == "work",
        )
        .order_by(PersonalTask.owner_id, PersonalTask.id)
    )

    totals: dict[int, float] = {}
    owners: dict[int, int] = {}
    for task_id, owner_id, started_at, ended_at in rows:
        owners[task_id] = owner_id
        totals.setdefault(task_id, 0.0)
        if started_at is not None:
            _, _, seconds = clipped_interval(started_at, ended_at, start, end, now)
            totals[task_id] += seconds

    return PMWorkTimeSummaryResponse(tasks=[
        PMWorkTaskTimeSummary(
            project_manager_id=owners[task_id],
            personal_task_id=task_id,
            tracked_seconds=seconds,
        )
        for task_id, seconds in totals.items()
    ])
