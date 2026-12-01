from datetime import date
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import and_, or_, select
from sqlalchemy.orm import Session

from app.api.dependencies import get_current_user
from app.db.session import get_db
from app.models.project import Project
from app.models.project_member import ProjectMember
from app.models.task import Task, TaskAssignment
from app.models.user import User
from app.models.workspace_member import WorkspaceMember


router = APIRouter(prefix="/api/workspaces/{workspace_id}/calendar", tags=["calendar"])


class CalendarEvent(BaseModel):
    id: str
    type: Literal["task", "project"]
    title: str
    date: date
    project_id: int
    project_name: str
    can_open_project: bool
    completed: bool
    archived: bool
    status: str | None = None
    priority: str | None = None


@router.get("", response_model=list[CalendarEvent])
def list_calendar_events(
    workspace_id: int,
    start: date,
    end: date,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not 0 <= (end - start).days <= 92:
        raise HTTPException(status_code=422, detail="Choose a calendar range of up to 93 days")

    workspace_role = db.scalar(select(WorkspaceMember.role).where(
        WorkspaceMember.workspace_id == workspace_id,
        WorkspaceMember.user_id == current_user.id,
    ))
    if workspace_role is None:
        raise HTTPException(status_code=404, detail="Workspace not found")

    membership = and_(
        ProjectMember.project_id == Project.id,
        ProjectMember.user_id == current_user.id,
    )
    task_rows = db.execute(
        select(Task.id, Task.title, Task.due_date, Task.status, Task.priority, Project.id, Project.name, Project.archived)
        .select_from(Task)
        .join(Project, Project.id == Task.project_id)
        .join(ProjectMember, membership)
        .join(TaskAssignment, and_(TaskAssignment.task_id == Task.id, TaskAssignment.user_id == current_user.id))
        .where(Project.workspace_id == workspace_id, Task.due_date.between(start, end))
    )
    events = [
        CalendarEvent(
            id=f"task-{task_id}", type="task", title=title, date=due_date,
            project_id=project_id, project_name=project_name, can_open_project=True,
            completed=status == "Done", archived=archived, status=status, priority=priority,
        )
        for task_id, title, due_date, status, priority, project_id, project_name, archived in task_rows
    ]

    project_deadlines = (
        select(Project.id, Project.name, Project.deadline, Project.status, Project.archived, ProjectMember.role)
        .select_from(Project)
        .outerjoin(ProjectMember, membership)
        .where(Project.workspace_id == workspace_id, Project.deadline.between(start, end))
    )
    # The workspace Admin exception applies only to calendar deadline summaries.
    if workspace_role != "Admin":
        project_deadlines = project_deadlines.where(
            or_(ProjectMember.is_project_head.is_(True), ProjectMember.role == "PM")
        )

    events.extend(
        CalendarEvent(
            id=f"project-{project_id}", type="project", title=name, date=deadline,
            project_id=project_id, project_name=name, can_open_project=role is not None,
            completed=status == "Completed", archived=archived,
            status=status if role is not None else None,
        )
        for project_id, name, deadline, status, archived, role in db.execute(project_deadlines)
    )
    return sorted(events, key=lambda event: (event.date, event.type, event.title.casefold(), event.id))
