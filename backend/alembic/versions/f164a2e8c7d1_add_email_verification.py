"""Add email verification and pending email changes.

Revision ID: f164a2e8c7d1
Revises: d4d8bdb482c1, c8f4a1b2d3e4
Create Date: 2026-11-20
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "f164a2e8c7d1"
down_revision: Union[str, Sequence[str], None] = ("d4d8bdb482c1", "c8f4a1b2d3e4")
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column("email_verification_required", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.add_column("users", sa.Column("email_verified_at", sa.DateTime(), nullable=True))
    op.create_index(
        "uq_users_email_lower",
        "users",
        [sa.text("lower(email)")],
        unique=True,
    )
    op.create_table(
        "email_tokens",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("purpose", sa.String(length=32), nullable=False),
        sa.Column("token_hash", sa.String(length=64), nullable=False),
        sa.Column("pending_email", sa.String(length=255), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("expires_at", sa.DateTime(), nullable=False),
        sa.Column("used_at", sa.DateTime(), nullable=True),
        sa.Column("last_sent_at", sa.DateTime(), nullable=True),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.UniqueConstraint("user_id", "purpose", name="uq_email_tokens_user_purpose"),
        sa.UniqueConstraint("token_hash", name="uq_email_tokens_token_hash"),
    )
    op.create_index("ix_email_tokens_user_id", "email_tokens", ["user_id"])
    op.create_index(
        "uq_email_tokens_pending_email_lower",
        "email_tokens",
        [sa.text("lower(pending_email)")],
        unique=True,
        postgresql_where=sa.text("pending_email IS NOT NULL"),
        sqlite_where=sa.text("pending_email IS NOT NULL"),
    )


def downgrade() -> None:
    op.drop_index("uq_email_tokens_pending_email_lower", table_name="email_tokens")
    op.drop_index("ix_email_tokens_user_id", table_name="email_tokens")
    op.drop_table("email_tokens")
    op.drop_index("uq_users_email_lower", table_name="users")
    op.drop_column("users", "email_verified_at")
    op.drop_column("users", "email_verification_required")
