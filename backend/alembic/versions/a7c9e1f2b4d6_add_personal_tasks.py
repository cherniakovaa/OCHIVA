"""Add personal tasks.

Revision ID: a7c9e1f2b4d6
Revises: 61902890840b
"""

from alembic import op
import sqlalchemy as sa


revision = "a7c9e1f2b4d6"
down_revision = "61902890840b"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "personal_tasks",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("owner_id", sa.Integer(), nullable=False),
        sa.Column("workspace_id", sa.Integer(), nullable=False),
        sa.Column("project_id", sa.Integer(), nullable=True),
        sa.Column("title", sa.String(length=120), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column(
            "status",
            sa.String(length=20),
            server_default="New",
            nullable=False,
        ),
        sa.Column(
            "priority",
            sa.String(length=20),
            server_default="Medium",
            nullable=False,
        ),
        sa.Column("due_date", sa.Date(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["owner_id"], ["users.id"]),
        sa.ForeignKeyConstraint(
            ["workspace_id"], ["workspaces.id"], ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(
            ["project_id"], ["projects.id"], ondelete="SET NULL"
        ),
        sa.PrimaryKeyConstraint("id"),
    )

    op.create_index("ix_personal_tasks_id", "personal_tasks", ["id"])
    op.create_index(
        "ix_personal_tasks_owner_id", "personal_tasks", ["owner_id"]
    )
    op.create_index(
        "ix_personal_tasks_workspace_id", "personal_tasks", ["workspace_id"]
    )
    op.create_index(
        "ix_personal_tasks_project_id", "personal_tasks", ["project_id"]
    )
    op.create_index(
        "ix_personal_tasks_owner_workspace",
        "personal_tasks",
        ["owner_id", "workspace_id"],
    )
    op.create_index(
        "ix_personal_tasks_workspace_project",
        "personal_tasks",
        ["workspace_id", "project_id"],
    )


def downgrade() -> None:
    op.drop_index(
        "ix_personal_tasks_workspace_project", table_name="personal_tasks"
    )
    op.drop_index(
        "ix_personal_tasks_owner_workspace", table_name="personal_tasks"
    )
    op.drop_index(
        "ix_personal_tasks_project_id", table_name="personal_tasks"
    )
    op.drop_index(
        "ix_personal_tasks_workspace_id", table_name="personal_tasks"
    )
    op.drop_index(
        "ix_personal_tasks_owner_id", table_name="personal_tasks"
    )
    op.drop_index("ix_personal_tasks_id", table_name="personal_tasks")
    op.drop_table("personal_tasks")
