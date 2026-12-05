from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field


PositiveId = Annotated[int, Field(gt=0)]
Reason = Annotated[str, Field(max_length=1000)]


class TrackingContext(BaseModel):
    model_config = ConfigDict(extra="forbid")

    workspace_id: PositiveId | None = None
    project_id: PositiveId | None = None
    task_id: PositiveId | None = None
    personal_task_id: PositiveId | None = None


class StartTimer(BaseModel):
    request_id: UUID
    context: TrackingContext = Field(default_factory=TrackingContext)


class TimerChange(BaseModel):
    session_id: PositiveId
    version: PositiveId


class TimerContextChange(TimerChange):
    context: TrackingContext


class ResumeTimer(TimerChange):
    context: TrackingContext | None = None


class TimerState(BaseModel):
    server_time: datetime
    session_id: int | None = None
    version: int | None = None
    status: Literal["idle", "running", "paused", "completed"] = "idle"
    started_at: datetime | None = None
    ended_at: datetime | None = None
    open_interval_started_at: datetime | None = None
    working_seconds: float = 0
    context_working_seconds: float = 0
    context: TrackingContext | None = None
    context_label: str | None = None


class ManualEntry(BaseModel):
    context: TrackingContext = Field(default_factory=TrackingContext)
    started_at: AwareDatetime
    ended_at: AwareDatetime
    description: Reason | None = None


class CreateManualEntry(ManualEntry):
    request_id: UUID


class EntryChange(BaseModel):
    version: PositiveId
    reason: Reason | None = None


class CorrectManualEntry(ManualEntry, EntryChange):
    pass


class EntryResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    work_session_id: int | None
    user_id: int
    workspace_id: int | None
    project_id: int | None
    task_id: int | None
    personal_task_id: int | None
    context_label: str | None
    context_kind: Literal["unassigned", "workspace", "project", "project_task", "personal_task"]
    started_at: datetime
    ended_at: datetime | None
    entry_type: Literal["work", "break"]
    source: Literal["timer", "manual"]
    description: str | None
    voided_at: datetime | None
    version: int


class RevisionResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    changed_by: int
    changed_at: datetime
    action: Literal["correct", "void"]
    previous_values: dict
    new_values: dict
    reason: str | None


class SummaryBucket(BaseModel):
    date: str
    working_seconds: float
    break_seconds: float


class SummaryResponse(BaseModel):
    working_seconds: float
    break_seconds: float
    timer_seconds: float
    manual_seconds: float
    unassigned_task_seconds: float
    buckets: list[SummaryBucket]
