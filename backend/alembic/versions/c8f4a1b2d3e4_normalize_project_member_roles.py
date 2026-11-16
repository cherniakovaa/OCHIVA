"""Normalize legacy project member roles.

Revision ID: c8f4a1b2d3e4
Revises: b79d4fd732ac
Create Date: 2026-11-16
"""

from typing import Sequence, Union

from alembic import op


revision: str = "c8f4a1b2d3e4"
down_revision: Union[str, Sequence[str], None] = "b79d4fd732ac"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute(
        "UPDATE project_members SET role = 'Employee' WHERE role = 'Member'"
    )


def downgrade() -> None:
    # Member was a legacy role and should not be recreated automatically.
    pass
