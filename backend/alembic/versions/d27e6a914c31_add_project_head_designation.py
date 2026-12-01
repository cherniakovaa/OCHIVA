"""Add independent project head designation.

Revision ID: d27e6a914c31
Revises: 61902890840b, a7c9e1f2b4d6
Create Date: 2026-12-01
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "d27e6a914c31"
down_revision: Union[str, Sequence[str], None] = ("61902890840b", "a7c9e1f2b4d6")
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "project_members",
        sa.Column(
            "is_project_head",
            sa.Boolean(),
            server_default=sa.false(),
            nullable=False,
        ),
    )
    # Owner records may represent a former PM, Employee, or Tester. Preserve
    # that unknown role and carry forward only the existing head designation.
    op.execute(
        "UPDATE project_members SET is_project_head = TRUE WHERE role = 'Owner'"
    )


def downgrade() -> None:
    independent_heads = op.get_bind().execute(
        sa.text(
            "SELECT 1 FROM project_members "
            "WHERE is_project_head IS TRUE AND role <> 'Owner' LIMIT 1"
        )
    ).first()
    if independent_heads is not None:
        raise RuntimeError(
            "Cannot downgrade while non-Owner project heads exist; downgrade would lose their designation"
        )
    op.drop_column("project_members", "is_project_head")
