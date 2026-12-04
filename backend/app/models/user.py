from datetime import datetime

from sqlalchemy import Boolean, DateTime, Index, JSON, String, func, true
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(primary_key=True, index=True)

    username: Mapped[str] = mapped_column(
        String(30),
        unique=True,
        nullable=False,
    )

    email: Mapped[str] = mapped_column(
        String(255),
        unique=True,
        nullable=False,
    )

    first_name: Mapped[str | None] = mapped_column(String(80), nullable=True)
    last_name: Mapped[str | None] = mapped_column(String(80), nullable=True)

    password_hash: Mapped[str] = mapped_column(
        String(255),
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

    last_login_at: Mapped[datetime | None] = mapped_column(
        DateTime,
        nullable=True,
    )

    avatar_path: Mapped[str | None] = mapped_column(String(64), nullable=True)

    # Legacy accounts remain usable without claiming that their historical
    # email ownership was verified. New accounts opt into verification.
    email_verification_required: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    email_verified_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)

    about_me: Mapped[str | None] = mapped_column(String(300), nullable=True)
    onboarding_purposes: Mapped[list[str] | None] = mapped_column(JSON, nullable=True, default=list)
    onboarding_completed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    onboarding_required: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default=true()
    )

    @property
    def avatar_url(self) -> str | None:
        return "/api/users/me/avatar" if self.avatar_path else None

    @property
    def onboarding_completed(self) -> bool:
        return self.onboarding_completed_at is not None


Index("uq_users_email_lower", func.lower(User.email), unique=True)
