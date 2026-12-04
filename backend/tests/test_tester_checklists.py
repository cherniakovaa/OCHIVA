import unittest

from fastapi import HTTPException
from pydantic import ValidationError
from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from app.api import tester_checklists as checklists
from app.db.base import Base
from app.models.project import Project
from app.models.project_member import ProjectMember
from app.models.user import User
from app.models.workspace import Workspace
from app.models.workspace_member import WorkspaceMember


class TesterChecklistTests(unittest.TestCase):
    def setUp(self):
        engine = create_engine("sqlite+pysqlite://")
        self.addCleanup(engine.dispose)
        Base.metadata.create_all(engine)
        self.db = Session(engine)
        self.addCleanup(self.db.close)
        self.owner = User(id=1, username="tester", email="tester@example.test", password_hash="fixture")
        self.admin = User(id=2, username="admin", email="admin@example.test", password_hash="fixture")
        self.db.add_all([
            self.owner, self.admin,
            Workspace(id=1, name="Current", created_by=2),
            Workspace(id=2, name="Other", created_by=2),
            WorkspaceMember(workspace_id=1, user_id=1, role="Member"),
            WorkspaceMember(workspace_id=1, user_id=2, role="Admin"),
            Project(id=1, workspace_id=1, name="Testing project", created_by=2),
            Project(id=2, workspace_id=2, name="Other workspace project", created_by=2),
            ProjectMember(project_id=1, user_id=1, role="Tester"),
            ProjectMember(project_id=1, user_id=2, role="PM"),
        ])
        self.db.commit()

    def create(self, project_id=None):
        return checklists.create_checklist(
            checklists.ChecklistCreate(
                workspace_id=1, project_id=project_id, name="Login", checklist_type="Functional",
                content_markdown="- [ ] Sign in",
            ), self.owner, self.db,
        )

    def test_project_tester_can_create_edit_and_archive(self):
        self.assertTrue(checklists.get_testing_context(1, self.owner, self.db).can_use_testing_hub)
        self.assertFalse(checklists.get_testing_context(1, self.admin, self.db).can_use_testing_hub)
        checklist = self.create(project_id=1)
        checklists.update_checklist(checklist.id, checklists.ChecklistUpdate(content_markdown="- [ ] Sign out"), self.owner, self.db)
        page = checklists.list_checklists(1, user=self.owner, db=self.db)
        self.assertEqual((page.total, page.checklists[0].content_markdown), (1, "- [ ] Sign out"))
        checklists.archive_checklist(checklist.id, self.owner, self.db)
        self.assertEqual(checklists.list_checklists(1, user=self.owner, db=self.db).total, 0)
        archived = checklists.list_checklists(1, archived=True, user=self.owner, db=self.db)
        self.assertEqual([item.id for item in archived.checklists], [checklist.id])
        with self.assertRaises(HTTPException) as error:
            checklists.update_checklist(checklist.id, checklists.ChecklistUpdate(name="Changed"), self.owner, self.db)
        self.assertEqual(error.exception.status_code, 409)

    def test_workspace_admin_cannot_read_edit_or_archive_private_checklist(self):
        checklist = self.create()
        operations = (
            lambda: checklists.read_checklist(checklist.id, self.admin, self.db),
            lambda: checklists.update_checklist(checklist.id, checklists.ChecklistUpdate(name="Changed"), self.admin, self.db),
            lambda: checklists.archive_checklist(checklist.id, self.admin, self.db),
        )
        for operation in operations:
            with self.assertRaises(HTTPException) as error:
                operation()
            self.assertEqual(error.exception.status_code, 404)
        self.assertEqual(checklists.read_checklist(checklist.id, self.owner, self.db).name, "Login")

    def test_cross_workspace_and_revoked_project_access(self):
        with self.assertRaises(HTTPException) as error:
            self.create(project_id=2)
        self.assertEqual(error.exception.status_code, 404)
        linked = self.create(project_id=1)
        general = self.create()
        self.db.query(WorkspaceMember).filter_by(workspace_id=1, user_id=1).one().role = "Tester"
        self.db.query(ProjectMember).filter_by(project_id=1, user_id=1).delete()
        self.db.commit()
        page = checklists.list_checklists(1, user=self.owner, db=self.db)
        self.assertEqual([item.id for item in page.checklists], [general.id])
        with self.assertRaises(HTTPException) as error:
            checklists.read_checklist(linked.id, self.owner, self.db)
        self.assertEqual(error.exception.status_code, 404)

    def test_checklist_cannot_submit_plain_text_or_set_ownership(self):
        with self.assertRaises(ValidationError):
            checklists.ChecklistUpdate(content_markdown="Plain text")
        with self.assertRaises(ValidationError):
            checklists.ChecklistUpdate.model_validate({"owner_id": 2})

    def test_checklist_filters_apply_before_pagination(self):
        project = self.create(project_id=1)
        checklists.update_checklist(project.id, checklists.ChecklistUpdate(platform="Web"), self.owner, self.db)
        self.create()
        page = checklists.list_checklists(
            1, limit=1, user=self.owner, db=self.db,
            project_id=1, platform="Web", checklist_type="Functional",
        )
        self.assertEqual((page.total, [item.id for item in page.checklists]), (1, [project.id]))
        self.assertEqual((page.platforms, page.checklist_types), (["Web"], ["Functional"]))

    def test_checklist_routes_are_registered(self):
        from app.main import app

        paths = app.openapi()["paths"]
        self.assertIn("get", paths["/api/me/testing-context"])
        self.assertIn("post", paths["/api/me/tester-checklists"])
        self.assertIn("delete", paths["/api/tester-checklists/{checklist_id}"])
