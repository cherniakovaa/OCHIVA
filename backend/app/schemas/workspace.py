from datetime import datetime

from typing import Annotated, Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import BaseModel, ConfigDict, Field, field_validator


ProjectCreationPolicy = Literal["default", "admins_only", "admins_and_pms"]
Weekday = Annotated[int, Field(strict=True, ge=1, le=7)]


class WorkspaceCreate(BaseModel):
    name: str = Field(min_length=1, max_length=100)

    @field_validator("name")
    @classmethod
    def validate_name(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Workspace name cannot be empty")
        return value


class WorkspaceResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    created_by: int
    created_at: datetime
    updated_at: datetime
    project_creation_policy: ProjectCreationPolicy


class WorkspaceMembershipResponse(BaseModel):
    workspace: WorkspaceResponse
    role: str
    qualification: str | None = None


class WorkspaceSettingsResponse(WorkspaceResponse):
    description: str | None
    time_zone: str
    working_days: list[int]
    daily_work_hours: float
    current_user_role: str
    current_user_qualification: str | None = None
    member_count: int
    admin_count: int
    regular_member_count: int
    pending_invitation_count: int | None = None


class WorkspaceUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=100)
    description: str | None = Field(default=None, max_length=2000)
    time_zone: str = Field(default="UTC", max_length=64)
    working_days: list[Weekday] = Field(default_factory=lambda: [1, 2, 3, 4, 5], max_length=7)
    daily_work_hours: float = Field(default=8, strict=True, gt=0, le=24)
    project_creation_policy: ProjectCreationPolicy = "default"

    @field_validator("name")
    @classmethod
    def validate_name(cls, value: str | None) -> str:
        if not value or not value.strip():
            raise ValueError("Workspace name cannot be empty")
        return value.strip()

    @field_validator("description")
    @classmethod
    def trim_description(cls, value: str | None) -> str | None:
        return (value.strip() or None) if value is not None else None

    @field_validator("time_zone")
    @classmethod
    def validate_time_zone(cls, value: str) -> str:
        try:
            ZoneInfo(value)
        except (ValueError, ZoneInfoNotFoundError):
            raise ValueError("Select a valid IANA time zone") from None
        return value

    @field_validator("working_days")
    @classmethod
    def validate_working_days(cls, value: list[int]) -> list[int]:
        if len(set(value)) != len(value):
            raise ValueError("Working days must be unique")
        return sorted(value)
