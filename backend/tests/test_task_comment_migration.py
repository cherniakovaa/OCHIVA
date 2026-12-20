import importlib.util
import os
import re
import unittest
from pathlib import Path

from alembic.migration import MigrationContext
from alembic.operations import Operations
from sqlalchemy import create_engine
from sqlalchemy.engine import make_url


class TaskCommentMigrationTests(unittest.TestCase):
    def test_links_legacy_comments_and_keeps_ambiguous_text(self):
        test_database = os.getenv("TESTING_WORKFLOW_TEST_DATABASE")
        if not test_database:
            self.skipTest("Requires an isolated PostgreSQL database for testing workflow")
        target = make_url(test_database)
        if target.database != "ochiva_stage4_test" or not re.fullmatch(r"ochiva-stage4-[a-f0-9]{8}-pg", target.host or ""):
            self.fail("Use a disposable local ochiva-stage4 PostgreSQL container for migration tests")

        migration_path = Path(__file__).resolve().parents[1] / "alembic" / "versions" / (
            "d9c4a79e3b61_link_task_comments_to_status_history.py"
        )
        spec = importlib.util.spec_from_file_location("task_comment_migration", migration_path)
        migration = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(migration)

        engine = create_engine(test_database)
        self.addCleanup(engine.dispose)
        with engine.begin() as connection:
            connection.exec_driver_sql("""
                CREATE TEMP TABLE task_status_history (
                    id integer PRIMARY KEY, task_id integer NOT NULL, changed_by integer NOT NULL,
                    old_status text NOT NULL, new_status text NOT NULL, reason text,
                    created_at timestamp NOT NULL
                ) ON COMMIT DROP
            """)
            connection.exec_driver_sql("""
                CREATE TEMP TABLE task_comments (
                    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
                    task_id integer NOT NULL, user_id integer NOT NULL, body text NOT NULL,
                    created_at timestamp NOT NULL
                ) ON COMMIT DROP
            """)
            connection.exec_driver_sql("""
                INSERT INTO task_status_history VALUES
                    (1, 1, 2, 'In Testing', 'Needs Fixes', 'Unique report', '2026-12-20 12:00:00'),
                    (2, 1, 2, 'In Testing', 'Needs Fixes', 'Ambiguous report', '2026-12-20 12:10:00'),
                    (3, 1, 2, 'In Testing', 'Needs Fixes', 'Report without comment', '2026-12-20 12:20:00'),
                    (4, 1, 2, 'In Testing', 'Done', NULL, '2026-12-20 12:30:00')
            """)
            connection.exec_driver_sql("""
                INSERT INTO task_comments (task_id, user_id, body, created_at) VALUES
                    (1, 2, 'Unique report', '2026-12-20 12:00:01'),
                    (1, 2, 'Ambiguous report', '2026-12-20 12:10:01'),
                    (1, 2, 'Ambiguous report', '2026-12-20 12:10:02'),
                    (2, 2, 'Unique report', '2026-12-20 12:00:01'),
                    (1, 2, 'Ordinary comment', '2026-12-20 12:45:00')
            """)

            with Operations.context(MigrationContext.configure(connection)):
                migration.upgrade()

            rows = connection.exec_driver_sql("""
                SELECT id, status_history_id, body FROM task_comments ORDER BY id
            """).all()
            self.assertEqual(rows, [
                (1, 1, "Unique report"),
                (2, None, "Ambiguous report"),
                (3, None, "Ambiguous report"),
                (4, None, "Unique report"),
                (5, None, "Ordinary comment"),
                (6, 2, "Ambiguous report"),
                (7, 3, "Report without comment"),
            ])
