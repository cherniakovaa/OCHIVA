"""Create work sessions, time entries, and correction history."""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision = "f1b83ea27d64"
down_revision = "d27e6a914c31"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table('work_sessions',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('user_id', sa.Integer(), nullable=False),
        sa.Column('start_key', sa.String(length=36), nullable=False),
        sa.Column('started_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('ended_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('status', sa.String(length=12), nullable=False),
        sa.Column('version', sa.Integer(), server_default='1', nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.CheckConstraint("(status IN ('running', 'paused') AND ended_at IS NULL) OR (status = 'completed' AND ended_at IS NOT NULL AND ended_at > started_at)", name='ck_work_sessions_state'),
        sa.CheckConstraint('version > 0', name='ck_work_sessions_version'),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], ),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('id', 'user_id', name='uq_work_sessions_owner'),
        sa.UniqueConstraint('user_id', 'start_key', name='uq_work_sessions_start')
    )
    op.create_index('uq_work_sessions_unfinished', 'work_sessions', ['user_id'], unique=True, postgresql_where=sa.text('ended_at IS NULL'), sqlite_where=sa.text('ended_at IS NULL'))
    op.create_table('time_entries',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('work_session_id', sa.Integer(), nullable=True),
        sa.Column('user_id', sa.Integer(), nullable=False),
        sa.Column('workspace_id', sa.Integer(), nullable=True),
        sa.Column('project_id', sa.Integer(), nullable=True),
        sa.Column('task_id', sa.Integer(), nullable=True),
        sa.Column('personal_task_id', sa.Integer(), nullable=True),
        sa.Column('context_label', sa.String(length=120), nullable=True),
        sa.Column('context_kind', sa.String(length=16), nullable=False),
        sa.Column('request_key', sa.String(length=36), nullable=True),
        sa.Column('started_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('ended_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('entry_type', sa.String(length=8), nullable=False),
        sa.Column('source', sa.String(length=8), nullable=False),
        sa.Column('description', sa.Text(), nullable=True),
        sa.Column('version', sa.Integer(), server_default='1', nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.Column('voided_at', sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint("(source = 'timer' AND work_session_id IS NOT NULL AND request_key IS NULL AND entry_type IN ('work', 'break')) OR (source = 'manual' AND work_session_id IS NULL AND request_key IS NOT NULL AND entry_type = 'work' AND ended_at IS NOT NULL)", name='ck_time_entries_source'),
        sa.CheckConstraint("context_kind IN ('unassigned', 'workspace', 'project', 'project_task', 'personal_task')", name='ck_time_entries_context_kind'),
        sa.CheckConstraint("voided_at IS NULL OR (ended_at IS NOT NULL AND entry_type = 'work')", name='ck_time_entries_void'),
        sa.CheckConstraint('ended_at IS NULL OR ended_at > started_at', name='ck_time_entries_dates'),
        sa.CheckConstraint('task_id IS NULL OR personal_task_id IS NULL', name='ck_time_entries_one_task'),
        sa.CheckConstraint('version > 0', name='ck_time_entries_version'),
        sa.ForeignKeyConstraint(['personal_task_id'], ['personal_tasks.id'], ondelete='SET NULL'),
        sa.ForeignKeyConstraint(['project_id'], ['projects.id'], ondelete='SET NULL'),
        sa.ForeignKeyConstraint(['task_id'], ['tasks.id'], ondelete='SET NULL'),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], ),
        sa.ForeignKeyConstraint(['work_session_id', 'user_id'], ['work_sessions.id', 'work_sessions.user_id'], ),
        sa.ForeignKeyConstraint(['workspace_id'], ['workspaces.id'], ondelete='SET NULL'),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('user_id', 'request_key', name='uq_time_entries_request')
    )
    op.create_index('ix_time_entries_personal_task', 'time_entries', ['personal_task_id'], unique=False)
    op.create_index('ix_time_entries_project_started', 'time_entries', ['project_id', 'started_at'], unique=False)
    op.create_index('ix_time_entries_session', 'time_entries', ['work_session_id'], unique=False)
    op.create_index('ix_time_entries_task', 'time_entries', ['task_id'], unique=False)
    op.create_index('ix_time_entries_user_started', 'time_entries', ['user_id', 'started_at'], unique=False)
    op.create_index('ix_time_entries_workspace_started', 'time_entries', ['workspace_id', 'started_at'], unique=False)
    op.create_index('uq_time_entries_open', 'time_entries', ['user_id'], unique=True, postgresql_where=sa.text('ended_at IS NULL'), sqlite_where=sa.text('ended_at IS NULL'))
    op.create_table('time_entry_revisions',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('time_entry_id', sa.Integer(), nullable=False),
        sa.Column('changed_by', sa.Integer(), nullable=False),
        sa.Column('changed_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.Column('action', sa.String(length=8), nullable=False),
        sa.Column('previous_values', sa.JSON().with_variant(postgresql.JSONB(astext_type=sa.Text()), 'postgresql'), nullable=False),
        sa.Column('new_values', sa.JSON().with_variant(postgresql.JSONB(astext_type=sa.Text()), 'postgresql'), nullable=False),
        sa.Column('reason', sa.Text(), nullable=True),
        sa.CheckConstraint("action IN ('correct', 'void')", name='ck_time_entry_revisions_action'),
        sa.ForeignKeyConstraint(['changed_by'], ['users.id'], ),
        sa.ForeignKeyConstraint(['time_entry_id'], ['time_entries.id'], ),
        sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_time_entry_revisions_time_entry_id'), 'time_entry_revisions', ['time_entry_id'], unique=False)


def downgrade() -> None:
    op.drop_table("time_entry_revisions")
    op.drop_table("time_entries")
    op.drop_table("work_sessions")
