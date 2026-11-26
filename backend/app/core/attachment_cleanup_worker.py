from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.attachment_storage import (
    InvalidAttachment,
    delete_attachment_file,
)
from app.models.attachment_cleanup_job import AttachmentCleanupJob


def process_attachment_cleanup_jobs(
    db: Session,
    media_root: Path,
    limit: int = 25,
) -> tuple[int, int]:
    if not 1 <= limit <= 100:
        raise ValueError("Cleanup limit must be between 1 and 100")

    jobs = db.scalars(
        select(AttachmentCleanupJob)
        .order_by(AttachmentCleanupJob.id)
        .limit(limit)
        .with_for_update(skip_locked=True)
    ).all()

    removed = 0
    failed = 0

    for job in jobs:
        try:
            delete_attachment_file(media_root, job.storage_key)
        except (InvalidAttachment, OSError) as exc:
            job.attempts += 1
            job.last_error = str(exc)[:1000]
            failed += 1
        else:
            db.delete(job)
            removed += 1

    try:
        db.commit()
    except Exception:
        db.rollback()
        raise

    return removed, failed
