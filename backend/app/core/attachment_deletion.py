from sqlalchemy.orm import Session

from app.core.attachment_cleanup_queue import (
    enqueue_cleanup_for_project,
    enqueue_cleanup_for_task,
)
from app.models.project import Project
from app.models.task import Task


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
