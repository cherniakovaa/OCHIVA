from datetime import datetime

from pydantic import BaseModel, ConfigDict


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
