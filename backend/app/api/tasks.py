from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.dependencies import get_current_user
from app.api.projects import get_project_or_404, is_project_owner, require_project_member
from app.core.attachment_deletion import stage_task_deletion
from app.db.session import get_db
from app.models.project_member import ProjectMember
from app.models.task import Task
from app.models.user import User
from app.models.workspace_member import WorkspaceMember
from app.schemas.task import TaskCreate, TaskResponse, TaskUpdate


router = APIRouter(prefix="/api/projects/{project_id}/tasks", tags=["tasks"])


def get_authorized_project(project_id: int, user: User, db: Session):
    project = get_project_or_404(project_id, db)
    require_project_member(project, user, db)
    return project


def validate_assignee(project_id: int, assignee_id: int | None, db: Session) -> None:
    if assignee_id is not None and db.scalar(select(ProjectMember.id).where(
        ProjectMember.project_id == project_id, ProjectMember.user_id == assignee_id
    ).with_for_update(read=True, key_share=True)) is None:
        raise HTTPException(status_code=400, detail="Assignee must be a project member")


@router.post("", response_model=TaskResponse, status_code=status.HTTP_201_CREATED)
def create_task(project_id: int, payload: TaskCreate, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    project = get_authorized_project(project_id, current_user, db)
    if not is_project_owner(project, current_user, db):
        workspace_admin = db.scalar(select(WorkspaceMember.id).where(
            WorkspaceMember.workspace_id == project.workspace_id,
            WorkspaceMember.user_id == current_user.id,
            WorkspaceMember.role == "Admin",
        ))
        if workspace_admin is None:
            raise HTTPException(status_code=403, detail="Only the project Owner or a Workspace Admin can create tasks")
    assignees = payload.requested_assignees() or []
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


@router.patch("/{task_id}", response_model=TaskResponse)
def update_task(project_id: int, task_id: int, payload: TaskUpdate, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    get_authorized_project(project_id, current_user, db)
    task = db.scalar(select(Task).where(Task.id == task_id, Task.project_id == project_id).with_for_update())
    if task is None:
        raise HTTPException(status_code=404, detail="Task not found")
    changes = payload.model_dump(exclude_unset=True, exclude={"assignee_id", "assignee_ids"})
    if any(changes.get(required) is None for required in ("title", "status", "priority") if required in changes):
        raise HTTPException(status_code=422, detail="Title, status, and priority cannot be null")
    assignees = payload.requested_assignees()
    if assignees is not None:
        for user_id in assignees:
            validate_assignee(project_id, user_id, db)
        if assignees != task.assignee_ids:
            task.set_assignees(assignees)
            task.updated_at = datetime.utcnow()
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
    db.commit()
