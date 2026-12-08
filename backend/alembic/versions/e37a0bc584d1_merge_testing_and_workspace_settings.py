"""Merge tester work and onboarding with Workspace General settings."""

import sqlalchemy as sa
from alembic import op


revision = "e37a0bc584d1"
down_revision = ("b4e8d1c6a902", "f2c96f3b7de4")
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.alter_column("workspaces", "description", type_=sa.Text(), existing_nullable=True)


def downgrade() -> None:
    # Keep longer Workspace descriptions when returning to either parent revision.
    pass
