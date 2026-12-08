"""Persist onboarding profile and personal Workspace answers.

Revision ID: d610be3c2a94
Revises: d27e6a914c31
"""

from alembic import op
import sqlalchemy as sa


revision = "d610be3c2a94"
down_revision = "d27e6a914c31"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("users", sa.Column("about_me", sa.String(length=300), nullable=True))
    op.add_column("users", sa.Column("onboarding_purposes", sa.JSON(), nullable=True))
    op.add_column("users", sa.Column("onboarding_completed_at", sa.DateTime(), nullable=True))

    op.add_column("workspaces", sa.Column("team_type", sa.String(length=40), nullable=True))
    op.add_column("workspaces", sa.Column("team_size", sa.String(length=20), nullable=True))
    op.add_column("workspaces", sa.Column("workspace_type", sa.String(length=40), nullable=True))
    offline = op.get_context().as_sql
    if offline or not any(column["name"] == "description" for column in sa.inspect(op.get_bind()).get_columns("workspaces")):
        op.add_column("workspaces", sa.Column("description", sa.String(length=300)), if_not_exists=offline)

    # Completion cannot be inferred for accounts created before tracking existed.


def downgrade() -> None:
    if op.get_context().as_sql:
        op.execute("""
            DO $$ BEGIN
                IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'workspaces'::regclass
                               AND attname = 'time_zone' AND NOT attisdropped) THEN
                    ALTER TABLE workspaces DROP COLUMN description;
                END IF;
            END $$
        """)
    elif not any(column["name"] == "time_zone" for column in sa.inspect(op.get_bind()).get_columns("workspaces")):
        op.drop_column("workspaces", "description")
    op.drop_column("workspaces", "workspace_type")
    op.drop_column("workspaces", "team_size")
    op.drop_column("workspaces", "team_type")

    op.drop_column("users", "onboarding_completed_at")
    op.drop_column("users", "onboarding_purposes")
    op.drop_column("users", "about_me")
