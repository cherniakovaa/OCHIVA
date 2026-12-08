from datetime import date, datetime

from pydantic import BaseModel, ConfigDict, Field


PERSONAL_TASK_STATUSES = (
    "New",
    "In Progress",
    "In Testing",
    "Needs Fixes",
    "Done",
)
PERSONAL_TASK_PRIORITIES = ("Low", "Medium", "High")


class PersonalTaskCreate(BaseModel):
    title: str = Field(min_length=1, max_length=120)
    description: str | None = Field(default=None, max_length=2000)
    project_id: int | None = Field(default=None, gt=0)
    status: str = Field(default="New", pattern="^(New|In Progress|In Testing|Needs Fixes|Done)$")
    priority: str = Field(default="Medium", pattern="^(Low|Medium|High)$")
    due_date: date | None = None
    visibility: str = Field(default="work", pattern="^(work|private)$")


class PersonalTaskUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=120)
    description: str | None = Field(default=None, max_length=2000)
    project_id: int | None = Field(default=None, gt=0)
    status: str | None = Field(default=None, pattern="^(New|In Progress|In Testing|Needs Fixes|Done)$")
    priority: str | None = Field(default=None, pattern="^(Low|Medium|High)$")
    due_date: date | None = None
    visibility: str | None = Field(default=None, pattern="^(work|private)$")


class PersonalTaskStatusUpdate(BaseModel):
    status: str = Field(pattern="^(New|In Progress|In Testing|Needs Fixes|Done)$")


class PersonalTaskResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    owner_id: int
    workspace_id: int
    project_id: int | None
    title: str
    description: str | None
    status: str
    priority: str
    due_date: date | None
    created_at: datetime
    updated_at: datetime
    visibility: str = "private"


class MyWorkProjectOption(BaseModel):
    id: int
    name: str


class MyWorkProjectTaskResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    project_id: int
    project_name: str
    title: str
    description: str | None
    status: str
    priority: str
    due_date: date | None
    assignee_ids: list[int]
    created_by: int
    created_at: datetime
    updated_at: datetime


class MyWorkResponse(BaseModel):
    personal_tasks: list[PersonalTaskResponse]
    project_tasks: list[MyWorkProjectTaskResponse]
    projects: list[MyWorkProjectOption]
