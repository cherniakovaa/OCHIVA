from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.attachment_cleanup_job import AttachmentCleanupJob
from app.models.task import Task
from app.models.task_attachment import TaskAttachment


def enqueue_cleanup_for_task(db: Session, task_id: int) -> int:
    keys = db.scalars(
        select(TaskAttachment.storage_key).where(
            TaskAttachment.task_id == task_id
        )
    ).all()

    for key in keys:
        db.add(AttachmentCleanupJob(storage_key=key))

    return len(keys)


def enqueue_cleanup_for_project(db: Session, project_id: int) -> int:
    keys = db.scalars(
        select(TaskAttachment.storage_key)
        .join(Task, Task.id == TaskAttachment.task_id)
        .where(Task.project_id == project_id)
    ).all()

    for key in keys:
        db.add(AttachmentCleanupJob(storage_key=key))

    return len(keys)
