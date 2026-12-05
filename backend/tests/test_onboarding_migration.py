import importlib.util
from pathlib import Path

from alembic.migration import MigrationContext
from alembic.operations import Operations
from sqlalchemy import create_engine, inspect, text


MIGRATION_FILE = (
    Path(__file__).resolve().parents[1]
    / "alembic"
    / "versions"
    / "d610be3c2a94_add_onboarding_persistence.py"
)
SPEC = importlib.util.spec_from_file_location("onboarding_migration", MIGRATION_FILE)
assert SPEC is not None and SPEC.loader is not None
MIGRATION = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MIGRATION)


def _run_migration(connection, operation) -> None:
    with Operations.context(MigrationContext.configure(connection)):
        operation()


def test_onboarding_migration_leaves_existing_users_incomplete_and_downgrades_safely():
    engine = create_engine("sqlite://")
    with engine.begin() as connection:
        connection.execute(text(
            "CREATE TABLE users (id INTEGER PRIMARY KEY, email_verified_at DATETIME, created_at DATETIME NOT NULL, updated_at DATETIME NOT NULL)"
        ))
        connection.execute(text(
            "CREATE TABLE workspaces (id INTEGER PRIMARY KEY, name VARCHAR(100) NOT NULL)"
        ))
        connection.execute(text(
            "INSERT INTO users (id, email_verified_at, created_at, updated_at) VALUES "
            "(1, '2026-01-02', '2026-01-01', '2026-01-03'), "
            "(2, NULL, '2026-01-01', '2026-01-03')"
        ))
        connection.execute(text(
            "INSERT INTO workspaces (id, name) VALUES (9, 'Existing Workspace')"
        ))

        _run_migration(connection, MIGRATION.upgrade)

        users = connection.execute(text(
            "SELECT id, onboarding_completed_at, about_me FROM users ORDER BY id"
        )).all()
        workspace = connection.execute(text(
            "SELECT id, name, team_type FROM workspaces WHERE id = 9"
        )).one()
        assert [(user.id, user.onboarding_completed_at, user.about_me) for user in users] == [
            (1, None, None),
            (2, None, None),
        ]
        assert (workspace.id, workspace.name, workspace.team_type) == (9, "Existing Workspace", None)

        _run_migration(connection, MIGRATION.downgrade)
        assert "onboarding_completed_at" not in {column["name"] for column in inspect(connection).get_columns("users")}
        assert "team_type" not in {column["name"] for column in inspect(connection).get_columns("workspaces")}
        assert connection.execute(text("SELECT id FROM users ORDER BY id")).scalars().all() == [1, 2]
        assert connection.execute(text("SELECT name FROM workspaces WHERE id = 9")).scalar_one() == "Existing Workspace"

    engine.dispose()
