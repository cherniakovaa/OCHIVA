import unittest

from fastapi import HTTPException
from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from app.api import personal_tasks, pm_work
from app.db.base import Base
from app.models.personal_task import PersonalTask
from app.models.project import Project
from app.models.project_member import ProjectMember
from app.models.task import Task
from app.models.user import User
from app.models.workspace import Workspace
from app.models.workspace_member import WorkspaceMember
from app.schemas.personal_task import PersonalTaskUpdate


class MyWorkApiTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite+pysqlite://")
        Base.metadata.create_all(self.engine)
        self.db = Session(self.engine)

        self.admin = User(id=1, username="admin", email="admin@example.test", password_hash="fixture")
        self.pm = User(id=2, username="pm", email="pm@example.test", password_hash="fixture", first_name="Project", last_name="Manager")
        self.other = User(id=3, username="other", email="other@example.test", password_hash="fixture")
        self.db.add_all([
            self.admin,
            self.pm,
            self.other,
            Workspace(id=1, name="Workspace", created_by=1),
            Workspace(id=2, name="Other Workspace", created_by=3),
            WorkspaceMember(workspace_id=1, user_id=1, role="Admin"),
            WorkspaceMember(workspace_id=1, user_id=2, role="PM"),
            WorkspaceMember(workspace_id=2, user_id=3, role="Admin"),
        ])
        self.db.commit()

    def tearDown(self):
        self.db.close()
        self.engine.dispose()

    def test_pm_work_separates_personal_managed_and_assigned_tasks(self):
        project = Project(id=1, workspace_id=1, name="Website", created_by=self.admin.id)
        self.db.add(project)
        self.db.add(ProjectMember(project_id=project.id, user_id=self.pm.id, role="PM"))

        managed_task = Task(project_id=project.id, title="Managed task", created_by=self.pm.id)
        assigned_task = Task(project_id=project.id, title="Assigned task", created_by=self.admin.id)
        assigned_task.set_assignees([self.pm.id])
        self.db.add_all([
            managed_task,
            assigned_task,
            PersonalTask(workspace_id=1, owner_id=self.pm.id, title="Call client"),
        ])
        self.db.commit()

        response = pm_work.read_pm_work(
            workspace_id=1,
            current_user=self.admin,
            db=self.db,
        )

        self.assertEqual(len(response.project_managers), 1)
        manager = response.project_managers[0]
        self.assertEqual(manager.username, "pm")
        self.assertEqual([project.id for project in manager.projects], [1])
        self.assertEqual([task.title for task in manager.personal_tasks], ["Call client"])
        self.assertEqual(
            {task.title for task in manager.managed_project_tasks},
            {"Managed task", "Assigned task"},
        )
        self.assertEqual([task.title for task in manager.assigned_to_pm], ["Assigned task"])

    def test_pm_work_is_admin_only_and_workspace_scoped(self):
        with self.assertRaises(HTTPException) as non_admin:
            pm_work.read_pm_work(1, current_user=self.pm, db=self.db)
        self.assertEqual(non_admin.exception.status_code, 403)

        with self.assertRaises(HTTPException) as unknown_workspace:
            pm_work.read_pm_work(2, current_user=self.admin, db=self.db)
        self.assertEqual(unknown_workspace.exception.status_code, 404)

    def test_personal_task_updates_require_owner(self):
        task = PersonalTask(workspace_id=1, owner_id=self.pm.id, title="Private task")
        self.db.add(task)
        self.db.commit()

        with self.assertRaises(HTTPException) as raised:
            personal_tasks.update_personal_task(
                workspace_id=1,
                task_id=task.id,
                payload=PersonalTaskUpdate(title="Changed"),
                current_user=self.admin,
                db=self.db,
            )
        self.assertEqual(raised.exception.status_code, 404)
