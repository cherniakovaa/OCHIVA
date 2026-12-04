import logging

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.attachment_cleanup_job import AttachmentCleanupJob
from app.api.dependencies import get_current_user
from app.api.projects import can_manage_project
from app.api.tasks import get_authorized_project
from app.core.attachment_deletion import commit_protected_deletion
from app.core.attachment_storage import (
    MAX_ATTACHMENT_BYTES,
    InvalidAttachment,
    delete_attachment_file,
    resolve_attachment_file,
    save_attachment,
)
from app.core.config import settings
from app.db.session import get_db
from app.models.task import Task
from app.models.task_attachment import TaskAttachment
from app.models.user import User
from app.schemas.task_attachment import TaskAttachmentResponse


router = APIRouter(
    prefix="/api/projects/{project_id}/tasks/{task_id}/attachments",
    tags=["task-attachments"],
)


def get_authorized_task(
    project_id: int,
    task_id: int,
    user: User,
    db: Session,
) -> Task:
    get_authorized_project(project_id, user, db)

    task = db.scalar(
        select(Task).where(
            Task.id == task_id,
            Task.project_id == project_id,
        )
    )

    if task is None:
        raise HTTPException(status_code=404, detail="Task not found")

    return task


@router.get("", response_model=list[TaskAttachmentResponse])
def list_task_attachments(
    project_id: int,
    task_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    task = get_authorized_task(project_id, task_id, current_user, db)

    return db.scalars(
        select(TaskAttachment)
        .where(TaskAttachment.task_id == task.id)
        .order_by(
            TaskAttachment.created_at.desc(),
            TaskAttachment.id.desc(),
        )
    ).all()


@router.post(
    "",
    response_model=TaskAttachmentResponse,
    status_code=status.HTTP_201_CREATED,
)
async def upload_task_attachment(
    project_id: int,
    task_id: int,
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    task = get_authorized_task(project_id, task_id, current_user, db)

    if file.size is not None and file.size > MAX_ATTACHMENT_BYTES:
        raise HTTPException(status_code=413, detail="File exceeds 20 MB")

    try:
        content = await file.read(MAX_ATTACHMENT_BYTES + 1)
    finally:
        await file.close()

    if len(content) > MAX_ATTACHMENT_BYTES:
        raise HTTPException(status_code=413, detail="File exceeds 20 MB")

    try:
        key, filename, mime_type, size = save_attachment(
            file.filename or "",
            content,
            settings.media_root,
        )
    except InvalidAttachment as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    attachment = TaskAttachment(
        task_id=task.id,
        uploaded_by=current_user.id,
        original_filename=filename,
        storage_key=key,
        mime_type=mime_type,
        size_bytes=size,
    )

    try:
        db.add(attachment)
        db.commit()
        db.refresh(attachment)
    except Exception:
        db.rollback()
        try:
            delete_attachment_file(settings.media_root, key)
        except OSError:
            pass
        raise

    return attachment


@router.get("/{attachment_id}")
def download_task_attachment(
    project_id: int,
    task_id: int,
    attachment_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    task = get_authorized_task(project_id, task_id, current_user, db)

    attachment = db.scalar(
        select(TaskAttachment).where(
            TaskAttachment.id == attachment_id,
            TaskAttachment.task_id == task.id,
        )
    )

    if attachment is None:
        raise HTTPException(status_code=404, detail="Attachment not found")

    try:
        path = resolve_attachment_file(
            settings.media_root,
            attachment.storage_key,
        )
    except InvalidAttachment:
        raise HTTPException(status_code=404, detail="Attachment not found")

    if not path.is_file():
        raise HTTPException(status_code=404, detail="Attachment not found")

    is_image = attachment.mime_type in {
        "image/png",
        "image/jpeg",
        "image/webp",
    }

    return FileResponse(
        path,
        media_type=attachment.mime_type,
        filename=attachment.original_filename,
        content_disposition_type="inline" if is_image else "attachment",
        headers={
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
            "Content-Security-Policy": "sandbox",
        },
    )


@router.delete(
    "/{attachment_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def delete_task_attachment(
    project_id: int,
    task_id: int,
    attachment_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    task = get_authorized_task(project_id, task_id, current_user, db)

    attachment = db.scalar(
        select(TaskAttachment).where(
            TaskAttachment.id == attachment_id,
            TaskAttachment.task_id == task.id,
        )
    )

    if attachment is None:
        raise HTTPException(status_code=404, detail="Attachment not found")

    if attachment.uploaded_by != current_user.id:
        project = get_authorized_project(project_id, current_user, db)

        if not can_manage_project(project, current_user, db):
            raise HTTPException(
                status_code=403,
                detail="You cannot delete this attachment",
            )

    db.add(AttachmentCleanupJob(storage_key=attachment.storage_key))
    db.delete(attachment)

    try:
        commit_protected_deletion(db)
    except Exception:
        db.rollback()
        raise
