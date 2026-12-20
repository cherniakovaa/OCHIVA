from datetime import datetime, timezone
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import ValidationError
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.api.dependencies import get_current_user
from app.api.projects import can_manage_project, get_project_or_404, is_project_head, require_project_member
from app.core.attachment_deletion import commit_protected_deletion, stage_task_deletion
from app.core.task_comment_events import publish_task_comment_change
from app.db.session import get_db
from app.models.project_member import ProjectMember
from app.models.project import Project
from app.models.task import Task, TaskAccess, TaskAssignment, TaskComment
from app.models.testing_session import TaskStatusHistory
from app.models.user import User
from app.models.workspace_member import WorkspaceMember
from app.schemas.task import TaskCommentCreate, TaskCommentResponse, TaskCreate, TaskResponse, TaskUpdate


router = APIRouter(prefix="/api/projects/{project_id}/tasks", tags=["tasks"])
ASSIGNEE_TRANSITIONS = {"New": "In Progress", "Needs Fixes": "In Progress", "In Progress": "In Testing"}


def get_authorized_project(project_id: int, user: User, db: Session):
    project = get_project_or_404(project_id, db)
    require_project_member(project, user, db)
    return project


def get_project_member(project: object, user: User, db: Session) -> ProjectMember:
    member = db.scalar(select(ProjectMember).where(
        ProjectMember.project_id == project.id,
        ProjectMember.user_id == user.id,
    ))
    if member is None:
        raise HTTPException(status_code=404, detail="Project not found")
    return member


def can_manage_task(project: object, user: User, db: Session) -> bool:
    return is_project_head(project, user, db) or db.scalar(select(WorkspaceMember.id).where(
        WorkspaceMember.workspace_id == project.workspace_id,
        WorkspaceMember.user_id == user.id,
        WorkspaceMember.role == "Admin",
    )) is not None or db.scalar(select(ProjectMember.id).where(
        ProjectMember.project_id == project.id,
        ProjectMember.user_id == user.id,
        ProjectMember.role == "PM",
    )) is not None


def can_view_task(task: Task, project: Project, user: User, db: Session) -> bool:
    if task.visibility != "restricted":
        return True
    return (
        can_manage_task(project, user, db)
        or user.id in task.assignee_ids
        or user.id in task.access_user_ids
        or user.id == task.tester_id
    )


def visible_task_filter(user_id: int):
    # Apply alongside the query's project membership check.
    return or_(
        Task.visibility != "restricted",
        Task.tester_id == user_id,
        select(TaskAssignment.task_id).where(TaskAssignment.task_id == Task.id, TaskAssignment.user_id == user_id).exists(),
        select(TaskAccess.task_id).where(TaskAccess.task_id == Task.id, TaskAccess.user_id == user_id).exists(),
        select(ProjectMember.id).where(
            ProjectMember.project_id == Task.project_id,
            ProjectMember.user_id == user_id,
            or_(ProjectMember.is_project_head.is_(True), ProjectMember.role == "PM"),
        ).exists(),
        select(WorkspaceMember.id).where(
            WorkspaceMember.workspace_id == Project.workspace_id,
            WorkspaceMember.user_id == user_id,
            WorkspaceMember.role == "Admin",
        ).exists(),
    )


def get_authorized_task(project_id: int, task_id: int, user: User, db: Session, *, lock: bool = False) -> Task:
    project = get_authorized_project(project_id, user, db)
    statement = select(Task).where(Task.id == task_id, Task.project_id == project_id)
    if lock:
        statement = statement.with_for_update()
    task = db.scalar(statement)
    if task is None or not can_view_task(task, project, user, db):
        raise HTTPException(status_code=404, detail="Task not found")
    return task


def validate_access_users(project_id: int, user_ids: list[int], db: Session) -> None:
    if not user_ids:
        return
    requested_ids = set(user_ids)
    member_ids = set(db.scalars(select(ProjectMember.user_id).where(
        ProjectMember.project_id == project_id,
        ProjectMember.user_id.in_(requested_ids),
    )).all())
    if member_ids != requested_ids:
        raise HTTPException(status_code=400, detail="Additional task access must be granted to project members")


def validate_assignee(project_id: int, assignee_id: int | None, db: Session) -> None:
    if assignee_id is not None and db.scalar(select(ProjectMember.id).where(
        ProjectMember.project_id == project_id, ProjectMember.user_id == assignee_id
    ).with_for_update(read=True, key_share=True)) is None:
        raise HTTPException(status_code=400, detail="Assignee must be a project member")


def can_manage_task_testing(project: Project, user: User, db: Session) -> bool:
    return can_manage_project(project, user, db) or db.scalar(select(ProjectMember.id).where(
        ProjectMember.project_id == project.id,
        ProjectMember.user_id == user.id,
        ProjectMember.role == "Owner",
    )) is not None


def validate_tester_assignment(project: Project, user: User, tester_id: int | None, db: Session) -> None:
    if not can_manage_task_testing(project, user, db):
        raise HTTPException(status_code=403, detail="Project management permissions are required to assign a tester")
    if tester_id is None:
        return
    tester = db.scalar(select(ProjectMember.id).join(
        WorkspaceMember, WorkspaceMember.user_id == ProjectMember.user_id,
    ).where(
        ProjectMember.project_id == project.id,
        ProjectMember.user_id == tester_id,
        ProjectMember.role == "Tester",
        WorkspaceMember.workspace_id == project.workspace_id,
    ).with_for_update(read=True))
    if tester is None:
        raise HTTPException(status_code=422, detail="Tester must have the Tester role in this project and belong to its workspace")


@router.post("", response_model=TaskResponse, status_code=status.HTTP_201_CREATED)
def create_task(project_id: int, payload: TaskCreate, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    project = get_authorized_project(project_id, current_user, db)
    if not is_project_head(project, current_user, db):
        workspace_admin = db.scalar(select(WorkspaceMember.id).where(
            WorkspaceMember.workspace_id == project.workspace_id,
            WorkspaceMember.user_id == current_user.id,
            WorkspaceMember.role == "Admin",
        ))
        if workspace_admin is None:
            raise HTTPException(status_code=403, detail="Only a project head or a Workspace Admin can create tasks")
    if payload.visibility == "restricted" and not can_manage_task(project, current_user, db):
        raise HTTPException(status_code=403, detail="Only an authorized Admin or PM can restrict task visibility")
    assignees = payload.requested_assignees() or []
    if payload.tester_id is not None:
        validate_tester_assignment(project, current_user, payload.tester_id, db)
    for user_id in assignees:
        validate_assignee(project_id, user_id, db)
    viewer_ids = payload.viewer_ids or payload.access_user_ids
    validate_access_users(project_id, viewer_ids, db)
    fields = payload.model_dump(exclude={"assignee_id", "assignee_ids", "access_user_ids", "viewer_ids"})
    task = Task(project_id=project_id, created_by=current_user.id, **fields)
    task.set_assignees(assignees)
    task.set_access_user_ids(viewer_ids if payload.visibility == "restricted" else [])
    db.add(task)
    db.commit()
    db.refresh(task)
    return task


@router.get("", response_model=list[TaskResponse])
def list_tasks(project_id: int, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    project = get_authorized_project(project_id, current_user, db)
    tasks = db.scalars(select(Task).where(Task.project_id == project_id).order_by(Task.created_at.desc())).all()
    return [task for task in tasks if can_view_task(task, project, current_user, db)]


@router.get("/{task_id}", response_model=TaskResponse)
def read_task(project_id: int, task_id: int, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return get_authorized_task(project_id, task_id, current_user, db)


def task_comment_query(task: Task):
    return (
        select(TaskComment, User, Project.workspace_id, WorkspaceMember.id)
        .join(Task, Task.id == TaskComment.task_id)
        .join(Project, Project.id == Task.project_id)
        .outerjoin(User, User.id == TaskComment.user_id)
        .outerjoin(WorkspaceMember, (WorkspaceMember.user_id == User.id)
                   & (WorkspaceMember.workspace_id == Project.workspace_id))
        .where(TaskComment.task_id == task.id)
    )


def task_comment_response(
    comment: TaskComment, author: User | None, workspace_id: int, membership_id: int | None,
) -> TaskCommentResponse:
    author_name = "Former project member"
    avatar_url = None
    if author is not None:
        author_name = " ".join(filter(None, (author.first_name, author.last_name))) or author.username
        if membership_id is not None and author.avatar_path:
            avatar_url = f"/api/workspaces/{workspace_id}/members/{membership_id}/avatar"
    return TaskCommentResponse(
        id=comment.id, task_id=comment.task_id, user_id=comment.user_id, author=author_name,
        avatar_url=avatar_url, body=comment.body, created_at=comment.created_at.replace(tzinfo=timezone.utc),
        kind="testing_return" if comment.status_history_id is not None else "comment",
        status_history_id=comment.status_history_id,
    )


@router.get("/{task_id}/comments", response_model=list[TaskCommentResponse])
def list_task_comments(
    project_id: int,
    task_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
    newest_first: bool = False,
):
    task = get_authorized_task(project_id, task_id, current_user, db)
    order = (
        (TaskComment.created_at.desc(), TaskComment.id.desc())
        if newest_first else (TaskComment.created_at.asc(), TaskComment.id.asc())
    )
    rows = db.execute(task_comment_query(task).order_by(*order).limit(limit).offset(offset))
    return [task_comment_response(*row) for row in rows]


@router.post("/{task_id}/comments", response_model=TaskCommentResponse, status_code=status.HTTP_201_CREATED)
def create_task_comment(
    project_id: int,
    task_id: int,
    payload: TaskCommentCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    task = get_authorized_task(project_id, task_id, current_user, db, lock=True)
    comment = TaskComment(task_id=task.id, user_id=current_user.id, body=payload.body)
    db.add(comment)
    db.flush()
    response = task_comment_response(*db.execute(task_comment_query(task).where(TaskComment.id == comment.id)).one())
    db.commit()
    publish_task_comment_change(task_id)
    return response


@router.patch("/{task_id}", response_model=TaskResponse)
def update_task(project_id: int, task_id: int, payload: TaskUpdate, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    project = get_authorized_project(project_id, current_user, db)
    task = db.scalar(select(Task).where(Task.id == task_id, Task.project_id == project_id).with_for_update())
    if task is None:
        raise HTTPException(status_code=404, detail="Task not found")
    if not can_view_task(task, project, current_user, db):
        raise HTTPException(status_code=404, detail="Task not found")
    manager = can_manage_task(project, current_user, db)
    changes = payload.model_dump(exclude_unset=True, exclude={"assignee_id", "assignee_ids", "access_user_ids", "viewer_ids", "reason"})
    assignees = payload.requested_assignees()
    status_changed = "status" in changes and changes["status"] != task.status
    if not manager:
        member = get_project_member(project, current_user, db)
        if not (set(changes) <= {"tester_id"} and member.role == "Owner") and (
            set(changes).difference({"status", "description"}) or assignees is not None
        ):
            raise HTTPException(status_code=403, detail="You can only update working fields on assigned tasks")
        is_assignee = current_user.id in task.assignee_ids
        is_tester = member.role == "Tester" and current_user.id == task.tester_id
        if "description" in changes and not (member.role == "Employee" and is_assignee):
            raise HTTPException(status_code=403, detail="Only assigned employees can update the task description")
        if status_changed:
            work_transition = is_assignee and ASSIGNEE_TRANSITIONS.get(task.status) == changes["status"]
            test_transition = is_tester and task.status == "In Testing" and changes["status"] in {"Done", "Needs Fixes"}
            if not (work_transition or test_transition):
                raise HTTPException(status_code=403, detail="This workflow transition is not allowed for your project role")
            if test_transition and changes["status"] == "Needs Fixes" and not (payload.reason or "").strip():
                raise HTTPException(status_code=422, detail="A non-empty reason is required when returning a task for fixes")
    access_user_ids = payload.viewer_ids if payload.viewer_ids is not None else payload.access_user_ids
    if access_user_ids is not None:
        if not manager:
            raise HTTPException(status_code=403, detail="Only an authorized Admin or PM can manage task access")
        validate_access_users(project_id, access_user_ids, db)
    if any(changes.get(required) is None for required in ("title", "status", "priority", "visibility") if required in changes):
        raise HTTPException(status_code=422, detail="Title, status, priority, and visibility cannot be null")
    if status_changed and changes["status"] == "Needs Fixes":
        if not (payload.reason or "").strip():
            raise HTTPException(status_code=409, detail="Return the task for fixes through its testing session")
        if changes.keys() != {"status"} or assignees is not None or access_user_ids is not None:
            raise HTTPException(status_code=422, detail="Return the task for fixes separately from other task updates")
        from app.api.testing_sessions import ReturnToFixes, return_task_to_fixes

        try:
            feedback = ReturnToFixes(reason=payload.reason)
        except ValidationError as error:
            raise HTTPException(status_code=422, detail=error.errors()[0]["msg"]) from error
        return_task_to_fixes(db, current_user, task_id, feedback)
        db.refresh(task)
        return task
    if "tester_id" in changes:
        validate_tester_assignment(project, current_user, payload.tester_id, db)
    if assignees is not None:
        for user_id in assignees:
            validate_assignee(project_id, user_id, db)
    if assignees is not None and assignees != task.assignee_ids:
        task.set_assignees(assignees)
        task.updated_at = datetime.utcnow()
    if status_changed:
        db.add(TaskStatusHistory(
            task_id=task.id, changed_by=current_user.id, old_status=task.status, new_status=changes["status"],
        ))
    if changes.get("visibility") == "project":
        task.set_access_user_ids([])
    elif access_user_ids is not None:
        task.set_access_user_ids(access_user_ids if changes.get("visibility", task.visibility) == "restricted" else [])
    for key, value in changes.items():
        setattr(task, key, value)
    db.commit()
    db.refresh(task)
    return task


@router.delete("/{task_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_task(project_id: int, task_id: int, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    project = get_authorized_project(project_id, current_user, db)
    if not can_manage_task(project, current_user, db):
        raise HTTPException(status_code=403, detail="Only an authorized Admin or PM can delete project tasks")
    task = db.scalar(select(Task).where(Task.id == task_id, Task.project_id == project_id))
    if task is None:
        raise HTTPException(status_code=404, detail="Task not found")
    stage_task_deletion(db, task)
    commit_protected_deletion(db)
