from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.dependencies import get_current_user
from app.api.projects import get_project_or_404, require_project_member
from app.db.session import get_db
from app.models.project_member import ProjectMember
from app.models.task import Task
from app.models.user import User
from app.schemas.task import TaskCreate, TaskResponse, TaskUpdate


router = APIRouter(prefix="/api/projects/{project_id}/tasks", tags=["tasks"])


def get_authorized_project(project_id: int, user: User, db: Session):
    project = get_project_or_404(project_id, db)
    require_project_member(project, user, db)
    return project


def validate_assignee(project_id: int, assignee_id: int | None, db: Session) -> None:
    if assignee_id is not None and db.scalar(select(ProjectMember.id).where(
        ProjectMember.project_id == project_id, ProjectMember.user_id == assignee_id
    )) is None:
        raise HTTPException(status_code=400, detail="Assignee must be a project member")


@router.post("", response_model=TaskResponse, status_code=status.HTTP_201_CREATED)
def create_task(project_id: int, payload: TaskCreate, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    get_authorized_project(project_id, current_user, db)
    validate_assignee(project_id, payload.assignee_id, db)
    task = Task(project_id=project_id, created_by=current_user.id, **payload.model_dump())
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
    task = db.scalar(select(Task).where(Task.id == task_id, Task.project_id == project_id))
    if task is None:
        raise HTTPException(status_code=404, detail="Task not found")
    changes = payload.model_dump(exclude_unset=True)
    if any(changes.get(required) is None for required in ("title", "status", "priority") if required in changes):
        raise HTTPException(status_code=422, detail="Title, status, and priority cannot be null")
    if "assignee_id" in changes:
        validate_assignee(project_id, changes["assignee_id"], db)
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
    db.delete(task)
    db.commit()
