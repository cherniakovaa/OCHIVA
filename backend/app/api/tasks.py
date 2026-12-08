from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.dependencies import get_current_user
from app.api.projects import can_manage_project, get_project_or_404, is_project_head, require_project_member
from app.core.attachment_deletion import commit_protected_deletion, stage_task_deletion
from app.db.session import get_db
from app.models.project_member import ProjectMember
from app.models.project import Project
from app.models.task import Task
from app.models.testing_session import TaskStatusHistory
from app.models.user import User
from app.models.workspace_member import WorkspaceMember
from app.schemas.task import TaskCreate, TaskResponse, TaskUpdate


router = APIRouter(prefix="/api/projects/{project_id}/tasks", tags=["tasks"])
ASSIGNEE_TRANSITIONS = {"New": "In Progress", "Needs Fixes": "In Progress", "In Progress": "In Testing"}


def get_authorized_project(project_id: int, user: User, db: Session):
    project = get_project_or_404(project_id, db)
    require_project_member(project, user, db)
    return project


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
    assignees = payload.requested_assignees() or []
    if payload.tester_id is not None:
        validate_tester_assignment(project, current_user, payload.tester_id, db)
    for user_id in assignees:
        validate_assignee(project_id, user_id, db)
    fields = payload.model_dump(exclude={"assignee_id", "assignee_ids"})
    task = Task(project_id=project_id, created_by=current_user.id, **fields)
    task.set_assignees(assignees)
    db.add(task)
    db.commit()
    db.refresh(task)
    return task


@router.get("", response_model=list[TaskResponse])
def list_tasks(project_id: int, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    get_authorized_project(project_id, current_user, db)
    return db.scalars(select(Task).where(Task.project_id == project_id).order_by(Task.created_at.desc())).all()


@router.get("/{task_id}", response_model=TaskResponse)
def read_task(project_id: int, task_id: int, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    get_authorized_project(project_id, current_user, db)
    task = db.scalar(select(Task).where(Task.id == task_id, Task.project_id == project_id))
    if task is None:
        raise HTTPException(status_code=404, detail="Task not found")
    return task


@router.patch("/{task_id}", response_model=TaskResponse)
def update_task(project_id: int, task_id: int, payload: TaskUpdate, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    project = get_authorized_project(project_id, current_user, db)
    task = db.scalar(select(Task).where(Task.id == task_id, Task.project_id == project_id).with_for_update())
    if task is None:
        raise HTTPException(status_code=404, detail="Task not found")
    changes = payload.model_dump(exclude_unset=True, exclude={"assignee_id", "assignee_ids"})
    if any(changes.get(required) is None for required in ("title", "status", "priority") if required in changes):
        raise HTTPException(status_code=422, detail="Title, status, and priority cannot be null")
    if changes.get("status") == "Needs Fixes" and task.status != "Needs Fixes":
        raise HTTPException(status_code=409, detail="Return the task for fixes through its testing session")
    assignees = payload.requested_assignees()
    if "tester_id" in changes:
        validate_tester_assignment(project, current_user, payload.tester_id, db)
    if assignees is not None:
        for user_id in assignees:
            validate_assignee(project_id, user_id, db)
    assignees_changed = assignees is not None and assignees != task.assignee_ids
    metadata_changed = any(
        getattr(task, field) != value
        for field, value in changes.items() if field not in {"status", "tester_id"}
    )
    status_changed = "status" in changes and changes["status"] != task.status
    if assignees_changed or metadata_changed or status_changed:
        tester_member = db.scalar(select(ProjectMember.id).where(
            ProjectMember.project_id == project_id,
            ProjectMember.user_id == current_user.id,
            ProjectMember.role == "Tester",
        ))
        if tester_member is not None and not can_manage_task_testing(project, current_user, db):
            if assignees_changed or metadata_changed:
                raise HTTPException(status_code=403, detail="A tester cannot edit task management fields")
            assignee_transition = (
                current_user.id in task.assignee_ids and ASSIGNEE_TRANSITIONS.get(task.status) == changes["status"]
            )
            tester_completion = (
                task.tester_id == current_user.id and task.status == "In Testing" and changes["status"] == "Done"
            )
            if not (assignee_transition or tester_completion):
                raise HTTPException(status_code=403, detail="This tester cannot make that task status change")
    if assignees is not None and assignees_changed:
        task.set_assignees(assignees)
        task.updated_at = datetime.utcnow()
    if status_changed:
        db.add(TaskStatusHistory(
            task_id=task.id, changed_by=current_user.id, old_status=task.status, new_status=changes["status"],
        ))
    for key, value in changes.items():
        setattr(task, key, value)
    db.commit()
    db.refresh(task)
    return task


@router.delete("/{task_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_task(project_id: int, task_id: int, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    get_authorized_project(project_id, current_user, db)
    task = db.scalar(select(Task).where(Task.id == task_id, Task.project_id == project_id))
    if task is None:
        raise HTTPException(status_code=404, detail="Task not found")
    stage_task_deletion(db, task)
    commit_protected_deletion(db)
