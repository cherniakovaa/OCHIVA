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
    due_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    tester_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), index=True)
    created_by: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)
    assignments: Mapped[list["TaskAssignment"]] = relationship(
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
