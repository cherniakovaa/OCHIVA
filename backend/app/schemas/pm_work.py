from datetime import date, datetime

from pydantic import BaseModel, Field


class PMWorkProjectResponse(BaseModel):
    id: int
    name: str


class PMWorkTaskResponse(BaseModel):
    id: int
    project_id: int | None
    project_name: str | None
    title: str
    description: str | None
    status: str
    priority: str
    due_date: date | None
    assignee_ids: list[int] = Field(default_factory=list)
    owner_id: int | None = None
    created_by: int | None = None
    created_at: datetime
    updated_at: datetime
    visibility: str = "private"


class ProjectManagerResponse(BaseModel):
    user_id: int
    username: str
    first_name: str | None
    last_name: str | None
    avatar_url: str | None
    projects: list[PMWorkProjectResponse]


class PMWorkManagerResponse(ProjectManagerResponse):
    personal_tasks: list[PMWorkTaskResponse]
    managed_project_tasks: list[PMWorkTaskResponse]
    assigned_to_pm: list[PMWorkTaskResponse]
    active_task_count: int
    completed_task_count: int
    overdue_task_count: int


class PMWorkResponse(BaseModel):
    project_managers: list[PMWorkManagerResponse]


class PMWorkTaskTimeSummary(BaseModel):
    project_manager_id: int
    personal_task_id: int
    tracked_seconds: float


class PMWorkTimeSummaryResponse(BaseModel):
    tasks: list[PMWorkTaskTimeSummary] = Field(default_factory=list)
