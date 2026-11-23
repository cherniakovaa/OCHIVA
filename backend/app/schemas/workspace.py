from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field, field_validator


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


class WorkspaceMembershipResponse(BaseModel):
    workspace: WorkspaceResponse
    role: str
    qualification: str | None = None


class WorkspaceSettingsResponse(WorkspaceResponse):
    current_user_role: str
    current_user_qualification: str | None = None
    member_count: int
    admin_count: int
    regular_member_count: int
    pending_invitation_count: int | None = None


class WorkspaceUpdate(BaseModel):
    name: str = Field(min_length=1, max_length=100)

    @field_validator("name")
    @classmethod
    def validate_name(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Workspace name cannot be empty")
        return value
