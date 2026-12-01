import unittest
from datetime import date

from fastapi import HTTPException
from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from app.api import personal_tasks, pm_work, tasks
from app.db.base import Base
from app.models.personal_task import PersonalTask
from app.models.project import Project
from app.models.project_member import ProjectMember
from app.models.task import Task
from app.models.user import User
from app.models.workspace import Workspace
from app.models.workspace_member import WorkspaceMember
from app.schemas.personal_task import PersonalTaskStatusUpdate, PersonalTaskUpdate
from app.schemas.task import TaskUpdate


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
        assigned_task = Task(
            project_id=project.id,
            title="Assigned task",
            status="In Progress",
            due_date=date(2000, 1, 1),
            created_by=self.admin.id,
        )
        assigned_task.set_assignees([self.pm.id])
        completed_task = Task(project_id=project.id, title="Completed assigned task", status="Done", created_by=self.admin.id)
        completed_task.set_assignees([self.pm.id])
        other_project = Project(id=2, workspace_id=1, name="Support", created_by=self.admin.id)
        other_project_assigned_task = Task(
            project_id=other_project.id,
            title="Assigned outside managed project",
            status="In Progress",
            created_by=self.admin.id,
        )
        other_project_assigned_task.set_assignees([self.pm.id])
        self.db.add_all([
            managed_task,
            assigned_task,
            completed_task,
            other_project,
            ProjectMember(project_id=other_project.id, user_id=self.pm.id, role="Employee"),
            other_project_assigned_task,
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
            {"Managed task", "Assigned task", "Completed assigned task"},
        )
        self.assertEqual(
            {task.title for task in manager.assigned_to_pm},
            {"Assigned task", "Completed assigned task", "Assigned outside managed project"},
        )
        self.assertEqual(manager.active_task_count, 4)
        self.assertEqual(manager.completed_task_count, 1)
        self.assertEqual(manager.overdue_task_count, 1)

    def test_pm_work_manager_selection_uses_project_roles(self):
        membership = self.db.query(WorkspaceMember).filter_by(workspace_id=1, user_id=self.pm.id).one()
        membership.role = "Employee"
        project = Project(id=1, workspace_id=1, name="Managed", created_by=self.admin.id)
        other_project = Project(id=2, workspace_id=1, name="Not managed", created_by=self.admin.id)
        remote_project = Project(id=3, workspace_id=2, name="Other workspace", created_by=self.other.id)
        self.db.add_all([
            project,
            other_project,
            remote_project,
            ProjectMember(project_id=project.id, user_id=self.pm.id, role="PM"),
            WorkspaceMember(workspace_id=1, user_id=self.other.id, role="PM"),
            ProjectMember(project_id=other_project.id, user_id=self.other.id, role="Employee"),
            ProjectMember(project_id=remote_project.id, user_id=self.other.id, role="PM"),
        ])
        self.db.commit()

        managers = pm_work.get_project_managers(self.db, 1)

        self.assertEqual([user.id for _, user in managers], [self.pm.id])

    def test_pm_work_includes_project_heads_and_scopes_their_projects(self):
        head = User(id=4, username="head", email="head@example.test", password_hash="fixture")
        self.db.add_all([
            head,
            WorkspaceMember(workspace_id=1, user_id=head.id, role="Employee"),
            Project(id=4, workspace_id=1, name="Head project one", created_by=self.admin.id),
            Project(id=5, workspace_id=1, name="Head project two", created_by=self.admin.id),
            Project(id=6, workspace_id=2, name="Remote project", created_by=self.other.id),
            ProjectMember(project_id=4, user_id=head.id, role="Tester", is_project_head=True),
            ProjectMember(project_id=5, user_id=head.id, role="Employee", is_project_head=True),
            ProjectMember(project_id=6, user_id=head.id, role="PM"),
        ])
        self.db.commit()

        managers = pm_work.get_project_managers(self.db, 1)
        self.assertEqual([user.id for _, user in managers], [head.id])
        self.assertEqual([project.id for project in pm_work.manager_projects(self.db, 1, head.id)], [4, 5])

    def test_my_work_returns_only_workspace_and_project_scoped_user_tasks(self):
        project = Project(id=1, workspace_id=1, name="Project", created_by=self.admin.id)
        remote_project = Project(id=2, workspace_id=2, name="Other workspace", created_by=self.other.id)
        assigned_task = Task(project_id=project.id, title="My assigned task", created_by=self.admin.id)
        assigned_task.set_assignees([self.pm.id])
        other_task = Task(project_id=remote_project.id, title="Other user's task", created_by=self.other.id)
        other_task.set_assignees([self.other.id])
        self.db.add_all([
            project,
            remote_project,
            ProjectMember(project_id=project.id, user_id=self.pm.id, role="Employee"),
            ProjectMember(project_id=remote_project.id, user_id=self.other.id, role="PM"),
            WorkspaceMember(workspace_id=1, user_id=self.other.id, role="Employee"),
            assigned_task,
            other_task,
            PersonalTask(workspace_id=1, owner_id=self.pm.id, title="My personal task"),
            PersonalTask(workspace_id=1, owner_id=self.other.id, title="Other personal task"),
        ])
        self.db.commit()

        result = personal_tasks.get_my_work(1, current_user=self.pm, db=self.db)

        self.assertEqual([task.title for task in result.project_tasks], ["My assigned task"])
        self.assertEqual([task.title for task in result.personal_tasks], ["My personal task"])
        with self.assertRaises(HTTPException) as raised:
            personal_tasks.get_my_work(2, current_user=self.pm, db=self.db)
        self.assertEqual(raised.exception.status_code, 404)

    def test_personal_task_status_updates_require_owner(self):
        task = PersonalTask(workspace_id=1, owner_id=self.pm.id, title="Private task")
        self.db.add(task)
        self.db.commit()

        updated = personal_tasks.update_personal_task_status(
            workspace_id=1,
            task_id=task.id,
            payload=PersonalTaskStatusUpdate(status="In Progress"),
            current_user=self.pm,
            db=self.db,
        )
        self.assertEqual(updated.status, "In Progress")

        with self.assertRaises(HTTPException) as raised:
            personal_tasks.update_personal_task_status(
                workspace_id=1,
                task_id=task.id,
                payload=PersonalTaskStatusUpdate(status="Done"),
                current_user=self.admin,
                db=self.db,
            )
        self.assertEqual(raised.exception.status_code, 404)
        self.db.refresh(task)
        self.assertEqual(task.status, "In Progress")

    def test_project_task_status_updates_require_project_membership(self):
        project = Project(id=1, workspace_id=1, name="Project", created_by=self.admin.id)
        task = Task(project_id=project.id, title="Assigned task", created_by=self.admin.id)
        self.db.add_all([
            project,
            ProjectMember(project_id=project.id, user_id=self.pm.id, role="Employee"),
            task,
        ])
        self.db.commit()

        updated = tasks.update_task(
            project.id,
            task.id,
            TaskUpdate(status="In Progress"),
            self.pm,
            self.db,
        )
        self.assertEqual(updated.status, "In Progress")

        with self.assertRaises(HTTPException) as raised:
            tasks.update_task(
                project.id,
                task.id,
                TaskUpdate(status="Done"),
                self.other,
                self.db,
            )
        self.assertEqual(raised.exception.status_code, 404)
        self.db.refresh(task)
        self.assertEqual(task.status, "In Progress")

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
