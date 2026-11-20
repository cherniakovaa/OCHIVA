from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field


class WorkspaceMemberResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    user_id: int
    username: str
    first_name: str | None
    last_name: str | None
    email: EmailStr
    role: str
    joined_at: datetime
    last_login_at: datetime | None
    avatar_url: str | None = None
    updated_at: datetime


class RoleUpdate(BaseModel):
    role: Literal["Admin", "Member"]


class InvitationCreate(BaseModel):
    email: EmailStr


class InvitationResponse(BaseModel):
    id: int
    workspace_id: int
    email: EmailStr
    status: str
    created_at: datetime
    expires_at: datetime


class InvitationCreated(InvitationResponse):
    email_sent: bool


class InvitationValidation(BaseModel):
    workspace_id: int
    workspace_name: str
    email: EmailStr
    expires_at: datetime
    status: str


class InvitationAcceptance(BaseModel):
    message: str


class WorkspaceActivityStats(BaseModel):
    member_count: int
    recently_active_count: int
    recently_active_days: int = 30
    role_counts: dict[str, int]


class TimeSpentStats(BaseModel):
    tracking_available: bool = False
    entries: list[dict] = Field(default_factory=list)
