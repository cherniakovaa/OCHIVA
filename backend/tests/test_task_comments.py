import unittest
from datetime import datetime, timezone

from fastapi import HTTPException
from pydantic import ValidationError
from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from app.api import tasks
from app.db.base import Base
from app.models.project import Project
from app.models.project_member import ProjectMember
from app.models.task import Task, TaskComment
from app.models.user import User
from app.models.workspace import Workspace
from app.models.workspace_member import WorkspaceMember
from app.schemas.task import TaskCommentCreate


class TaskCommentTests(unittest.TestCase):
    def setUp(self):
        engine = create_engine("sqlite+pysqlite://")
        self.addCleanup(engine.dispose)
        Base.metadata.create_all(engine)
        self.db = Session(engine)
        self.addCleanup(self.db.close)
        self.users = {
            role: User(id=index, username=role, email=f"{role}@example.test", password_hash="fixture")
            for index, role in enumerate(("head", "tester", "employee", "workspace_admin", "outside"), 1)
        }
        self.users["tester"].first_name = "Test"
        self.users["tester"].last_name = "Author"
        self.users["tester"].avatar_path = "test-avatar.png"
        self.db.add_all(self.users.values())
        self.db.add_all([
            Workspace(id=1, name="Workspace", created_by=1),
            Workspace(id=2, name="Other workspace", created_by=5),
            WorkspaceMember(id=20, workspace_id=1, user_id=2, role="Tester"),
            WorkspaceMember(workspace_id=1, user_id=4, role="Admin"),
            WorkspaceMember(workspace_id=2, user_id=5, role="Admin"),
            Project(id=1, workspace_id=1, name="Project", created_by=1),
            Project(id=2, workspace_id=1, name="Another project", created_by=1),
            ProjectMember(project_id=1, user_id=1, role="Employee", is_project_head=True),
            ProjectMember(project_id=1, user_id=2, role="Tester"),
            ProjectMember(project_id=1, user_id=3, role="Employee"),
            ProjectMember(project_id=2, user_id=1, role="Employee", is_project_head=True),
            Task(id=1, project_id=1, title="Restricted task", created_by=1, tester_id=2,
                 visibility="restricted", status="In Testing"),
            Task(id=2, project_id=1, title="Project task", created_by=1),
        ])
        self.db.commit()

    def test_tester_posts_without_changing_status_and_author_is_returned(self):
        created = tasks.create_task_comment(
            1, 1, TaskCommentCreate(body="  Can you confirm the build?\nThanks.  "),
            self.users["tester"], self.db,
        )
        self.assertEqual(created.body, "Can you confirm the build?\nThanks.")
        self.assertEqual((created.task_id, created.user_id, created.author), (1, 2, "Test Author"))
        self.assertEqual(created.avatar_url, "/api/workspaces/1/members/20/avatar")
        self.assertEqual((created.kind, created.status_history_id), ("comment", None))
        self.assertEqual(created.created_at.tzinfo, timezone.utc)
        self.assertEqual(self.db.get(Task, 1).status, "In Testing")
        self.assertEqual(tasks.list_task_comments(1, 1, self.users["head"], self.db), [created])

    def test_read_and_write_require_access_to_the_specific_task(self):
        payload = TaskCommentCreate(body="Test comment")
        cases = (
            (1, 1, "employee"),
            (1, 2, "workspace_admin"),
            (1, 2, "outside"),
            (2, 1, "head"),
        )
        for project_id, task_id, role in cases:
            with self.subTest(role=role, project_id=project_id):
                with self.assertRaises(HTTPException) as read_error:
                    tasks.list_task_comments(project_id, task_id, self.users[role], self.db)
                self.assertEqual(read_error.exception.status_code, 404)
                with self.assertRaises(HTTPException) as write_error:
                    tasks.create_task_comment(project_id, task_id, payload, self.users[role], self.db)
                self.assertEqual(write_error.exception.status_code, 404)

        created = tasks.create_task_comment(1, 2, payload, self.users["employee"], self.db)
        self.assertEqual(tasks.list_task_comments(1, 2, self.users["tester"], self.db), [created])

    def test_pagination_is_stable_and_only_returns_comments_for_the_requested_task(self):
        timestamp = datetime(2026, 12, 20, 12)
        self.db.add_all([
            TaskComment(id=3, task_id=1, user_id=1, body="Second", created_at=timestamp),
            TaskComment(id=2, task_id=1, user_id=2, body="First", created_at=timestamp),
            TaskComment(id=1, task_id=2, user_id=1, body="Different task", created_at=timestamp),
        ])
        self.db.commit()
        first_page = tasks.list_task_comments(1, 1, self.users["head"], self.db, limit=1)
        second_page = tasks.list_task_comments(1, 1, self.users["head"], self.db, limit=1, offset=1)
        self.assertEqual([comment.id for comment in first_page + second_page], [2, 3])
        self.assertIsNone(second_page[0].avatar_url)
        latest = tasks.list_task_comments(1, 1, self.users["head"], self.db, limit=1, newest_first=True)
        self.assertEqual([comment.id for comment in latest], [3])

    def test_payload_rejects_empty_text_and_client_supplied_event_fields(self):
        invalid_payloads = [
            {"body": "   "},
            {"body": "x" * 2001},
            {"body": "x\x00y"},
            {"body": "Comment", "author_id": 1},
            {"body": "Comment", "user_id": 1},
            {"body": "Comment", "status_history_id": 1},
            {"body": "Comment", "kind": "testing_return"},
        ]
        for payload in invalid_payloads:
            with self.subTest(fields=list(payload)), self.assertRaises(ValidationError):
                TaskCommentCreate.model_validate(payload)
