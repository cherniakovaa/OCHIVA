from datetime import datetime

from pydantic import BaseModel, ConfigDict


class TaskAttachmentResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    task_id: int
    uploaded_by: int | None
    original_filename: str
    mime_type: str
    size_bytes: int
    created_at: datetime
