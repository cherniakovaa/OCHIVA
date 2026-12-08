"""Add task visibility and restricted task access grants."""

import sqlalchemy as sa
from alembic import op


revision = "a6b7c8d9e0f1"
down_revision = "f2c96f3b7de4"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("personal_tasks", sa.Column("visibility", sa.String(20), server_default="private", nullable=False))
    op.add_column("tasks", sa.Column("visibility", sa.String(20), server_default="project", nullable=False))
    op.create_table(
        "task_access",
        sa.Column("task_id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("project_id", sa.Integer(), nullable=False),
        sa.ForeignKeyConstraint(["task_id", "project_id"], ["tasks.id", "tasks.project_id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["project_id", "user_id"], ["project_members.project_id", "project_members.user_id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("task_id", "user_id"),
    )
    op.create_index("ix_task_access_project_user", "task_access", ["project_id", "user_id"])
    op.create_table(
        "task_comments",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("task_id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("body", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["task_id"], ["tasks.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"]),
    )
    op.create_index("ix_task_comments_task_id", "task_comments", ["task_id"])
    op.create_index("ix_task_comments_user_id", "task_comments", ["user_id"])


def downgrade() -> None:
    op.drop_index("ix_task_comments_user_id", table_name="task_comments")
    op.drop_index("ix_task_comments_task_id", table_name="task_comments")
    op.drop_table("task_comments")
    op.drop_index("ix_task_access_project_user", table_name="task_access")
    op.drop_table("task_access")
    op.drop_column("tasks", "visibility")
    op.drop_column("personal_tasks", "visibility")
