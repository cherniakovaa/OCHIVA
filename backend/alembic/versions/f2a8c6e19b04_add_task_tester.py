"""Add an optional responsible tester to project tasks."""

import sqlalchemy as sa
from alembic import op

revision = "f2a8c6e19b04"
down_revision = "d27e6a914c31"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Local task visibility builds may already have added the tester column and index.
    op.add_column("tasks", sa.Column("tester_id", sa.Integer(), nullable=True), if_not_exists=True)
    op.drop_constraint("fk_tasks_tester_id_users", "tasks", type_="foreignkey", if_exists=True)
    op.create_foreign_key("fk_tasks_tester_id", "tasks", "users", ["tester_id"], ["id"], ondelete="SET NULL")
    op.create_index("ix_tasks_tester_id", "tasks", ["tester_id"], if_not_exists=True)


def downgrade() -> None:
    op.drop_index("ix_tasks_tester_id", table_name="tasks")
    op.drop_constraint("fk_tasks_tester_id", "tasks", type_="foreignkey")
    op.drop_column("tasks", "tester_id")
