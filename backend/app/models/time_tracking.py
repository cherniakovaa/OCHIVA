from datetime import datetime, timezone

from sqlalchemy import (
    JSON, CheckConstraint, DateTime, ForeignKey, ForeignKeyConstraint, Index,
    String, Text, UniqueConstraint, func, text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


class WorkSession(Base):
    __tablename__ = "work_sessions"
    __table_args__ = (
        UniqueConstraint("id", "user_id", name="uq_work_sessions_owner"),
        UniqueConstraint("user_id", "start_key", name="uq_work_sessions_start"),
        CheckConstraint(
            "(status IN ('running', 'paused') AND ended_at IS NULL) OR "
            "(status = 'completed' AND ended_at IS NOT NULL AND ended_at > started_at)",
            name="ck_work_sessions_state",
        ),
        CheckConstraint("version > 0", name="ck_work_sessions_version"),
        Index("uq_work_sessions_unfinished", "user_id", unique=True, postgresql_where=text("ended_at IS NULL"),
              sqlite_where=text("ended_at IS NULL")),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    start_key: Mapped[str] = mapped_column(String(36))
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    status: Mapped[str] = mapped_column(String(12))
    version: Mapped[int] = mapped_column(default=1, server_default="1")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=utc_now)


class TimeEntry(Base):
    __tablename__ = "time_entries"
    __table_args__ = (
        ForeignKeyConstraint(["work_session_id", "user_id"], ["work_sessions.id", "work_sessions.user_id"]),
        UniqueConstraint("user_id", "request_key", name="uq_time_entries_request"),
        CheckConstraint("task_id IS NULL OR personal_task_id IS NULL", name="ck_time_entries_one_task"),
        CheckConstraint(
            "context_kind IN ('unassigned', 'workspace', 'project', 'project_task', 'personal_task')",
            name="ck_time_entries_context_kind",
        ),
        CheckConstraint("ended_at IS NULL OR ended_at > started_at", name="ck_time_entries_dates"),
        CheckConstraint(
            "(source = 'timer' AND work_session_id IS NOT NULL AND request_key IS NULL "
            "AND entry_type IN ('work', 'break')) OR "
            "(source = 'manual' AND work_session_id IS NULL AND request_key IS NOT NULL "
            "AND entry_type = 'work' AND ended_at IS NOT NULL)",
            name="ck_time_entries_source",
        ),
        CheckConstraint("voided_at IS NULL OR (ended_at IS NOT NULL AND entry_type = 'work')",
                        name="ck_time_entries_void"),
        CheckConstraint("version > 0", name="ck_time_entries_version"),
        Index("uq_time_entries_open", "user_id", unique=True, postgresql_where=text("ended_at IS NULL"),
              sqlite_where=text("ended_at IS NULL")),
        Index("ix_time_entries_user_started", "user_id", "started_at"),
        Index("ix_time_entries_workspace_started", "workspace_id", "started_at"),
        Index("ix_time_entries_session", "work_session_id"),
        Index("ix_time_entries_project_started", "project_id", "started_at"),
        Index("ix_time_entries_task", "task_id"),
        Index("ix_time_entries_personal_task", "personal_task_id"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    work_session_id: Mapped[int | None]
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    workspace_id: Mapped[int | None] = mapped_column(ForeignKey("workspaces.id", ondelete="SET NULL"))
    project_id: Mapped[int | None] = mapped_column(ForeignKey("projects.id", ondelete="SET NULL"))
    task_id: Mapped[int | None] = mapped_column(ForeignKey("tasks.id", ondelete="SET NULL"))
    personal_task_id: Mapped[int | None] = mapped_column(ForeignKey("personal_tasks.id", ondelete="SET NULL"))
    context_label: Mapped[str | None] = mapped_column(String(120))
    context_kind: Mapped[str] = mapped_column(String(16))
    request_key: Mapped[str | None] = mapped_column(String(36))
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    entry_type: Mapped[str] = mapped_column(String(8))
    source: Mapped[str] = mapped_column(String(8))
    description: Mapped[str | None] = mapped_column(Text)
    version: Mapped[int] = mapped_column(default=1, server_default="1")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=utc_now)
    voided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class TimeEntryRevision(Base):
    __tablename__ = "time_entry_revisions"
    __table_args__ = (CheckConstraint("action IN ('correct', 'void')", name="ck_time_entry_revisions_action"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    time_entry_id: Mapped[int] = mapped_column(ForeignKey("time_entries.id"), index=True)
    changed_by: Mapped[int] = mapped_column(ForeignKey("users.id"))
    changed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    action: Mapped[str] = mapped_column(String(8))
    previous_values: Mapped[dict] = mapped_column(JSON().with_variant(JSONB(), "postgresql"))
    new_values: Mapped[dict] = mapped_column(JSON().with_variant(JSONB(), "postgresql"))
    reason: Mapped[str | None] = mapped_column(Text)
