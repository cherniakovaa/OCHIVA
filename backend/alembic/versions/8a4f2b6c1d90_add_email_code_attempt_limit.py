"""Add failed-attempt tracking for email verification codes."""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "8a4f2b6c1d90"
down_revision: Union[str, Sequence[str], None] = "f164a2e8c7d1"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "email_tokens",
        sa.Column("attempt_count", sa.Integer(), nullable=False, server_default="0"),
    )
    # Old account-verification links cannot be used as codes. Invalidate those
    # records and release pending addresses; users can request fresh codes.
    op.execute(
        "UPDATE email_tokens SET used_at = COALESCE(used_at, CURRENT_TIMESTAMP), pending_email = NULL"
    )
    # Old account-verification links cannot be used as codes. Invalidate those
    # records and release pending addresses; users can request fresh codes.
    op.execute(
        "UPDATE email_tokens SET used_at = COALESCE(used_at, CURRENT_TIMESTAMP), pending_email = NULL"
    )


def downgrade() -> None:
    op.drop_column("email_tokens", "attempt_count")
