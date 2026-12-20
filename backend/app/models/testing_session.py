from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, Index, String, Text, UniqueConstraint, func, text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base
from app.models.task_attachment import TaskAttachment
from app.models.tester_checklist import TesterChecklist


class TestingSession(Base):
    __tablename__ = "tester_testing_sessions"
    __table_args__ = (
        Index("ix_testing_session_active_task", "task_id", unique=True,
              postgresql_where=text("status = 'In Progress'"), sqlite_where=text("status = 'In Progress'")),
        Index("ix_testing_session_tester_workspace", "tester_id", "workspace_id", "status"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    workspace_id: Mapped[int] = mapped_column(ForeignKey("workspaces.id"))
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", name="fk_testing_session_project"), index=True)
    task_id: Mapped[int] = mapped_column(ForeignKey("tasks.id", name="fk_testing_session_task"), index=True)
    checklist_id: Mapped[int] = mapped_column(ForeignKey(TesterChecklist.__table__.c.id))
    tester_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    platform: Mapped[str | None] = mapped_column(String(60))
    status: Mapped[str] = mapped_column(String(20), default="In Progress", server_default="In Progress")
    started_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())
    completed_at: Mapped[datetime | None] = mapped_column(DateTime)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now(), onupdate=func.now())


class TestingResult(Base):
    __tablename__ = "tester_testing_results"
    __table_args__ = (UniqueConstraint("session_id", "item_key", name="uq_testing_result_item"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    session_id: Mapped[int] = mapped_column(ForeignKey("tester_testing_sessions.id"))
    item_key: Mapped[str] = mapped_column(String(36))
    item_position: Mapped[int]
    item_text: Mapped[str] = mapped_column(Text)
    result: Mapped[str] = mapped_column(String(20), default="Not tested", server_default="Not tested")
    expected_result: Mapped[str | None] = mapped_column(Text)
    actual_result: Mapped[str | None] = mapped_column(Text)
    comment: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now(), onupdate=func.now())


class TaskStatusHistory(Base):
    __tablename__ = "task_status_history"
    __table_args__ = (UniqueConstraint("task_id", "id", name="uq_task_history_task_id"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    task_id: Mapped[int] = mapped_column(ForeignKey("tasks.id", name="fk_task_history_task"), index=True)
    changed_by: Mapped[int] = mapped_column(ForeignKey("users.id"))
    old_status: Mapped[str] = mapped_column(String(20))
    new_status: Mapped[str] = mapped_column(String(20))
    reason: Mapped[str | None] = mapped_column(Text)
    testing_session_id: Mapped[int | None] = mapped_column(ForeignKey("tester_testing_sessions.id"))
    attachment_id: Mapped[int | None] = mapped_column(
        ForeignKey(TaskAttachment.__table__.c.id, name="fk_task_history_attachment"), index=True,
    )
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())
