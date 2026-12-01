from datetime import date, datetime
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, computed_field


PROJECT_HEAD_WORKSPACE_ROLES = frozenset({"Admin", "PM"})
ProjectMemberRole = Literal["PM", "Employee", "Tester"]


class ProjectMemberAdd(BaseModel):
    user_id: int
    role: ProjectMemberRole = "Employee"


class ProjectMemberRoleUpdate(BaseModel):
    role: ProjectMemberRole


class ProjectHeadsUpdate(BaseModel):
    user_ids: list[Annotated[int, Field(gt=0)]] = Field(min_length=1)
    role_resolutions: dict[int, ProjectMemberRole] = Field(default_factory=dict)


class ProjectMemberResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    project_id: int
    user_id: int
    role: str
    is_project_head: bool
    joined_at: datetime


class ProjectCreate(BaseModel):
    workspace_id: int
    owner_user_id: int | None = Field(default=None, gt=0)
    name: str = Field(min_length=1, max_length=100)
    description: str | None = Field(default=None, max_length=2000)
    status: str = Field(default="In progress", pattern="^(In progress|On hold|Completed)$")
    deadline: date | None = None


class ProjectUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=100)
    description: str | None = Field(default=None, max_length=2000)
    status: str | None = Field(default=None, pattern="^(In progress|On hold|Completed)$")
    deadline: date | None = None
    archived: bool | None = None


class ProjectResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    workspace_id: int
    name: str
    description: str | None
    status: str
    total_tasks: int = 0
    completed_tasks: int = 0
    deadline: date | None
    archived: bool
    created_by: int
    created_at: datetime
    updated_at: datetime

    @computed_field
    @property
    def progress(self) -> int:
        if not self.total_tasks:
            return 0
        return (200 * self.completed_tasks + self.total_tasks) // (2 * self.total_tasks)


class ProjectMemberDetailResponse(ProjectMemberResponse):
    username: str
