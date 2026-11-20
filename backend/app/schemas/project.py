from datetime import date, datetime

from pydantic import BaseModel, ConfigDict, Field


class ProjectMemberAdd(BaseModel):
    user_id: int
    role: str = Field(default="Employee", pattern="^(PM|Employee|Tester)$")


class ProjectMemberRoleUpdate(BaseModel):
    role: str = Field(pattern="^(PM|Employee|Tester)$")


class ProjectMemberResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    project_id: int
    user_id: int
    role: str
    joined_at: datetime


class ProjectCreate(BaseModel):
    workspace_id: int
    owner_user_id: int | None = Field(default=None, gt=0)
    name: str = Field(min_length=1, max_length=100)
    description: str | None = Field(default=None, max_length=2000)
    status: str = Field(default="In progress", pattern="^(In progress|On hold|Completed)$")
    progress: int = Field(default=0, ge=0, le=100)
    deadline: date | None = None


class ProjectUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=100)
    description: str | None = Field(default=None, max_length=2000)
    status: str | None = Field(default=None, pattern="^(In progress|On hold|Completed)$")
    progress: int | None = Field(default=None, ge=0, le=100)
    deadline: date | None = None
    archived: bool | None = None


class ProjectResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    workspace_id: int
    name: str
    description: str | None
    status: str
    progress: int
    deadline: date | None
    archived: bool
    created_by: int
    created_at: datetime
    updated_at: datetime


class ProjectMemberDetailResponse(ProjectMemberResponse):
    username: str
