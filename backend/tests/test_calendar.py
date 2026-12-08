import unittest
from datetime import date

from fastapi import HTTPException
from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from app.api.calendar import list_calendar_events
from app.db.base import Base
from app.models.project import Project
from app.models.project_member import ProjectMember
from app.models.task import Task
from app.models.user import User
from app.models.workspace import Workspace
from app.models.workspace_member import WorkspaceMember


class CalendarTests(unittest.TestCase):
    def setUp(self):
        engine = create_engine("sqlite+pysqlite://")
        self.addCleanup(engine.dispose)
        Base.metadata.create_all(engine)
        self.db = Session(engine)
        self.addCleanup(self.db.close)
        self.deadline = date(2026, 11, 20)
        self.admin, self.pm, self.employee, self.outsider = [
            User(id=user_id, username=name, email=f"{name}@example.test", password_hash="fixture")
            for user_id, name in enumerate(("admin", "pm", "employee", "outsider"), start=1)
        ]
        self.db.add_all([self.admin, self.pm, self.employee, self.outsider])
        self.db.add_all([
            Workspace(id=1, name="Workspace", created_by=1),
            Workspace(id=2, name="Other workspace", created_by=4),
            WorkspaceMember(workspace_id=1, user_id=1, role="Admin"),
            WorkspaceMember(workspace_id=1, user_id=2, role="Member"),
            WorkspaceMember(workspace_id=1, user_id=3, role="Member"),
        ])
        self.db.add_all([
            Project(id=1, workspace_id=1, name="Shared", created_by=1, deadline=self.deadline),
            Project(id=2, workspace_id=1, name="Owner project", created_by=2, deadline=self.deadline),
            Project(id=3, workspace_id=2, name="Other workspace project", created_by=4, deadline=self.deadline),
            Project(id=4, workspace_id=1, name="No deadline", created_by=1),
            ProjectMember(project_id=1, user_id=1, role="Employee"),
            ProjectMember(project_id=1, user_id=2, role="PM"),
            ProjectMember(project_id=1, user_id=3, role="Employee"),
            ProjectMember(project_id=2, user_id=2, role="Owner", is_project_head=True),
            ProjectMember(project_id=2, user_id=3, role="Tester"),
        ])
        shared = Task(id=1, project_id=1, title="Shared task", due_date=self.deadline, created_by=1)
        shared.set_assignees([1, 2, 3])
        testing = Task(id=2, project_id=2, title="Test release", due_date=self.deadline, created_by=2, status="Done")
        testing.set_assignees([3])
        no_deadline = Task(id=3, project_id=1, title="No deadline", created_by=1)
        no_deadline.set_assignees([1])
        self.db.add_all([shared, testing, no_deadline])
        self.db.commit()

    def events_for(self, user):
        return {event.id: event for event in list_calendar_events(1, self.deadline, self.deadline, user, self.db)}

    def test_admin_sees_all_workspace_project_deadlines_and_own_tasks(self):
        events = self.events_for(self.admin)
        self.assertEqual(set(events), {"project-1", "project-2", "task-1"})
        self.assertTrue(events["project-1"].can_open_project)
        self.assertFalse(events["project-2"].can_open_project)
        self.assertIsNone(events["project-2"].status)

    def test_pm_and_project_head_get_project_deadlines_and_assigned_tasks(self):
        events = self.events_for(self.pm)
        self.assertEqual(set(events), {"project-1", "project-2", "task-1", "task-2"})
        self.assertTrue(events["project-2"].can_open_project)

    def test_employee_and_tester_only_get_their_assigned_tasks(self):
        events = self.events_for(self.employee)
        self.assertEqual(set(events), {"task-1", "task-2"})
        self.assertTrue(events["task-2"].completed)

    def test_range_and_workspace_access_are_enforced(self):
        start = date(2026, 11, 1)
        end = date(2026, 11, 19)
        self.assertEqual(list_calendar_events(1, start, end, self.admin, self.db), [])
        with self.assertRaises(HTTPException) as denied:
            self.events_for(self.outsider)
        self.assertEqual(denied.exception.status_code, 404)
        with self.assertRaises(HTTPException) as invalid:
            list_calendar_events(1, end, start, self.admin, self.db)
        self.assertEqual(invalid.exception.status_code, 422)
