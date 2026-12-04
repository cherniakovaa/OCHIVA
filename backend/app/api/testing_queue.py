from datetime import date
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy import case, func, select
from sqlalchemy.orm import Session

from app.api.dependencies import get_current_user
from app.db.session import get_db
from app.models.project import Project
from app.models.project_member import ProjectMember
from app.models.task import Task
from app.models.testing_session import TestingResult, TestingSession
from app.models.user import User
from app.models.workspace_member import WorkspaceMember

router = APIRouter(prefix="/api/me", tags=["tester work"])


class TestingQueueTask(BaseModel):
    id: int
    title: str
    workspace_id: int
    project_id: int
    project_name: str
    status: str
    priority: str
    due_date: date | None
    tester_id: int
    active_session_id: int | None
    checks_total: int | None
    checks_completed: int | None


class TestingQueueResponse(BaseModel):
    tasks: list[TestingQueueTask]
    total: int
    limit: int
    offset: int


@router.get("/testing", response_model=TestingQueueResponse)
def list_testing_queue(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    workspace_id: Annotated[int | None, Query(gt=0)] = None,
    project_id: Annotated[int | None, Query(gt=0)] = None,
    status: Literal["New", "In Progress", "In Testing", "Needs Fixes", "Done"] | None = None,
    priority: Literal["Low", "Medium", "High"] | None = None,
    search: Annotated[str | None, Query(max_length=120)] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 25,
    offset: Annotated[int, Query(ge=0)] = 0,
):
    progress = select(
        TestingResult.session_id,
        func.count().label("checks_total"),
        func.count().filter(TestingResult.result != "Not tested").label("checks_completed"),
    ).group_by(TestingResult.session_id).subquery()
    query = select(
        Task.id, Task.title, Project.workspace_id, Task.project_id,
        Project.name.label("project_name"), Task.status, Task.priority, Task.due_date, Task.tester_id,
        TestingSession.id.label("active_session_id"), progress.c.checks_total, progress.c.checks_completed,
    ).join(Project, Project.id == Task.project_id).outerjoin(TestingSession, (
        (TestingSession.task_id == Task.id) & (TestingSession.tester_id == current_user.id)
        & (TestingSession.status == "In Progress")
    )).outerjoin(progress, progress.c.session_id == TestingSession.id).where(
        Task.tester_id == current_user.id,
        select(ProjectMember.id).where(
            ProjectMember.project_id == Task.project_id,
            ProjectMember.user_id == current_user.id,
            ProjectMember.role == "Tester",
        ).exists(),
        select(WorkspaceMember.id).where(
            WorkspaceMember.workspace_id == Project.workspace_id,
            WorkspaceMember.user_id == current_user.id,
        ).exists(),
    )
    if workspace_id is not None:
        query = query.where(Project.workspace_id == workspace_id)
    if project_id is not None:
        query = query.where(Task.project_id == project_id)
    if status is not None:
        query = query.where(Task.status == status)
    if priority is not None:
        query = query.where(Task.priority == priority)
    if search and search.strip():
        query = query.where(Task.title.icontains(search.strip(), autoescape=True))

    total = db.scalar(select(func.count()).select_from(query.subquery()))
    status_order = case(
        {"In Testing": 0, "Needs Fixes": 1, "In Progress": 2, "New": 3, "Done": 4},
        value=Task.status,
        else_=5,
    )
    priority_order = case({"High": 0, "Medium": 1, "Low": 2}, value=Task.priority, else_=3)
    rows = db.execute(
        query.order_by(
            status_order, priority_order, Task.due_date.asc().nulls_last(), Task.updated_at.desc(), Task.id.desc(),
        ).limit(limit).offset(offset)
    ).mappings()
    return TestingQueueResponse(
        tasks=[TestingQueueTask.model_validate(row) for row in rows],
        total=total,
        limit=limit,
        offset=offset,
    )
