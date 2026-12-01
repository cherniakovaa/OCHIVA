import importlib.util
from pathlib import Path
import unittest

from alembic.migration import MigrationContext
from alembic.operations import Operations
from sqlalchemy import create_engine, text


class ProjectHeadMigrationTests(unittest.TestCase):
    def test_migration_backfills_heads_without_rewriting_roles(self):
        migration_path = (
            Path(__file__).resolve().parents[1]
            / "alembic"
            / "versions"
            / "d27e6a914c31_add_project_head_designation.py"
        )
        spec = importlib.util.spec_from_file_location("project_head_migration", migration_path)
        migration = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(migration)

        engine = create_engine("sqlite+pysqlite://")
        self.addCleanup(engine.dispose)
        with engine.begin() as connection:
            connection.exec_driver_sql(
                "CREATE TABLE project_members (id INTEGER PRIMARY KEY, role VARCHAR(20) NOT NULL)"
            )
            connection.exec_driver_sql(
                "INSERT INTO project_members (id, role) VALUES (1, 'Owner'), (2, 'PM'), (3, 'Tester')"
            )
            context = MigrationContext.configure(connection)
            with Operations.context(context):
                migration.upgrade()

            rows = connection.execute(text(
                "SELECT role, is_project_head FROM project_members ORDER BY id"
            )).all()
            connection.exec_driver_sql(
                "INSERT INTO project_members (id, role, is_project_head) VALUES (4, 'Employee', TRUE)"
            )
            with Operations.context(context), self.assertRaisesRegex(RuntimeError, "would lose their designation"):
                migration.downgrade()
            column_names = [row[1] for row in connection.exec_driver_sql("PRAGMA table_info(project_members)")]

        self.assertEqual(rows, [("Owner", True), ("PM", False), ("Tester", False)])
        self.assertEqual(migration.down_revision, ("61902890840b", "a7c9e1f2b4d6"))
        self.assertIn("is_project_head", column_names)


if __name__ == "__main__":
    unittest.main()
