from datetime import datetime

from sqlalchemy import JSON, DateTime, Float, ForeignKey, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class Workspace(Base):
    __tablename__ = "workspaces"

    id: Mapped[int] = mapped_column(primary_key=True, index=True)

    name: Mapped[str] = mapped_column(
        String(100),
        nullable=False,
    )
    description: Mapped[str | None] = mapped_column(Text)
    time_zone: Mapped[str] = mapped_column(String(64), server_default="UTC")
    working_days: Mapped[list[int]] = mapped_column(JSON, server_default="[1, 2, 3, 4, 5]")
    daily_work_hours: Mapped[float] = mapped_column(Float, server_default="8")
    project_creation_policy: Mapped[str] = mapped_column(String(20), server_default="default")

    team_type: Mapped[str | None] = mapped_column(String(40), nullable=True)
    team_size: Mapped[str | None] = mapped_column(String(20), nullable=True)
    workspace_type: Mapped[str | None] = mapped_column(String(40), nullable=True)

    created_by: Mapped[int] = mapped_column(
        ForeignKey("users.id"),
        nullable=False,
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime,
        default=datetime.utcnow,
        nullable=False,
    )

    updated_at: Mapped[datetime] = mapped_column(
        DateTime,
        default=datetime.utcnow,
        onupdate=datetime.utcnow,
        nullable=False,
    )
