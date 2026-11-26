"""Add attachment cleanup jobs.

Revision ID: 6647b23067bb
Revises: 467937992ad6
"""

from alembic import op
import sqlalchemy as sa


revision = "6647b23067bb"
down_revision = "467937992ad6"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "attachment_cleanup_jobs",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("storage_key", sa.String(512), nullable=False),
        sa.Column(
            "attempts",
            sa.Integer(),
            server_default=sa.text("0"),
            nullable=False,
        ),
        sa.Column("last_error", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("storage_key"),
    )

    op.create_index(
        "ix_attachment_cleanup_jobs_id",
        "attachment_cleanup_jobs",
        ["id"],
    )


def downgrade() -> None:
    op.drop_index(
        "ix_attachment_cleanup_jobs_id",
        table_name="attachment_cleanup_jobs",
    )
    op.drop_table("attachment_cleanup_jobs")
