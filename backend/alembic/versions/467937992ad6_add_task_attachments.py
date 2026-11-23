"""Add task attachments.

Revision ID: 467937992ad6
Revises: 1766cbd4b9a3
"""

from alembic import op
import sqlalchemy as sa


revision = "467937992ad6"
down_revision = "1766cbd4b9a3"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "task_attachments",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("task_id", sa.Integer(), nullable=False),
        sa.Column("uploaded_by", sa.Integer(), nullable=True),
        sa.Column("original_filename", sa.String(255), nullable=False),
        sa.Column("storage_key", sa.String(512), nullable=False),
        sa.Column("mime_type", sa.String(255), nullable=False),
        sa.Column("size_bytes", sa.BigInteger(), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(
            ["task_id"], ["tasks.id"], ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(
            ["uploaded_by"], ["users.id"], ondelete="SET NULL"
        ),
        sa.CheckConstraint(
            "size_bytes >= 0", name="ck_task_attachments_size"
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("storage_key"),
    )

    op.create_index(
        "ix_task_attachments_id", "task_attachments", ["id"]
    )
    op.create_index(
        "ix_task_attachments_task_id",
        "task_attachments",
        ["task_id"],
    )


def downgrade() -> None:
    op.drop_index(
        "ix_task_attachments_task_id",
        table_name="task_attachments",
    )
    op.drop_index(
        "ix_task_attachments_id",
        table_name="task_attachments",
    )
    op.drop_table("task_attachments")
