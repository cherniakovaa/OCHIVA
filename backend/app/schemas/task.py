from datetime import date, datetime
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator


class TaskAssignees(BaseModel):
    assignee_id: int | None = None
    assignee_ids: list[int] = Field(default_factory=list)

    @model_validator(mode="after")
    def validate_assignee_fields(self):
        if {"assignee_id", "assignee_ids"} <= self.model_fields_set:
            raise ValueError("Provide either assignee_ids or assignee_id")
        return self

    def requested_assignees(self) -> list[int] | None:
        if "assignee_ids" in self.model_fields_set:
            return sorted(set(self.assignee_ids))
        if "assignee_id" in self.model_fields_set:
            return [] if self.assignee_id is None else [self.assignee_id]
        return None


class TaskCreate(TaskAssignees):
    tester_id: int | None = Field(default=None, gt=0)
    title: str = Field(min_length=1, max_length=120)
    description: str | None = Field(default=None, max_length=2000)
    status: str = Field(default="New", pattern="^(New|In Progress|In Testing|Needs Fixes|Done)$")
    priority: str = Field(default="Medium", pattern="^(Low|Medium|High)$")
    due_date: date | None = None
    visibility: str = Field(default="project", pattern="^(project|restricted)$")
    access_user_ids: list[int] = Field(default_factory=list)
    viewer_ids: list[int] = Field(default_factory=list)


class TaskUpdate(TaskAssignees):
    tester_id: int | None = Field(default=None, gt=0)
    title: str | None = Field(default=None, min_length=1, max_length=120)
    description: str | None = Field(default=None, max_length=2000)
    status: str | None = Field(default=None, pattern="^(New|In Progress|In Testing|Needs Fixes|Done)$")
    priority: str | None = Field(default=None, pattern="^(Low|Medium|High)$")
    due_date: date | None = None
    visibility: str | None = Field(default=None, pattern="^(project|restricted)$")
    access_user_ids: list[int] | None = None
    viewer_ids: list[int] | None = None
    reason: str | None = Field(default=None, max_length=2000)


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
    assignee_ids: list[int]
    created_by: int
    created_at: datetime
    updated_at: datetime
    visibility: str = "project"
    access_user_ids: list[int] = Field(default_factory=list)
    viewer_ids: list[int] = Field(default_factory=list)
    tester_id: int | None = None


class TaskCommentCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    body: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2000, pattern=r"^[^\x00]+$")]


class TaskCommentResponse(BaseModel):
    id: int
    task_id: int
    user_id: int
    author: str
    avatar_url: str | None
    body: str
    created_at: datetime
    kind: Literal["comment", "testing_return"]
    status_history_id: int | None
