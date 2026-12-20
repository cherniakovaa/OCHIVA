import re
from datetime import date, datetime
from typing import Annotated, Literal
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.dependencies import get_current_user
from app.core.task_comment_events import publish_task_comment_change
from app.api.tasks import can_view_task, visible_task_filter
from app.api.projects import require_project_member
from app.db.session import get_db
from app.models.project import Project
from app.models.project_member import ProjectMember
from app.models.task import Task, TaskComment
from app.models.task_attachment import TaskAttachment
from app.models.tester_checklist import TesterChecklist
from app.models.testing_session import TaskStatusHistory, TestingResult, TestingSession
from app.models.user import User
from app.models.workspace_member import WorkspaceMember

router = APIRouter(prefix="/api", tags=["testing sessions"])
ResultStatus = Literal["Not tested", "Passed", "Failed", "Blocked", "Not applicable"]
SessionStatus = Literal["In Progress", "Passed", "Failed", "Blocked"]
ITEM = re.compile(r"^[ \t]*[-*+][ \t]+\[[ xX]\][ \t]+(\S.*)$")
TEMPLATE_LINE = re.compile(
    r"(?i)^(?:\*{0,2}(?:title|problem|steps to reproduce|actual result|expected result|environment|"
    r"platform|tested devices|os version|browser|application version|environment \(dev / test / production\)|"
    r"reproducibility|attachments|additional information):\*{0,2}|[-*]?[ \t]*\d+[.)])(?:[ \t]*\[[^]]*\])?$"
)


class SessionStart(BaseModel):
    checklist_id: Annotated[int, Field(gt=0)]


class ResultUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    result: ResultStatus


class ReturnToFixes(BaseModel):
    reason: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=4000)]
    failed_result_ids: list[Annotated[int, Field(gt=0)]] = Field(default_factory=list)
    attachment_id: Annotated[int, Field(gt=0)] | None = None

    @field_validator("reason")
    @classmethod
    def reject_empty_template(cls, value: str) -> str:
        lines = [line.strip().lstrip("- ").rstrip("\\").strip() for line in value.splitlines()]
        if not any(
            not TEMPLATE_LINE.fullmatch(line)
            and not re.fullmatch(r"\[[^]]*\]", line)
            and any(character.isalnum() for character in line)
            for line in lines
        ):
            raise ValueError("Describe what went wrong before returning the task.")
        return value

class ResultResponse(ResultUpdate):
    model_config = ConfigDict(from_attributes=True, extra="ignore")

    id: int
    item_key: str
    item_position: int
    item_text: str
    expected_result: str | None = None
    actual_result: str | None = None
    comment: str | None = None


class SessionSummary(BaseModel):
    id: int
    task_id: int
    task_title: str
    task_status: str
    project_id: int
    project_name: str
    checklist_id: int
    platform: str | None
    status: SessionStatus
    started_at: datetime
    completed_at: datetime | None


class SessionDetail(SessionSummary):
    task_priority: str
    checklist_name: str
    tester_name: str
    can_return_for_fixes: bool
    results: list[ResultResponse]


class SessionListItem(SessionSummary):
    checklist_name: str
    task_priority: str
    updated_at: datetime
    checks_passed: int
    checks_failed: int
    checks_blocked: int
    checks_not_applicable: int
    checks_recorded: int
    checks_total: int


class SessionList(BaseModel):
    sessions: list[SessionListItem]
    total: int
    outcomes: dict[str, int]


class HistoryEvent(BaseModel):
    id: int
    changed_by: int
    author: str
    old_status: str
    new_status: str
    reason: str | None
    testing_session_id: int | None
    attachment_id: int | None
    attachment_name: str | None
    created_at: datetime


class CompletedTaskReview(BaseModel):
    id: int
    status: Literal["Passed", "Failed", "Blocked"]
    checklist_name: str
    tester_name: str
    checks_passed: int
    checks_total: int
    completed_at: datetime


class ReturnResponse(BaseModel):
    task_id: int
    status: Literal["Needs Fixes"] = "Needs Fixes"
    history_id: int


class TaskTestingContext(BaseModel):
    session: SessionDetail | None = None


def load_task(db: Session, task_id: int, user: User, *, lock: bool = False) -> tuple[Task, Project]:
    statement = select(Task, Project).join(Project, Project.id == Task.project_id).where(Task.id == task_id)
    row = db.execute(statement.with_for_update(of=Task) if lock else statement).one_or_none()
    if row is None:
        raise HTTPException(404, "Task not found")
    task, project = row
    require_project_member(project, user, db)
    if not can_view_task(task, project, user, db):
        raise HTTPException(404, "Task not found")
    return task, project


def require_assigned_tester(db: Session, task: Task, project: Project, user: User) -> None:
    if task.tester_id != user.id:
        raise HTTPException(403, "Only the assigned tester can perform this action")
    member = db.scalar(select(ProjectMember.id).join(
        WorkspaceMember, WorkspaceMember.user_id == ProjectMember.user_id,
    ).where(
        ProjectMember.project_id == project.id,
        ProjectMember.user_id == user.id,
        ProjectMember.role == "Tester",
        WorkspaceMember.workspace_id == project.workspace_id,
    ).with_for_update(read=True))
    if member is None:
        raise HTTPException(403, "Tester access in this project is required")


def session_summary(session: TestingSession, task: Task, project: Project) -> SessionSummary:
    return SessionSummary(
        id=session.id, task_id=task.id, task_title=task.title, task_status=task.status,
        project_id=project.id, project_name=project.name,
        checklist_id=session.checklist_id, platform=session.platform, status=session.status,
        started_at=session.started_at, completed_at=session.completed_at,
    )


def session_results(db: Session, session_id: int) -> list[TestingResult]:
    return list(db.scalars(select(TestingResult).where(
        TestingResult.session_id == session_id,
    ).order_by(TestingResult.item_position)))


def can_return_failed_session(db: Session, session: TestingSession, task: Task) -> bool:
    if session.status != "Failed" or session.completed_at is None or task.status != "In Testing":
        return False
    latest = db.scalar(select(TestingSession.id).where(
        TestingSession.task_id == task.id,
    ).order_by(TestingSession.id.desc()).limit(1))
    if latest != session.id:
        return False
    return db.scalar(select(TaskStatusHistory.id).where(
        TaskStatusHistory.task_id == task.id,
        (TaskStatusHistory.testing_session_id == session.id) | (
            (TaskStatusHistory.new_status == "In Testing") & (TaskStatusHistory.created_at > session.completed_at)
        ),
    ).limit(1)) is None


def session_detail(db: Session, session: TestingSession, task: Task, project: Project) -> SessionDetail:
    tester = db.get(User, session.tester_id)
    return SessionDetail(
        **session_summary(session, task, project).model_dump(),
        task_priority=task.priority,
        checklist_name=db.scalar(select(TesterChecklist.name).where(TesterChecklist.id == session.checklist_id)) or "Checklist",
        tester_name=" ".join(filter(None, (tester.first_name, tester.last_name))) or tester.username,
        can_return_for_fixes=(
            task.status == "In Testing" and task.tester_id == session.tester_id
            and (session.status == "In Progress" or can_return_failed_session(db, session, task))
            and db.scalar(select(ProjectMember.id).where(
                ProjectMember.project_id == project.id, ProjectMember.user_id == session.tester_id,
                ProjectMember.role == "Tester",
            )) is not None
        ),
        results=[ResultResponse.model_validate(result) for result in session_results(db, session.id)],
    )


def load_session(db: Session, session_id: int, user: User, *, write: bool = False):
    task_id = db.scalar(select(TestingSession.task_id).where(
        TestingSession.id == session_id, TestingSession.tester_id == user.id,
    ))
    if task_id is None:
        raise HTTPException(404, "Testing session not found")
    task, project = load_task(db, task_id, user, lock=write)
    statement = select(TestingSession).where(TestingSession.id == session_id)
    session = db.scalar(statement.with_for_update() if write else statement)
    if session is None or session.project_id != project.id or session.workspace_id != project.workspace_id:
        raise HTTPException(404, "Testing session not found")
    if db.scalar(select(WorkspaceMember.id).where(
        WorkspaceMember.workspace_id == project.workspace_id, WorkspaceMember.user_id == user.id,
    )) is None:
        raise HTTPException(404, "Testing session not found")
    if write:
        require_assigned_tester(db, task, project, user)
        if session.status != "In Progress":
            raise HTTPException(409, "Testing session is already complete")
        if task.status not in {"In Testing", "Done"}:
            raise HTTPException(409, "The task is no longer available for testing")
    return session, task, project


def active_sessions(db: Session, task_id: int):
    return list(db.scalars(select(TestingSession).where(
        TestingSession.task_id == task_id, TestingSession.status == "In Progress",
    ).with_for_update()))


def return_task_to_fixes(
    db: Session, user: User, task_id: int, payload: ReturnToFixes, session_id: int | None = None,
) -> ReturnResponse:
    try:
        task, project = load_task(db, task_id, user, lock=True)
        require_assigned_tester(db, task, project, user)
        if task.status != "In Testing":
            raise HTTPException(409, "Only a task in testing can be returned for fixes")

        sessions = active_sessions(db, task.id)
        if len(sessions) > 1:
            raise HTTPException(409, "This task has conflicting active testing sessions")
        session = sessions[0] if sessions else None
        if session and (session.project_id != project.id or session.workspace_id != project.workspace_id):
            raise HTTPException(409, "Active testing session does not match the task")
        if session and session.tester_id != user.id:
            # Preserve a previous tester's session without allowing the new tester to edit it.
            session = None
        if session_id is not None and (session is None or session.id != session_id):
            session = db.get(TestingSession, session_id)
            if (
                session is None or session.task_id != task.id or session.project_id != project.id
                or session.workspace_id != project.workspace_id or session.tester_id != user.id
                or not can_return_failed_session(db, session, task)
            ):
                raise HTTPException(409, "Only the current testing session can be used to return the task")

        reason = payload.reason
        if payload.failed_result_ids:
            selected = set(payload.failed_result_ids)
            checks = [check for check in session_results(db, session.id) if check.id in selected] if session_id and session else []
            if len(checks) != len(selected) or any(check.result != "Failed" for check in checks):
                raise HTTPException(422, "Select failed checks from this testing session")
            failed_checks = "\n".join(f"Failed check: {check.item_text}" for check in checks)
            reason = f"{failed_checks}\n\n{reason}"

        if payload.attachment_id is not None:
            attachment = db.scalar(select(TaskAttachment.id).where(
                TaskAttachment.id == payload.attachment_id, TaskAttachment.task_id == task.id,
            ).with_for_update(read=True, key_share=True))
            if attachment is None:
                raise HTTPException(404, "Attachment not found on this task")
        if session and session.status == "In Progress":
            session.status = "Failed"
            session.completed_at = datetime.utcnow()
        history = TaskStatusHistory(
            task_id=task.id, changed_by=user.id, old_status=task.status, new_status="Needs Fixes",
            reason=reason, attachment_id=payload.attachment_id, testing_session_id=session.id if session else None,
        )
        task.status = "Needs Fixes"
        db.add(history)
        db.flush()
        db.add(TaskComment(
            task_id=task.id, user_id=user.id, body=reason, created_at=history.created_at, status_history_id=history.id,
        ))
        response = ReturnResponse(task_id=task.id, history_id=history.id)
        db.commit()
    except Exception:
        db.rollback()
        raise
    publish_task_comment_change(task_id)
    return response


@router.post("/tasks/{task_id}/return-to-fixes", response_model=ReturnResponse)
def return_from_task(task_id: int, payload: ReturnToFixes, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return return_task_to_fixes(db, user, task_id, payload)


@router.post("/testing-sessions/{session_id}/return-to-fixes", response_model=ReturnResponse)
def return_from_session(session_id: int, payload: ReturnToFixes, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    task_id = db.scalar(select(TestingSession.task_id).where(TestingSession.id == session_id, TestingSession.tester_id == user.id))
    if task_id is None:
        raise HTTPException(404, "Testing session not found")
    return return_task_to_fixes(db, user, task_id, payload, session_id)


@router.post("/tasks/{task_id}/testing-sessions", response_model=SessionDetail, status_code=201)
def start_session(task_id: int, payload: SessionStart, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    task, project = load_task(db, task_id, user, lock=True)
    require_assigned_tester(db, task, project, user)
    if task.status != "In Testing":
        raise HTTPException(409, "The task must be in testing")
    if active_sessions(db, task_id):
        raise HTTPException(409, "An active testing session already exists for this task")
    checklist = db.scalar(select(TesterChecklist).where(
        TesterChecklist.id == payload.checklist_id, TesterChecklist.owner_id == user.id,
        TesterChecklist.workspace_id == project.workspace_id, TesterChecklist.is_archived.is_(False),
        TesterChecklist.project_id.is_(None) | (TesterChecklist.project_id == project.id),
    ).with_for_update(read=True))
    if checklist is None:
        raise HTTPException(404, "Checklist not available for this task")
    items = [match[1].strip() for line in checklist.content_markdown.splitlines() if (match := ITEM.fullmatch(line))]
    if not items:
        raise HTTPException(422, "Checklist has no testing items")
    session = TestingSession(
        task_id=task.id, project_id=project.id, workspace_id=project.workspace_id,
        checklist_id=checklist.id, tester_id=user.id, platform=checklist.platform, started_at=datetime.utcnow(),
    )
    db.add(session)
    db.flush()
    db.add_all(TestingResult(
        session_id=session.id, item_key=str(uuid4()), item_position=index, item_text=item,
    ) for index, item in enumerate(items, 1))
    db.flush()
    response = session_detail(db, session, task, project)
    db.commit()
    return response


@router.get("/me/testing-sessions", response_model=SessionList)
def list_sessions(
    workspace_id: Annotated[int, Query(gt=0)],
    active: bool = False,
    limit: Annotated[int, Query(ge=1, le=100)] = 25,
    offset: Annotated[int, Query(ge=0)] = 0,
    project_id: Annotated[int | None, Query(gt=0)] = None,
    result: Literal["Passed", "Failed", "Blocked"] | None = None,
    search: Annotated[str | None, Query(max_length=120)] = None,
    completed_from: date | None = None,
    completed_to: date | None = None,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    query = select(TestingSession, Task, Project).join(Task, Task.id == TestingSession.task_id).join(
        Project, Project.id == Task.project_id,
    ).where(
        TestingSession.tester_id == user.id, TestingSession.workspace_id == workspace_id,
        TestingSession.project_id == Project.id, Project.workspace_id == workspace_id,
        select(ProjectMember.id).where(ProjectMember.project_id == Project.id, ProjectMember.user_id == user.id).exists(),
        visible_task_filter(user.id),
        select(WorkspaceMember.id).where(
            WorkspaceMember.workspace_id == workspace_id, WorkspaceMember.user_id == user.id,
        ).exists(),
        (TestingSession.status == "In Progress") if active else (TestingSession.status != "In Progress"),
    )
    if project_id is not None:
        query = query.where(Project.id == project_id)
    query = query.outerjoin(TesterChecklist, TesterChecklist.id == TestingSession.checklist_id)
    if search and search.strip():
        term = search.strip()
        query = query.where(
            Task.title.icontains(term, autoescape=True)
            | Project.name.icontains(term, autoescape=True)
            | TesterChecklist.name.icontains(term, autoescape=True)
        )
    if completed_from:
        query = query.where(func.date(TestingSession.completed_at) >= completed_from)
    if completed_to:
        query = query.where(func.date(TestingSession.completed_at) <= completed_to)
    outcomes = {}
    if not active:
        counts = query.with_only_columns(TestingSession.status, func.count()).group_by(TestingSession.status)
        outcomes = {status: count for status, count in db.execute(counts)}
    if result:
        query = query.where(TestingSession.status == result)
    total = db.scalar(select(func.count()).select_from(query.subquery()))
    checks = select(
        TestingResult.session_id,
        func.count().filter(TestingResult.result == "Passed").label("passed"),
        func.count().filter(TestingResult.result == "Failed").label("failed"),
        func.count().filter(TestingResult.result == "Blocked").label("blocked"),
        func.count().filter(TestingResult.result == "Not applicable").label("not_applicable"),
        func.count().filter(TestingResult.result != "Not tested").label("recorded"),
        func.count().label("total"),
    ).group_by(TestingResult.session_id).subquery()
    sort_date = TestingSession.updated_at if active else TestingSession.completed_at
    rows = db.execute(query.outerjoin(checks, checks.c.session_id == TestingSession.id).add_columns(
        TesterChecklist.name, checks.c.passed, checks.c.failed, checks.c.blocked,
        checks.c.not_applicable, checks.c.recorded, checks.c.total,
    ).order_by(sort_date.desc(), TestingSession.id.desc()).limit(limit).offset(offset))
    return SessionList(sessions=[
        SessionListItem(
            **session_summary(session, task, project).model_dump(),
            checklist_name=name or "Checklist", task_priority=task.priority,
            updated_at=max(session.updated_at, session.started_at),
            checks_passed=passed or 0, checks_failed=failed or 0, checks_blocked=blocked or 0,
            checks_not_applicable=not_applicable or 0, checks_recorded=recorded or 0, checks_total=count or 0,
        )
        for session, task, project, name, passed, failed, blocked, not_applicable, recorded, count in rows
    ], total=total, outcomes=outcomes)


@router.get("/testing-sessions/{session_id}", response_model=SessionDetail)
def read_session(session_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return session_detail(db, *load_session(db, session_id, user))


@router.patch("/testing-sessions/{session_id}/results/{result_id}", response_model=ResultResponse)
def update_result(
    session_id: int, result_id: int, payload: ResultUpdate,
    user: User = Depends(get_current_user), db: Session = Depends(get_db),
):
    session, _, _ = load_session(db, session_id, user, write=True)
    result = db.scalar(select(TestingResult).where(TestingResult.id == result_id, TestingResult.session_id == session.id))
    if result is None:
        raise HTTPException(404, "Check result not found")
    result.result = payload.result
    session.updated_at = datetime.utcnow()
    db.commit()
    return result


@router.post("/testing-sessions/{session_id}/complete", response_model=SessionDetail)
def complete_session(session_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    session, task, project = load_session(db, session_id, user, write=True)
    results = {result.result for result in session_results(db, session.id)}
    if not results or "Not tested" in results:
        raise HTTPException(409, "Record a result for each checklist item before completing testing")
    session.status = "Failed" if "Failed" in results else "Blocked" if "Blocked" in results else "Passed"
    session.completed_at = datetime.utcnow()
    db.flush()
    response = session_detail(db, session, task, project)
    db.commit()
    return response


@router.get("/projects/{project_id}/tasks/{task_id}/testing-context", response_model=TaskTestingContext)
def read_task_testing_context(
    project_id: int, task_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db),
):
    task, project = load_task(db, task_id, user)
    if project.id != project_id:
        raise HTTPException(404, "Task not found")
    require_assigned_tester(db, task, project, user)
    if task.status != "In Testing":
        raise HTTPException(409, "The task must be in testing")
    latest_submission = db.scalar(select(TaskStatusHistory.created_at).where(
        TaskStatusHistory.task_id == task_id, TaskStatusHistory.new_status == "In Testing",
    ).order_by(TaskStatusHistory.created_at.desc(), TaskStatusHistory.id.desc()).limit(1))
    query = select(TestingSession).where(
        TestingSession.task_id == task.id,
        TestingSession.project_id == project.id,
        TestingSession.workspace_id == project.workspace_id,
        TestingSession.tester_id == user.id,
    )
    session = db.scalar(query.order_by(TestingSession.id.desc()).limit(1))
    if session and latest_submission is not None and session.started_at < latest_submission:
        session = None
    if session and db.scalar(select(TaskStatusHistory.id).where(
        TaskStatusHistory.testing_session_id == session.id, TaskStatusHistory.new_status == "Needs Fixes",
    ).limit(1)):
        session = None
    return TaskTestingContext(session=session_detail(db, session, task, project) if session else None)


@router.get("/projects/{project_id}/tasks/{task_id}/testing-history", response_model=list[CompletedTaskReview])
def list_task_testing_history(
    project_id: int, task_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db),
):
    _, project = load_task(db, task_id, user)
    if project.id != project_id:
        raise HTTPException(404, "Task not found")
    rows = db.execute(select(
        TestingSession.id, TestingSession.status, TestingSession.completed_at,
        TesterChecklist.name, User.first_name, User.last_name, User.username,
        func.count(TestingResult.id).filter(TestingResult.result == "Passed"),
        func.count(TestingResult.id),
    ).join(TesterChecklist, TesterChecklist.id == TestingSession.checklist_id).join(
        User, User.id == TestingSession.tester_id,
    ).outerjoin(TestingResult, TestingResult.session_id == TestingSession.id).where(
        TestingSession.task_id == task_id,
        TestingSession.project_id == project.id,
        TestingSession.workspace_id == project.workspace_id,
        TestingSession.status.in_(("Passed", "Failed", "Blocked")),
        TestingSession.completed_at.is_not(None),
    ).group_by(
        TestingSession.id, TestingSession.status, TestingSession.completed_at,
        TesterChecklist.name, User.first_name, User.last_name, User.username,
    ).order_by(TestingSession.completed_at.desc(), TestingSession.id.desc()))
    return [CompletedTaskReview(
        id=session_id, status=result, checklist_name=checklist,
        tester_name=" ".join(filter(None, (first_name, last_name))) or username,
        checks_passed=passed, checks_total=total, completed_at=completed_at,
    ) for session_id, result, completed_at, checklist, first_name, last_name, username, passed, total in rows]


@router.get("/projects/{project_id}/tasks/{task_id}/status-history", response_model=list[HistoryEvent])
def list_status_history(project_id: int, task_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    _, project = load_task(db, task_id, user)
    if project.id != project_id:
        raise HTTPException(404, "Task not found")
    rows = db.execute(select(TaskStatusHistory, User, TaskAttachment.original_filename).join(
        User, User.id == TaskStatusHistory.changed_by,
    ).outerjoin(TaskAttachment, TaskAttachment.id == TaskStatusHistory.attachment_id).where(
        TaskStatusHistory.task_id == task_id,
    ).order_by(TaskStatusHistory.created_at.desc(), TaskStatusHistory.id.desc()))
    return [HistoryEvent(
        id=event.id, changed_by=event.changed_by,
        author=" ".join(part for part in (author.first_name, author.last_name) if part) or author.username,
        old_status=event.old_status, new_status=event.new_status, reason=event.reason,
        testing_session_id=event.testing_session_id, attachment_id=event.attachment_id,
        attachment_name=filename, created_at=event.created_at,
    ) for event, author, filename in rows]
