"""Add a reference to the user's profile avatar.

Revision ID: d4d8bdb482c1
Revises: c41b02d9a710
Create Date: 2026-11-16
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "d4d8bdb482c1"
down_revision: Union[str, Sequence[str], None] = "c41b02d9a710"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("users", sa.Column("avatar_path", sa.String(length=64), nullable=True))


def downgrade() -> None:
    op.drop_column("users", "avatar_path")
