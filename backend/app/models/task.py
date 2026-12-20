from datetime import date, datetime

from sqlalchemy import Date, DateTime, ForeignKey, ForeignKeyConstraint, Index, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base


class Task(Base):
    __tablename__ = "tasks"
    __table_args__ = (UniqueConstraint("id", "project_id", name="uq_tasks_id_project"),)

    id: Mapped[int] = mapped_column(primary_key=True, index=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True)
    title: Mapped[str] = mapped_column(String(120), nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(String(20), default="New", server_default="New", nullable=False)
    priority: Mapped[str] = mapped_column(String(20), default="Medium", server_default="Medium", nullable=False)
    visibility: Mapped[str] = mapped_column(String(20), default="project", server_default="project", nullable=False)
    due_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    tester_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), index=True)
    created_by: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)
    assignments: Mapped[list["TaskAssignment"]] = relationship(
        cascade="all, delete-orphan", passive_deletes=True, lazy="selectin"
    )
    access_grants: Mapped[list["TaskAccess"]] = relationship(
        cascade="all, delete-orphan", passive_deletes=True, lazy="selectin"
    )

    @property
    def assignee_ids(self) -> list[int]:
        return sorted(assignment.user_id for assignment in self.assignments)

    @property
    def assignee_id(self) -> int | None:
        return next(iter(self.assignee_ids), None)

    def set_assignees(self, user_ids: list[int]) -> None:
        existing = {assignment.user_id: assignment for assignment in self.assignments}
        self.assignments = [
            existing[user_id] if user_id in existing else TaskAssignment(user_id=user_id)
            for user_id in user_ids
        ]

    @property
    def access_user_ids(self) -> list[int]:
        return sorted(grant.user_id for grant in self.access_grants)

    @property
    def viewer_ids(self) -> list[int]:
        return self.access_user_ids

    def set_access_user_ids(self, user_ids: list[int]) -> None:
        existing = {grant.user_id: grant for grant in self.access_grants}
        self.access_grants = [
            existing[user_id] if user_id in existing else TaskAccess(user_id=user_id, project_id=self.project_id)
            for user_id in sorted(set(user_ids))
        ]

    def set_viewer_ids(self, user_ids: list[int]) -> None:
        self.set_access_user_ids(user_ids)


class TaskAssignment(Base):
    __tablename__ = "task_assignees"
    __table_args__ = (
        ForeignKeyConstraint(["task_id", "project_id"], ["tasks.id", "tasks.project_id"], ondelete="CASCADE"),
        ForeignKeyConstraint(
            ["project_id", "user_id"], ["project_members.project_id", "project_members.user_id"], ondelete="CASCADE"
        ),
        Index("ix_task_assignees_project_user", "project_id", "user_id"),
    )

    task_id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(nullable=False)


class TaskAccess(Base):
    __tablename__ = "task_access"
    __table_args__ = (
        ForeignKeyConstraint(["task_id", "project_id"], ["tasks.id", "tasks.project_id"], ondelete="CASCADE"),
        ForeignKeyConstraint(
            ["project_id", "user_id"], ["project_members.project_id", "project_members.user_id"], ondelete="CASCADE"
        ),
        Index("ix_task_access_project_user", "project_id", "user_id"),
    )

    task_id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(nullable=False)


class TaskComment(Base):
    __tablename__ = "task_comments"
    __table_args__ = (
        ForeignKeyConstraint(
            ["task_id", "status_history_id"], ["task_status_history.task_id", "task_status_history.id"],
            name="fk_task_comment_history",
        ),
        UniqueConstraint("status_history_id", name="uq_task_comment_status_history"),
        Index("ix_task_comments_feed", "task_id", "created_at", "id"),
    )

    id: Mapped[int] = mapped_column(primary_key=True, index=True)
    task_id: Mapped[int] = mapped_column(ForeignKey("tasks.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False, index=True)
    body: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, nullable=False)
    status_history_id: Mapped[int | None] = mapped_column(nullable=True)
