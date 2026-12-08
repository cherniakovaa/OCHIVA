"""Add Workspace General settings."""

import sqlalchemy as sa
from alembic import op


revision = "f2c96f3b7de4"
down_revision = "d27e6a914c31"
branch_labels = None
depends_on = None


def upgrade() -> None:
    offline = op.get_context().as_sql
    if offline or not any(column["name"] == "description" for column in sa.inspect(op.get_bind()).get_columns("workspaces")):
        op.add_column("workspaces", sa.Column("description", sa.Text()), if_not_exists=offline)
    op.add_column("workspaces", sa.Column("time_zone", sa.String(64), server_default="UTC", nullable=False))
    op.add_column("workspaces", sa.Column("working_days", sa.JSON(), server_default="[1, 2, 3, 4, 5]", nullable=False))
    op.add_column("workspaces", sa.Column("daily_work_hours", sa.Float(), server_default="8", nullable=False))
    op.add_column("workspaces", sa.Column("project_creation_policy", sa.String(20), server_default="default", nullable=False))


def downgrade() -> None:
    for column in ("project_creation_policy", "daily_work_hours", "working_days", "time_zone"):
        op.drop_column("workspaces", column)
    if op.get_context().as_sql:
        op.execute("""
            DO $$ BEGIN
                IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'workspaces'::regclass
                               AND attname = 'team_type' AND NOT attisdropped) THEN
                    ALTER TABLE workspaces DROP COLUMN description;
                END IF;
            END $$
        """)
    elif not any(column["name"] == "team_type" for column in sa.inspect(op.get_bind()).get_columns("workspaces")):
        op.drop_column("workspaces", "description")
