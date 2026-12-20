from datetime import datetime, timedelta, timezone
from typing import Literal

from fastapi import HTTPException
from sqlalchemy import or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.personal_tasks import get_owned_personal_task, require_workspace_member, validate_project_access
from app.api.tasks import get_authorized_task
from app.models.project import Project
from app.models.time_tracking import TimeEntry, TimeEntryRevision, WorkSession, utc_now
from app.models.user import User
from app.schemas.time_tracking import (
    EntryChange, EntryResponse, ManualEntry, StartTimer, TimerChange, TimerState, TrackingContext,
)


def as_utc(value: datetime) -> datetime:
    # SQLite's test driver returns naive values even for timezone-aware columns.
    return value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value.astimezone(timezone.utc)


def clipped_interval(
    started_at: datetime,
    ended_at: datetime | None,
    start: datetime,
    end: datetime,
    now: datetime,
) -> tuple[datetime, datetime, float]:
    first = max(as_utc(start), as_utc(started_at))
    last = min(as_utc(end), as_utc(ended_at) if ended_at else as_utc(now))
    return first, last, max(0, (last - first).total_seconds())


def lock_user(db: Session, user_id: int) -> None:
    db.execute(select(User.id).where(User.id == user_id).with_for_update()).scalar_one()


def commit(db: Session) -> None:
    try:
        db.commit()
    except IntegrityError as error:
        db.rollback()
        raise HTTPException(409, "Time tracking changed. Refresh and retry.") from error


def flush(db: Session) -> None:
    try:
        db.flush()
    except IntegrityError as error:
        db.rollback()
        raise HTTPException(409, "Time tracking changed. Refresh and retry.") from error


def resolve_context(db: Session, user_id: int, context: TrackingContext) -> dict:
    workspace_id = context.workspace_id
    project_id = context.project_id
    task_id = context.task_id
    personal_task_id = context.personal_task_id
    if task_id and personal_task_id:
        raise HTTPException(422, "Select either a project task or a personal task.")
    if not workspace_id and (project_id or task_id or personal_task_id):
        raise HTTPException(422, "Select a Workspace for this context.")
    if task_id and not project_id:
        raise HTTPException(422, "Select the project for this task.")
    if workspace_id:
        require_workspace_member(db, workspace_id, user_id)

    label = None
    kind = "workspace" if workspace_id else "unassigned"
    if personal_task_id:
        personal = get_owned_personal_task(db, workspace_id, personal_task_id, user_id)
        if project_id and project_id != personal.project_id:
            raise HTTPException(422, "The personal task does not belong to this project.")
        project_id = personal.project_id
        label = personal.title
        kind = "personal_task"
    if project_id:
        validate_project_access(db, workspace_id, project_id, user_id)
        project = db.get(Project, project_id)
        if project is None:
            raise HTTPException(404, "Project not found.")
        label = label or project.name
        if not personal_task_id:
            kind = "project"
    if task_id:
        task = get_authorized_task(project_id, task_id, db.get(User, user_id), db)
        label = task.title
        kind = "project_task"
    return {**context.model_dump(), "project_id": project_id, "context_label": label, "context_kind": kind}


def entry_context(entry: TimeEntry) -> TrackingContext:
    return TrackingContext(
        workspace_id=entry.workspace_id, project_id=entry.project_id,
        task_id=entry.task_id, personal_task_id=entry.personal_task_id,
    )


def unfinished_session(db: Session, user_id: int) -> WorkSession | None:
    return db.scalar(select(WorkSession).where(WorkSession.user_id == user_id, WorkSession.ended_at.is_(None)))


def check_timer_boundary(db: Session, user_id: int, now: datetime) -> None:
    if db.scalar(select(TimeEntry.id).where(
        TimeEntry.user_id == user_id, TimeEntry.entry_type == "work",
        TimeEntry.voided_at.is_(None), TimeEntry.ended_at > now,
    ).limit(1)) is not None:
        raise HTTPException(409, "The timer would overlap existing working time.")


def timer_state(db: Session, session: WorkSession | None, now: datetime | None = None) -> TimerState:
    now = now or utc_now()
    if session is None:
        return TimerState(server_time=now)
    entries = db.scalars(select(TimeEntry).where(
        TimeEntry.work_session_id == session.id,
    ).order_by(TimeEntry.started_at, TimeEntry.id)).all()
    latest = entries[-1]
    context = entry_context(latest)
    total = context_total = 0.0
    for entry in entries:
        if entry.entry_type != "work" or entry.voided_at is not None:
            continue
        seconds = max(0, ((as_utc(entry.ended_at) if entry.ended_at else now) - as_utc(entry.started_at)).total_seconds())
        total += seconds
        if (entry_context(entry) == context and entry.context_kind == latest.context_kind
                and (context.task_id or context.personal_task_id or entry.context_label == latest.context_label)):
            context_total += seconds
    return TimerState(
        server_time=now, session_id=session.id, version=session.version, status=session.status,
        started_at=as_utc(session.started_at), ended_at=as_utc(session.ended_at) if session.ended_at else None,
        open_interval_started_at=as_utc(latest.started_at) if latest.ended_at is None else None,
        working_seconds=total, context_working_seconds=context_total, context=context,
        context_label=latest.context_label,
    )


def start_timer(db: Session, user_id: int, payload: StartTimer) -> TimerState:
    lock_user(db, user_id)
    key = str(payload.request_id)
    previous = db.scalar(select(WorkSession).where(WorkSession.user_id == user_id, WorkSession.start_key == key))
    if previous:
        return timer_state(db, previous)
    if unfinished_session(db, user_id):
        raise HTTPException(409, "A work session is already active or paused.")
    context = resolve_context(db, user_id, payload.context)
    now = utc_now()
    check_timer_boundary(db, user_id, now)
    session = WorkSession(user_id=user_id, start_key=key, started_at=now, status="running")
    db.add(session)
    flush(db)
    db.add(TimeEntry(work_session_id=session.id, user_id=user_id, started_at=now,
                     entry_type="work", source="timer", **context))
    flush(db)
    result = timer_state(db, session, now)
    commit(db)
    return result


def change_timer(
    db: Session, user_id: int, payload: TimerChange,
    action: Literal["pause", "resume", "stop", "switch"],
    context: TrackingContext | None = None,
) -> TimerState:
    lock_user(db, user_id)
    session = db.get(WorkSession, payload.session_id)
    if session is None or session.user_id != user_id:
        raise HTTPException(404, "Work session not found.")
    if session.ended_at is not None or session.version != payload.version:
        raise HTTPException(409, "The timer changed. Refresh before trying again.")
    if (action == "pause" and session.status != "running") or (action == "resume" and session.status != "paused"):
        raise HTTPException(409, "This action is unavailable in the current timer state.")

    current = db.scalars(select(TimeEntry).where(
        TimeEntry.work_session_id == session.id, TimeEntry.ended_at.is_(None),
    )).one()
    if action == "resume" or action == "switch":
        next_context = resolve_context(db, user_id, context if context is not None else entry_context(current))
    else:
        next_context = {
            **entry_context(current).model_dump(),
            "context_label": current.context_label, "context_kind": current.context_kind,
        }
    if action == "switch" and context == entry_context(current):
        return timer_state(db, session)

    now = max(utc_now(), as_utc(current.started_at) + timedelta(microseconds=1))
    if action == "resume" or (action == "switch" and session.status == "running"):
        check_timer_boundary(db, user_id, now)
    current.ended_at = now
    session.version += 1
    if action == "stop":
        session.status = "completed"
        session.ended_at = now
    else:
        if action == "pause":
            session.status = "paused"
        elif action == "resume":
            session.status = "running"
        # Close the old interval before inserting its replacement for the partial unique index.
        flush(db)
        db.add(TimeEntry(
            work_session_id=session.id, user_id=user_id, started_at=now, source="timer",
            entry_type="work" if session.status == "running" else "break", **next_context,
        ))
    flush(db)
    result = timer_state(db, session, now)
    commit(db)
    return result


def manual_values(db: Session, user_id: int, payload: ManualEntry, entry_id: int | None = None) -> dict:
    start, end = as_utc(payload.started_at), as_utc(payload.ended_at)
    if end <= start or end > utc_now():
        raise HTTPException(422, "End time must follow the start time and cannot be in the future.")
    overlap = select(TimeEntry.id).where(
        TimeEntry.user_id == user_id, TimeEntry.entry_type == "work", TimeEntry.voided_at.is_(None),
        TimeEntry.started_at < end, or_(TimeEntry.ended_at.is_(None), TimeEntry.ended_at > start),
    )
    if entry_id is not None:
        overlap = overlap.where(TimeEntry.id != entry_id)
    if db.scalar(overlap.limit(1)) is not None:
        raise HTTPException(409, "This entry overlaps existing working time.")
    context = resolve_context(db, user_id, payload.context)
    return {**context, "started_at": start, "ended_at": end, "description": payload.description}


def owned_entry(db: Session, user_id: int, entry_id: int) -> TimeEntry:
    entry = db.get(TimeEntry, entry_id)
    if entry is None or entry.user_id != user_id:
        raise HTTPException(404, "Time entry not found.")
    return entry


def revise(
    db: Session, user_id: int, entry_id: int, change: EntryChange,
    corrected: ManualEntry | None = None,
) -> EntryResponse:
    lock_user(db, user_id)
    entry = owned_entry(db, user_id, entry_id)
    if entry.version != change.version or entry.voided_at is not None or entry.ended_at is None:
        raise HTTPException(409, "The entry is active, voided, or has changed.")
    if entry.entry_type != "work" or (corrected and entry.source != "manual"):
        raise HTTPException(422, "Only manual entries can be corrected; only finished work can be voided.")
    before = EntryResponse.model_validate(entry).model_dump(mode="json")
    if corrected:
        for field, value in manual_values(db, user_id, corrected, entry_id).items():
            setattr(entry, field, value)
    else:
        entry.voided_at = utc_now()
    entry.version += 1
    result = EntryResponse.model_validate(entry)
    db.add(TimeEntryRevision(
        time_entry_id=entry.id, changed_by=user_id, action="correct" if corrected else "void",
        previous_values=before, new_values=result.model_dump(mode="json"), reason=change.reason,
    ))
    commit(db)
    return result
