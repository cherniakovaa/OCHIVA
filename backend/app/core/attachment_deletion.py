from fastapi import HTTPException
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.attachment_cleanup_queue import (
    enqueue_cleanup_for_project,
    enqueue_cleanup_for_task,
)
from app.models.project import Project
from app.models.task import Task


def commit_protected_deletion(db: Session) -> None:
    try:
        db.commit()
    except IntegrityError as error:
        db.rollback()
        constraint = getattr(getattr(error.orig, "diag", None), "constraint_name", None)
        if constraint == "fk_task_history_attachment":
            raise HTTPException(409, "This attachment is linked to protected task history") from error
        if constraint in {"fk_task_history_task", "fk_testing_session_task", "fk_testing_session_project"}:
            raise HTTPException(409, "This item has protected testing or task history and cannot be deleted") from error
        raise


def stage_task_deletion(db: Session, task: Task) -> int:
    # Queue file cleanup before deleting the task.
    count = enqueue_cleanup_for_task(db, task.id)
    db.delete(task)
    return count


def stage_project_deletion(db: Session, project: Project) -> int:
    # Queue cleanup for attachments belonging to project tasks.
    count = enqueue_cleanup_for_project(db, project.id)
    db.delete(project)
    return count
