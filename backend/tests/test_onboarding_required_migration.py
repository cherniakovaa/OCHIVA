import importlib.util
from pathlib import Path

from alembic.migration import MigrationContext
from alembic.operations import Operations
from sqlalchemy import create_engine, inspect, text


MIGRATION_FILE = (
    Path(__file__).resolve().parents[1]
    / "alembic"
    / "versions"
    / "c8b1e6a94f23_add_onboarding_required.py"
)
SPEC = importlib.util.spec_from_file_location("onboarding_required_migration", MIGRATION_FILE)
assert SPEC is not None and SPEC.loader is not None
MIGRATION = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MIGRATION)


def _run_migration(connection, operation) -> None:
    with Operations.context(MigrationContext.configure(connection)):
        operation()


def test_onboarding_required_migration_exempts_existing_users_and_preserves_data():
    engine = create_engine("sqlite://")
    with engine.begin() as connection:
        connection.execute(text(
            "CREATE TABLE users ("
            "id INTEGER PRIMARY KEY, "
            "email_verification_required BOOLEAN NOT NULL, "
            "email_verified_at DATETIME, "
            "onboarding_completed_at DATETIME, "
            "onboarding_purposes JSON, "
            "about_me VARCHAR(300))"
        ))
        connection.execute(text(
            "INSERT INTO users VALUES "
            "(1, TRUE, '2026-01-02', NULL, '[\"Project management\"]', 'legacy verified'), "
            "(2, TRUE, NULL, NULL, NULL, NULL), "
            "(3, FALSE, NULL, '2026-01-03', '[\"Task management\"]', 'completed account')"
        ))

        _run_migration(connection, MIGRATION.upgrade)

        users = connection.execute(text(
            "SELECT id, email_verification_required, email_verified_at, "
            "onboarding_completed_at, onboarding_purposes, about_me, onboarding_required "
            "FROM users ORDER BY id"
        )).all()
        assert [user.onboarding_required for user in users] == [False, False, False]
        assert users[0].email_verification_required == 1
        assert users[0].email_verified_at is not None
        assert users[0].onboarding_completed_at is None
        assert users[0].onboarding_purposes == '["Project management"]'
        assert users[0].about_me == "legacy verified"
        assert users[1].email_verification_required == 1
        assert users[1].email_verified_at is None
        assert users[1].onboarding_completed_at is None
        assert users[2].onboarding_completed_at is not None
        assert users[2].onboarding_purposes == '["Task management"]'
        assert users[2].about_me == "completed account"

        connection.execute(text(
            "INSERT INTO users (id, email_verification_required) VALUES (4, TRUE)"
        ))
        assert connection.execute(text(
            "SELECT onboarding_required FROM users WHERE id = 4"
        )).scalar_one() == 1

        _run_migration(connection, MIGRATION.downgrade)
        assert "onboarding_required" not in {
            column["name"] for column in inspect(connection).get_columns("users")
        }
        assert connection.execute(text("SELECT COUNT(*) FROM users")).scalar_one() == 4
        assert connection.execute(text(
            "SELECT onboarding_completed_at FROM users WHERE id = 3"
        )).scalar_one() is not None

    engine.dispose()
