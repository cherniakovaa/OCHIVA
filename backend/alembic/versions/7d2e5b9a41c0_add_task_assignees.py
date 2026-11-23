"""Allow tasks to have multiple project members assigned."""

from alembic import op
import sqlalchemy as sa


revision = "7d2e5b9a41c0"
down_revision = "8a4f2b6c1d90"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_unique_constraint("uq_tasks_id_project", "tasks", ["id", "project_id"])
    op.create_table(
        "task_assignees",
        sa.Column("task_id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("project_id", sa.Integer(), nullable=False),
        sa.PrimaryKeyConstraint("task_id", "user_id"),
        sa.ForeignKeyConstraint(
            ["task_id", "project_id"], ["tasks.id", "tasks.project_id"], ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(
            ["project_id", "user_id"], ["project_members.project_id", "project_members.user_id"], ondelete="CASCADE"
        ),
    )
    op.create_index("ix_task_assignees_project_user", "task_assignees", ["project_id", "user_id"])
    op.execute(
        """
        INSERT INTO task_assignees (task_id, user_id, project_id)
        SELECT tasks.id, tasks.assignee_id, tasks.project_id
        FROM tasks
        JOIN project_members
            ON project_members.project_id = tasks.project_id
            AND project_members.user_id = tasks.assignee_id
        """
    )
    op.drop_index("ix_tasks_assignee_id", table_name="tasks")
    op.drop_column("tasks", "assignee_id")


def downgrade() -> None:
    op.add_column("tasks", sa.Column("assignee_id", sa.Integer(), nullable=True))
    op.create_foreign_key("tasks_assignee_id_fkey", "tasks", "users", ["assignee_id"], ["id"], ondelete="SET NULL")
    op.create_index("ix_tasks_assignee_id", "tasks", ["assignee_id"])
    op.execute(
        """
        UPDATE tasks
        SET assignee_id = (
            SELECT MIN(task_assignees.user_id)
            FROM task_assignees
            WHERE task_assignees.task_id = tasks.id
        )
        """
    )
    op.drop_table("task_assignees")
    op.drop_constraint("uq_tasks_id_project", "tasks", type_="unique")
