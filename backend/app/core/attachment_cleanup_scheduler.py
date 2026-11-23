import logging
from threading import Event, Thread

from app.core.attachment_cleanup_worker import (
    process_attachment_cleanup_jobs,
)
from app.core.config import settings
from app.db.session import SessionLocal


logger = logging.getLogger(__name__)


def run_cleanup_cycle() -> tuple[int, int]:
    with SessionLocal() as db:
        return process_attachment_cleanup_jobs(
            db,
            settings.media_root,
        )


def cleanup_loop(
    stop_event: Event,
    interval_seconds: int = 60,
) -> None:
    while not stop_event.is_set():
        try:
            removed, failed = run_cleanup_cycle()

            if removed or failed:
                logger.info(
                    "Attachment cleanup: removed=%s failed=%s",
                    removed,
                    failed,
                )
        except Exception:
            logger.exception("Attachment cleanup cycle failed")

        stop_event.wait(interval_seconds)


def start_attachment_cleanup_scheduler(
    interval_seconds: int = 60,
) -> tuple[Event, Thread]:
    if interval_seconds < 1:
        raise ValueError("Cleanup interval must be positive")

    stop_event = Event()

    thread = Thread(
        target=cleanup_loop,
        args=(stop_event, interval_seconds),
        name="attachment-cleanup",
        daemon=True,
    )

    thread.start()

    return stop_event, thread
