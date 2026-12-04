"""Store private Testing Hub checklists."""

import sqlalchemy as sa
from alembic import op

revision = "d8f2b5a0c713"
down_revision = "f2a8c6e19b04"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "tester_checklists",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("workspace_id", sa.Integer(), sa.ForeignKey("workspaces.id"), nullable=False),
        sa.Column("owner_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("project_id", sa.Integer(), sa.ForeignKey("projects.id", ondelete="SET NULL")),
        sa.Column("name", sa.String(120), nullable=False),
        sa.Column("description", sa.Text()),
        sa.Column("platform", sa.String(60)),
        sa.Column("checklist_type", sa.String(60), nullable=False),
        sa.Column("content_markdown", sa.Text(), nullable=False),
        sa.Column("is_archived", sa.Boolean(), server_default=sa.false(), nullable=False),
        sa.Column("created_at", sa.DateTime(), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_tester_checklists_owner_workspace", "tester_checklists", ["owner_id", "workspace_id", "is_archived"])
    op.create_index("ix_tester_checklists_project_id", "tester_checklists", ["project_id"])


def downgrade() -> None:
    op.drop_table("tester_checklists")
