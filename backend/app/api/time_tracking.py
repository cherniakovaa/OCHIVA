from collections import defaultdict
from datetime import datetime, time, timedelta
from typing import Annotated, Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import AwareDatetime
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.api.dependencies import get_current_user
from app.api.projects import can_manage_project
from app.core.time_tracking import (
    as_utc, change_timer, commit, lock_user, manual_values, owned_entry, resolve_context,
    revise, start_timer, timer_state, unfinished_session,
)
from app.db.session import get_db
from app.models.project import Project
from app.models.project_member import ProjectMember
from app.models.time_tracking import TimeEntry, TimeEntryRevision, WorkSession, utc_now
from app.models.user import User
from app.models.workspace_member import WorkspaceMember
from app.schemas.time_tracking import (
    CorrectManualEntry, CreateManualEntry, EntryChange, EntryResponse, ResumeTimer,
    RevisionResponse, StartTimer, SummaryBucket, SummaryResponse, TimerChange, TimerContextChange,
    TimerState, TrackingContext,
)


router = APIRouter(prefix="/api/time-tracking", tags=["time tracking"])
Database = Annotated[Session, Depends(get_db)]
CurrentUser = Annotated[User, Depends(get_current_user)]


@router.get("/current", response_model=TimerState)
def current(user: CurrentUser, db: Database):
    lock_user(db, user.id)
    session = unfinished_session(db, user.id)
    if session is None:
        session = db.scalar(select(WorkSession).where(WorkSession.user_id == user.id).order_by(
            WorkSession.started_at.desc(), WorkSession.id.desc(),
        ).limit(1))
    return timer_state(db, session)


@router.post("/start", response_model=TimerState)
def start(payload: StartTimer, user: CurrentUser, db: Database):
    return start_timer(db, user.id, payload)


@router.post("/pause", response_model=TimerState)
def pause(payload: TimerChange, user: CurrentUser, db: Database):
    return change_timer(db, user.id, payload, "pause")


@router.post("/resume", response_model=TimerState)
def resume(payload: ResumeTimer, user: CurrentUser, db: Database):
    return change_timer(db, user.id, payload, "resume", payload.context)


@router.post("/stop", response_model=TimerState)
def stop(payload: TimerChange, user: CurrentUser, db: Database):
    return change_timer(db, user.id, payload, "stop")


@router.post("/switch-context", response_model=TimerState)
def switch_context(payload: TimerContextChange, user: CurrentUser, db: Database):
    return change_timer(db, user.id, payload, "switch", payload.context)


@router.get("/entries", response_model=list[EntryResponse])
def list_entries(
    user: CurrentUser, db: Database,
    limit: Annotated[int, Query(ge=1, le=100)] = 25,
    before_id: Annotated[int | None, Query(gt=0)] = None,
    source: Literal["timer", "manual"] | None = None,
):
    statement = select(TimeEntry).where(TimeEntry.user_id == user.id)
    if source:
        statement = statement.where(TimeEntry.source == source)
    if before_id:
        statement = statement.where(TimeEntry.id < before_id)
    return db.scalars(statement.order_by(TimeEntry.id.desc()).limit(limit)).all()


@router.post("/entries", response_model=EntryResponse, status_code=201)
def create_entry(payload: CreateManualEntry, user: CurrentUser, db: Database):
    lock_user(db, user.id)
    key = str(payload.request_id)
    entry = db.scalar(select(TimeEntry).where(TimeEntry.user_id == user.id, TimeEntry.request_key == key))
    if entry:
        return entry
    entry = TimeEntry(
        user_id=user.id, request_key=key, source="manual", entry_type="work",
        **manual_values(db, user.id, payload),
    )
    db.add(entry)
    commit(db)
    return entry


@router.patch("/entries/{entry_id}", response_model=EntryResponse)
def correct_entry(entry_id: int, payload: CorrectManualEntry, user: CurrentUser, db: Database):
    return revise(db, user.id, entry_id, payload, payload)


@router.post("/entries/{entry_id}/void", response_model=EntryResponse)
def void_entry(entry_id: int, payload: EntryChange, user: CurrentUser, db: Database):
    return revise(db, user.id, entry_id, payload)


@router.get("/entries/{entry_id}/revisions", response_model=list[RevisionResponse])
def entry_revisions(
    entry_id: int, user: CurrentUser, db: Database,
    limit: Annotated[int, Query(ge=1, le=100)] = 25,
    before_id: Annotated[int | None, Query(gt=0)] = None,
):
    owned_entry(db, user.id, entry_id)
    query = select(TimeEntryRevision).where(TimeEntryRevision.time_entry_id == entry_id)
    if before_id:
        query = query.where(TimeEntryRevision.id < before_id)
    return db.scalars(query.order_by(TimeEntryRevision.id.desc()).limit(limit)).all()


def summary_scope(db: Session, user: User, target_id: int | None, context: TrackingContext, scope: str) -> list:
    if scope == "personal" or target_id == user.id:
        return [TimeEntry.user_id == user.id]
    if context.workspace_id is None or context.personal_task_id:
        raise HTTPException(403, "Team reports require a Workspace and exclude private tasks.")
    if context.project_id:
        project = db.get(Project, context.project_id)
        if not can_manage_project(project, user, db):
            raise HTTPException(403, "Project management access is required.")
        conditions = [TimeEntry.context_kind != "personal_task"]
    else:
        is_admin = db.scalar(select(WorkspaceMember.id).where(
            WorkspaceMember.user_id == user.id, WorkspaceMember.workspace_id == context.workspace_id,
            WorkspaceMember.role == "Admin",
        ))
        if not is_admin:
            raise HTTPException(403, "Workspace Admin access is required.")
        accessible_projects = select(ProjectMember.project_id).where(ProjectMember.user_id == user.id)
        conditions = [
            TimeEntry.context_kind != "personal_task",
            or_(TimeEntry.project_id.in_(accessible_projects), TimeEntry.context_kind == "workspace"),
        ]
    if target_id is not None:
        conditions.append(TimeEntry.user_id == target_id)
    return conditions


def bucket_bounds(instant: datetime, zone: ZoneInfo, period: str) -> tuple[str, datetime]:
    day = instant.astimezone(zone).date()
    if period == "month":
        first = day.replace(day=1)
        following = (first + timedelta(days=32)).replace(day=1)
    else:
        first = day - timedelta(days=day.weekday()) if period == "week" else day
        following = first + timedelta(days=7 if period == "week" else 1)
    return first.isoformat(), as_utc(datetime.combine(following, time.min, tzinfo=zone))


@router.get("/summary", response_model=SummaryResponse)
def summary(
    start: AwareDatetime, end: AwareDatetime, user: CurrentUser, db: Database,
    workspace_id: Annotated[int | None, Query(gt=0)] = None,
    project_id: Annotated[int | None, Query(gt=0)] = None,
    task_id: Annotated[int | None, Query(gt=0)] = None,
    personal_task_id: Annotated[int | None, Query(gt=0)] = None,
    user_id: Annotated[int | None, Query(gt=0)] = None,
    source: Literal["manual", "timer"] | None = None,
    scope: Literal["personal", "team"] = "personal",
    period: Literal["day", "week", "month"] = "day",
    timezone_name: Annotated[str, Query(max_length=100)] = "UTC",
):
    start, end = as_utc(start), as_utc(end)
    if not timedelta(0) < end - start <= timedelta(days=367):
        raise HTTPException(422, "Select a positive date range of up to 367 days.")
    try:
        zone = ZoneInfo(timezone_name)
    except (ZoneInfoNotFoundError, ValueError):
        raise HTTPException(422, "Select a valid IANA timezone.") from None
    if scope == "personal" and user_id not in (None, user.id):
        raise HTTPException(403, "Personal reports only contain your own entries.")
    context = TrackingContext(workspace_id=workspace_id, project_id=project_id, task_id=task_id,
                              personal_task_id=personal_task_id)
    resolve_context(db, user.id, context)
    conditions = summary_scope(db, user, user_id, context, scope)
    for field, value in context.model_dump(exclude_none=True).items():
        conditions.append(getattr(TimeEntry, field) == value)
    if source:
        conditions.append(TimeEntry.source == source)
    # A single query observes a consistent set of intervals. Open intervals are clipped at server time.
    now = utc_now()
    rows = db.scalars(select(TimeEntry).where(
        *conditions, TimeEntry.voided_at.is_(None), TimeEntry.started_at < min(end, now),
        or_(TimeEntry.ended_at.is_(None), TimeEntry.ended_at > start),
    )).yield_per(500)
    totals: defaultdict[str, float] = defaultdict(float)
    buckets: defaultdict[str, list[float]] = defaultdict(lambda: [0.0, 0.0])
    for entry in rows:
        first = max(start, as_utc(entry.started_at))
        last = min(end, as_utc(entry.ended_at) if entry.ended_at else now)
        seconds = max(0, (last - first).total_seconds())
        totals[entry.entry_type] += seconds
        if entry.entry_type == "work":
            totals[entry.source] += seconds
            if entry.context_kind in ("unassigned", "workspace", "project"):
                totals["unassigned"] += seconds
        while first < last:
            key, boundary = bucket_bounds(first, zone, period)
            portion_end = min(last, boundary)
            buckets[key][entry.entry_type == "break"] += (portion_end - first).total_seconds()
            first = portion_end
    return SummaryResponse(
        working_seconds=totals["work"], break_seconds=totals["break"], timer_seconds=totals["timer"],
        manual_seconds=totals["manual"], unassigned_task_seconds=totals["unassigned"],
        buckets=[SummaryBucket(date=key, working_seconds=values[0], break_seconds=values[1])
                 for key, values in sorted(buckets.items())],
    )
