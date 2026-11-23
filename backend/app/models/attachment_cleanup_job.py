from datetime import datetime

from sqlalchemy import DateTime, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class AttachmentCleanupJob(Base):
    __tablename__ = "attachment_cleanup_jobs"

    id: Mapped[int] = mapped_column(
        primary_key=True,
        index=True,
    )

    storage_key: Mapped[str] = mapped_column(
        String(512),
        unique=True,
        nullable=False,
    )

    attempts: Mapped[int] = mapped_column(
        Integer,
        default=0,
        server_default="0",
        nullable=False,
    )

    last_error: Mapped[str | None] = mapped_column(
        Text,
        nullable=True,
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime,
        default=datetime.utcnow,
        nullable=False,
    )
