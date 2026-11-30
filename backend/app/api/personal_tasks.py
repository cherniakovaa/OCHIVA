from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.dependencies import get_current_user
from app.db.session import get_db
from app.models.personal_task import PersonalTask
from app.models.project import Project
from app.models.project_member import ProjectMember
from app.models.task import Task, TaskAssignment
from app.models.user import User
from app.models.workspace_member import WorkspaceMember
from app.schemas.personal_task import (
    PersonalTaskCreate,
    PersonalTaskResponse,
    PersonalTaskStatusUpdate,
    PersonalTaskUpdate,
    MyWorkProjectOption,
    MyWorkProjectTaskResponse,
    MyWorkResponse,
)


router = APIRouter(tags=["personal tasks"])


def require_workspace_member(
    db: Session,
    workspace_id: int,
    user_id: int,
) -> None:
    member_exists = db.scalar(
        select(WorkspaceMember.id).where(
            WorkspaceMember.workspace_id == workspace_id,
            WorkspaceMember.user_id == user_id,
        )
    )
    if member_exists is None:
        raise HTTPException(status_code=404, detail="Workspace not found")


def validate_project_access(
    db: Session,
    workspace_id: int,
    project_id: int,
    user_id: int,
) -> None:
    project_access = db.scalar(
        select(Project.id)
        .join(ProjectMember, ProjectMember.project_id == Project.id)
        .where(
            Project.id == project_id,
            Project.workspace_id == workspace_id,
            ProjectMember.user_id == user_id,
        )
    )
    if project_access is None:
        raise HTTPException(status_code=404, detail="Project not found")


def get_owned_personal_task(
    db: Session,
    workspace_id: int,
    task_id: int,
    user_id: int,
) -> PersonalTask:
    personal_task = db.scalar(
        select(PersonalTask).where(
            PersonalTask.id == task_id,
            PersonalTask.workspace_id == workspace_id,
            PersonalTask.owner_id == user_id,
        )
    )
    if personal_task is None:
        raise HTTPException(status_code=404, detail="Personal task not found")
    return personal_task


@router.get(
    "/api/workspaces/{workspace_id}/personal-tasks",
    response_model=list[PersonalTaskResponse],
)
def list_personal_tasks(
    workspace_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_workspace_member(db, workspace_id, current_user.id)
    return db.scalars(
        select(PersonalTask)
        .where(
            PersonalTask.workspace_id == workspace_id,
            PersonalTask.owner_id == current_user.id,
        )
        .order_by(PersonalTask.created_at.desc())
    ).all()


@router.get(
    "/api/workspaces/{workspace_id}/work/my",
    response_model=MyWorkResponse,
)
def get_my_work(
    workspace_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_workspace_member(db, workspace_id, current_user.id)

    personal_tasks = db.scalars(
        select(PersonalTask)
        .where(
            PersonalTask.workspace_id == workspace_id,
            PersonalTask.owner_id == current_user.id,
        )
        .order_by(PersonalTask.created_at.desc())
    ).all()

    project_rows = db.execute(
        select(Project, Project.name)
        .join(ProjectMember, ProjectMember.project_id == Project.id)
        .join(TaskAssignment, TaskAssignment.project_id == Project.id)
        .join(Task, Task.id == TaskAssignment.task_id)
        .where(
            Project.workspace_id == workspace_id,
            ProjectMember.user_id == current_user.id,
            TaskAssignment.user_id == current_user.id,
        )
        .order_by(Task.created_at.desc())
    ).all()

    project_tasks = [
        MyWorkProjectTaskResponse(
            id=task.id,
            project_id=task.project_id,
            project_name=project_name,
            title=task.title,
            description=task.description,
            status=task.status,
            priority=task.priority,
            due_date=task.due_date,
            assignee_ids=task.assignee_ids,
            created_by=task.created_by,
            created_at=task.created_at,
            updated_at=task.updated_at,
        )
        for task, project_name in project_rows
    ]

    projects = [
        MyWorkProjectOption(id=project.id, name=project.name)
        for project in db.scalars(
            select(Project)
            .join(ProjectMember, ProjectMember.project_id == Project.id)
            .where(
                Project.workspace_id == workspace_id,
                ProjectMember.user_id == current_user.id,
            )
            .order_by(Project.name)
        ).all()
    ]

    return MyWorkResponse(
        personal_tasks=personal_tasks,
        project_tasks=project_tasks,
        projects=projects,
    )


@router.post(
    "/api/workspaces/{workspace_id}/personal-tasks",
    response_model=PersonalTaskResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_personal_task(
    workspace_id: int,
    payload: PersonalTaskCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_workspace_member(db, workspace_id, current_user.id)

    if payload.project_id is not None:
        validate_project_access(
            db,
            workspace_id,
            payload.project_id,
            current_user.id,
        )

    personal_task = PersonalTask(
        owner_id=current_user.id,
        workspace_id=workspace_id,
        **payload.model_dump(),
    )
    db.add(personal_task)
    db.commit()
    db.refresh(personal_task)
    return personal_task


@router.patch(
    "/api/workspaces/{workspace_id}/personal-tasks/{task_id}",
    response_model=PersonalTaskResponse,
)
def update_personal_task(
    workspace_id: int,
    task_id: int,
    payload: PersonalTaskUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_workspace_member(db, workspace_id, current_user.id)
    personal_task = get_owned_personal_task(
        db,
        workspace_id,
        task_id,
        current_user.id,
    )
    changes = payload.model_dump(exclude_unset=True)

    if "project_id" in changes and changes["project_id"] is not None:
        validate_project_access(
            db,
            workspace_id,
            changes["project_id"],
            current_user.id,
        )

    for key, value in changes.items():
        setattr(personal_task, key, value)

    db.commit()
    db.refresh(personal_task)
    return personal_task


@router.patch(
    "/api/workspaces/{workspace_id}/personal-tasks/{task_id}/status",
    response_model=PersonalTaskResponse,
)
def update_personal_task_status(
    workspace_id: int,
    task_id: int,
    payload: PersonalTaskStatusUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_workspace_member(db, workspace_id, current_user.id)
    personal_task = get_owned_personal_task(
        db,
        workspace_id,
        task_id,
        current_user.id,
    )
    personal_task.status = payload.status
    db.commit()
    db.refresh(personal_task)
    return personal_task


@router.delete(
    "/api/workspaces/{workspace_id}/personal-tasks/{task_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def delete_personal_task(
    workspace_id: int,
    task_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_workspace_member(db, workspace_id, current_user.id)
    personal_task = get_owned_personal_task(
        db,
        workspace_id,
        task_id,
        current_user.id,
    )
    db.delete(personal_task)
    db.commit()
