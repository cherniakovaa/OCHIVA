"""Add workspace-specific roles and qualifications."""

from alembic import op
import sqlalchemy as sa

revision = "8f67be91c2a4"
down_revision = "7d2e5b9a41c0"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "workspace_qualifications",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("workspace_id", sa.Integer(), sa.ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False),
        sa.Column("role", sa.String(20), nullable=False),
        sa.Column("name", sa.String(80), nullable=False),
        sa.Column("name_key", sa.String(240), nullable=False),
        sa.UniqueConstraint("workspace_id", "role", "name_key", name="uq_workspace_qualification_name"),
    )
    op.add_column("workspace_members", sa.Column("qualification", sa.String(80)))
    op.execute("UPDATE workspace_members SET role = 'Employee' WHERE role = 'Member'")
    op.add_column(
        "workspace_invitations",
        sa.Column("role", sa.String(20), nullable=False, server_default="Employee"),
    )
    op.alter_column("workspace_invitations", "role", server_default=None)
    op.add_column("workspace_invitations", sa.Column("qualification", sa.String(80)))


def downgrade() -> None:
    op.drop_column("workspace_invitations", "qualification")
    op.drop_column("workspace_invitations", "role")
    op.execute("UPDATE workspace_members SET role = 'Member' WHERE role IN ('PM', 'Employee', 'Tester')")
    op.drop_column("workspace_members", "qualification")
    op.drop_table("workspace_qualifications")
