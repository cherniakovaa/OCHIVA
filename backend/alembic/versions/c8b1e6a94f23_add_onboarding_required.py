"""Persist onboarding eligibility for legacy and new accounts.

This backfill is for the first server-enforced onboarding rollout only. Before
applying it to another database, confirm mandatory onboarding has not already
been used there. This migration deliberately does not infer eligibility from
email verification, questionnaire answers, or invitation data.

Revision ID: c8b1e6a94f23
Revises: d610be3c2a94
"""

from alembic import op
import sqlalchemy as sa


revision = "c8b1e6a94f23"
down_revision = "d610be3c2a94"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column(
            "onboarding_required",
            sa.Boolean(),
            nullable=False,
            server_default=sa.true(),
        ),
    )

    # Existing rows are exempt without being marked as completed. The server
    # default remains true for users inserted after this migration.
    op.execute("UPDATE users SET onboarding_required = FALSE")


def downgrade() -> None:
    op.drop_column("users", "onboarding_required")
