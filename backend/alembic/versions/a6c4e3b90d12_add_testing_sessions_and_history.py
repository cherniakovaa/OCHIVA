"""Persist Testing Hub sessions, result snapshots, and Task status history."""

import sqlalchemy as sa
from alembic import op

revision = "a6c4e3b90d12"
down_revision = "d8f2b5a0c713"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "tester_testing_sessions",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("workspace_id", sa.Integer(), sa.ForeignKey("workspaces.id"), nullable=False),
        sa.Column("project_id", sa.Integer(), sa.ForeignKey("projects.id", name="fk_testing_session_project"), nullable=False),
        sa.Column("task_id", sa.Integer(), sa.ForeignKey("tasks.id", name="fk_testing_session_task"), nullable=False),
        sa.Column("checklist_id", sa.Integer(), sa.ForeignKey("tester_checklists.id"), nullable=False),
        sa.Column("tester_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("platform", sa.String(60)),
        sa.Column("status", sa.String(20), server_default="In Progress", nullable=False),
        sa.Column("started_at", sa.DateTime(), server_default=sa.func.now(), nullable=False),
        sa.Column("completed_at", sa.DateTime()),
        sa.Column("created_at", sa.DateTime(), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_testing_session_active_task", "tester_testing_sessions", ["task_id"], unique=True,
                    postgresql_where=sa.text("status = 'In Progress'"))
    op.create_index("ix_testing_session_tester_workspace", "tester_testing_sessions", ["tester_id", "workspace_id", "status"])
    op.create_index("ix_tester_testing_sessions_project_id", "tester_testing_sessions", ["project_id"])
    op.create_index("ix_tester_testing_sessions_task_id", "tester_testing_sessions", ["task_id"])
    op.create_table(
        "tester_testing_results",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("session_id", sa.Integer(), sa.ForeignKey("tester_testing_sessions.id"), nullable=False),
        sa.Column("item_key", sa.String(36), nullable=False),
        sa.Column("item_position", sa.Integer(), nullable=False),
        sa.Column("item_text", sa.Text(), nullable=False),
        sa.Column("result", sa.String(20), server_default="Not tested", nullable=False),
        sa.Column("expected_result", sa.Text()),
        sa.Column("actual_result", sa.Text()),
        sa.Column("comment", sa.Text()),
        sa.Column("created_at", sa.DateTime(), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), server_default=sa.func.now(), nullable=False),
        sa.UniqueConstraint("session_id", "item_key", name="uq_testing_result_item"),
    )
    op.create_table(
        "task_status_history",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("task_id", sa.Integer(), sa.ForeignKey("tasks.id", name="fk_task_history_task"), nullable=False),
        sa.Column("changed_by", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("old_status", sa.String(20), nullable=False),
        sa.Column("new_status", sa.String(20), nullable=False),
        sa.Column("reason", sa.Text()),
        sa.Column("testing_session_id", sa.Integer(), sa.ForeignKey("tester_testing_sessions.id")),
        sa.Column("attachment_id", sa.Integer(), sa.ForeignKey("task_attachments.id", name="fk_task_history_attachment")),
        sa.Column("created_at", sa.DateTime(), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_task_status_history_task_id", "task_status_history", ["task_id"])
    op.create_index("ix_task_status_history_attachment_id", "task_status_history", ["attachment_id"])


def downgrade() -> None:
    op.drop_table("task_status_history")
    op.drop_table("tester_testing_results")
    op.drop_table("tester_testing_sessions")
