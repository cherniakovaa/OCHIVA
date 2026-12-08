from logging.config import fileConfig

from alembic import context
from sqlalchemy import create_engine
from sqlalchemy.pool import NullPool

from app.core.config import settings

config = context.config

if config.config_file_name is not None:
    fileConfig(config.config_file_name)

from app.db.base import Base
from app.models.user import User
from app.models.workspace import Workspace
from app.models.workspace_member import WorkspaceMember
from app.models.invitation import WorkspaceInvitation
from app.models.user_preferences import UserPreferences
from app.models.project import Project
from app.models.project_member import ProjectMember
from app.models.task import Task
from app.models.task import TaskAccess, TaskComment
from app.models.attachment_cleanup_job import AttachmentCleanupJob
from app.models.task_attachment import TaskAttachment
from app.models.email_token import EmailToken
from app.models.personal_task import PersonalTask
from app.models.tester_checklist import TesterChecklist
from app.models.testing_session import TaskStatusHistory, TestingResult, TestingSession
from app.models.time_tracking import WorkSession, TimeEntry, TimeEntryRevision


target_metadata = Base.metadata


def run_migrations_offline() -> None:
    """Configure Alembic to emit SQL without creating a database connection."""
    context.configure(
        url=settings.get_database_url(),
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
    )

    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    """Run migrations using the configured PostgreSQL connection."""
    connectable = create_engine(
        settings.get_database_url(),
        poolclass=NullPool,
    )

    with connectable.connect() as connection:
        context.configure(
            connection=connection,
            target_metadata=target_metadata,
        )

        with context.begin_transaction():
            context.run_migrations()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
