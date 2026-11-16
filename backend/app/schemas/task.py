from datetime import date, datetime

from pydantic import BaseModel, ConfigDict, Field


class TaskCreate(BaseModel):
    title: str = Field(min_length=1, max_length=120)
    description: str | None = Field(default=None, max_length=2000)
    status: str = Field(default="New", pattern="^(New|In Progress|In Testing|Needs Fixes|Done)$")
    priority: str = Field(default="Medium", pattern="^(Low|Medium|High)$")
    due_date: date | None = None
    assignee_id: int | None = None


class TaskUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=120)
    description: str | None = Field(default=None, max_length=2000)
    status: str | None = Field(default=None, pattern="^(New|In Progress|In Testing|Needs Fixes|Done)$")
    priority: str | None = Field(default=None, pattern="^(Low|Medium|High)$")
    due_date: date | None = None
    assignee_id: int | None = None


class TaskResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    project_id: int
    title: str
    description: str | None
    status: str
    priority: str
    due_date: date | None
    assignee_id: int | None
    created_by: int
    created_at: datetime
    updated_at: datetime
