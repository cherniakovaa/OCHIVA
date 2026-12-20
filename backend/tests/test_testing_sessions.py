import os
import re
import unittest
from datetime import timedelta
from unittest.mock import patch

from fastapi import HTTPException
from pydantic import ValidationError
from sqlalchemy import create_engine, func, select
from sqlalchemy.engine import make_url
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api import projects, task_attachments, tasks, testing_sessions as workflow
from app.db.base import Base
from app.models.project import Project
from app.models.project_member import ProjectMember
from app.models.task import Task, TaskComment
from app.models.task_attachment import TaskAttachment
from app.models.tester_checklist import TesterChecklist
from app.models.testing_session import TaskStatusHistory, TestingResult, TestingSession
from app.models.user import User
from app.models.workspace import Workspace
from app.models.workspace_member import WorkspaceMember
from app.schemas.task import TaskCreate, TaskUpdate


class TestingWorkflowTests(unittest.TestCase):
    def setUp(self):
        test_database = os.getenv("TESTING_WORKFLOW_TEST_DATABASE")
        if test_database:
            target = make_url(test_database)
            if target.database != "ochiva_stage4_test" or not re.fullmatch(r"ochiva-stage4-[a-f0-9]{8}-pg", target.host or ""):
                self.fail("Use a disposable local ochiva-stage4 PostgreSQL container for workflow tests")
        engine = create_engine(test_database or "sqlite+pysqlite://")
        self.addCleanup(engine.dispose)
        if not test_database:
            Base.metadata.create_all(engine)
        connection = engine.connect()
        self.addCleanup(connection.close)
        transaction = connection.begin()
        self.addCleanup(transaction.rollback)
        self.db = Session(bind=connection, join_transaction_mode="create_savepoint")
        self.addCleanup(self.db.close)
        self.tester = User(id=1, username="tester", email="tester@example.test", password_hash="fixture")
        self.head = User(id=2, username="head", email="head@example.test", password_hash="fixture")
        self.outside = User(id=3, username="outside", email="outside@example.test", password_hash="fixture")
        self.db.add_all([self.tester, self.head, self.outside])
        self.db.flush()
        self.db.add(Workspace(id=1, name="Workspace", created_by=2))
        self.db.flush()
        self.db.add_all([
            WorkspaceMember(workspace_id=1, user_id=1, role="Member"),
            WorkspaceMember(workspace_id=1, user_id=2, role="Admin"),
            Project(id=1, workspace_id=1, name="Project", created_by=2),
        ])
        self.db.flush()
        self.db.add_all([
            ProjectMember(project_id=1, user_id=1, role="Tester"),
            ProjectMember(project_id=1, user_id=2, role="Tester", is_project_head=True),
            Task(id=1, project_id=1, title="Login", status="In Testing", created_by=2, tester_id=1),
            Task(id=2, project_id=1, title="Signup", status="New", created_by=2),
            TesterChecklist(id=1, owner_id=1, workspace_id=1, name="Login test", checklist_type="Functional",
                            content_markdown="- [ ] Sign in\n- [ ] Sign out"),
        ])
        self.db.flush()
        self.db.add_all([
            TaskAttachment(id=1, task_id=1, uploaded_by=1, original_filename="login.png",
                           storage_key="login.png", mime_type="image/png", size_bytes=1),
            TaskAttachment(id=2, task_id=2, uploaded_by=1, original_filename="other.png",
                           storage_key="other.png", mime_type="image/png", size_bytes=1),
        ])
        self.db.commit()

    def test_manual_return_and_history_permissions(self):
        payload = workflow.ReturnToFixes(reason="  Error message is missing.  ", attachment_id=1)
        response = workflow.return_from_task(1, payload, self.tester, self.db)
        self.assertEqual(self.db.get(Task, 1).status, "Needs Fixes")
        event, = workflow.list_status_history(1, 1, self.head, self.db)
        self.assertEqual((event.id, event.reason, event.attachment_name), (response.history_id, "Error message is missing.", "login.png"))
        self.assertIsNone(event.testing_session_id)
        with self.assertRaises(HTTPException) as retry:
            workflow.return_from_task(1, payload, self.tester, self.db)
        self.assertEqual(retry.exception.status_code, 409)
        self.assertEqual(self.db.scalar(select(func.count()).select_from(TaskStatusHistory)), 1)
        self.assertEqual(self.db.scalar(select(TaskComment.body).where(TaskComment.task_id == 1)), event.reason)
        comment, = tasks.list_task_comments(1, 1, self.head, self.db)
        self.assertEqual((comment.kind, comment.status_history_id), ("testing_return", event.id))
        self.assertEqual(self.db.scalar(select(func.count()).select_from(TestingSession)), 0)
        with self.assertRaises(HTTPException) as denied:
            workflow.list_status_history(1, 1, self.outside, self.db)
        self.assertEqual(denied.exception.status_code, 404)

    def test_rejects_bad_reason_attachment_assignment_and_status(self):
        empty_template = "Title:\n[Short description of the issue]\nSteps to reproduce:\n1.\n2.\n3.\n- OS version:\nAdditional information:\n[Optional]"
        for reason in ("  ", empty_template, "**Title:**\n[Short description of the issue]\n**Steps to reproduce:**\n1."):
            with self.assertRaises(ValidationError):
                workflow.ReturnToFixes(reason=reason)
        payload = workflow.ReturnToFixes(reason="**Title:**\nLogin does not work")
        for task_id, user, request, status in (
            (1, self.head, payload, 403), (1, self.outside, payload, 404),
            (1, self.tester, workflow.ReturnToFixes(reason="Missing", attachment_id=999), 404),
            (1, self.tester, workflow.ReturnToFixes(reason="Wrong task", attachment_id=2), 404),
        ):
            with self.subTest(status=status), self.assertRaises(HTTPException) as error:
                workflow.return_from_task(task_id, request, user, self.db)
            self.assertEqual(error.exception.status_code, status)
        self.db.get(Task, 1).status = "New"
        self.db.commit()
        with self.assertRaises(HTTPException) as error:
            workflow.return_from_task(1, payload, self.tester, self.db)
        self.assertEqual(error.exception.status_code, 409)

    def test_session_snapshot_and_return_preserve_item_results(self):
        session = workflow.start_session(1, workflow.SessionStart(checklist_id=1), self.tester, self.db)
        first, second = session.results
        self.assertNotEqual(first.item_key, second.item_key)
        self.db.get(TesterChecklist, 1).content_markdown = "- [ ] Changed"
        self.db.commit()
        workflow.update_result(session.id, first.id, workflow.ResultUpdate(result="Passed"), self.tester, self.db)
        response = workflow.return_from_session(session.id, workflow.ReturnToFixes(reason="Sign out is broken."), self.tester, self.db)
        saved = workflow.read_session(session.id, self.tester, self.db)
        self.assertEqual(saved.status, "Failed")
        self.assertEqual([(result.item_text, result.result) for result in saved.results], [("Sign in", "Passed"), ("Sign out", "Not tested")])
        self.assertEqual(self.db.get(TaskStatusHistory, response.history_id).testing_session_id, session.id)
        with self.assertRaises(HTTPException) as error:
            workflow.update_result(session.id, second.id, workflow.ResultUpdate(result="Passed"), self.tester, self.db)
        self.assertEqual(error.exception.status_code, 409)

    def test_completion_and_patch_protection(self):
        session = workflow.start_session(1, workflow.SessionStart(checklist_id=1), self.tester, self.db)
        with self.assertRaises(HTTPException) as incomplete:
            workflow.complete_session(session.id, self.tester, self.db)
        self.assertEqual(incomplete.exception.status_code, 409)
        with self.assertRaises(HTTPException) as retry:
            workflow.start_session(1, workflow.SessionStart(checklist_id=1), self.tester, self.db)
        self.assertEqual(retry.exception.status_code, 409)
        for result in session.results:
            workflow.update_result(session.id, result.id, workflow.ResultUpdate(result="Passed"), self.tester, self.db)
        self.assertEqual(workflow.complete_session(session.id, self.tester, self.db).status, "Passed")
        with self.assertRaises(HTTPException) as bypass:
            tasks.update_task(1, 1, TaskUpdate(status="Needs Fixes"), self.head, self.db)
        self.assertEqual(bypass.exception.status_code, 409)
        self.assertEqual(workflow.read_session(session.id, self.tester, self.db).status, "Passed")
        self.assertEqual(self.db.get(Task, 1).status, "In Testing")

    def test_restricted_task_history_follows_current_task_access(self):
        task = self.db.get(Task, 1)
        task.visibility = "restricted"
        self.db.commit()
        session = workflow.start_session(1, workflow.SessionStart(checklist_id=1), self.tester, self.db)
        self.assertEqual(workflow.list_sessions(1, active=True, user=self.tester, db=self.db).total, 1)

        task.tester_id = self.head.id
        self.db.commit()
        self.assertEqual(workflow.list_sessions(1, active=True, user=self.tester, db=self.db).total, 0)
        with self.assertRaises(HTTPException) as denied:
            workflow.read_session(session.id, self.tester, self.db)
        self.assertEqual(denied.exception.status_code, 404)

        task.set_access_user_ids([self.tester.id])
        self.db.commit()
        self.assertEqual(workflow.read_session(session.id, self.tester, self.db).id, session.id)

    def test_completed_history_filters_and_counts(self):
        session = workflow.start_session(1, workflow.SessionStart(checklist_id=1), self.tester, self.db)
        workflow.update_result(session.id, session.results[0].id, workflow.ResultUpdate(result="Passed"), self.tester, self.db)
        workflow.return_from_session(session.id, workflow.ReturnToFixes(reason="Sign out is broken."), self.tester, self.db)
        completed = self.db.get(TestingSession, session.id).completed_at.date()
        history = workflow.list_sessions(
            1, project_id=1, search="login test", result="Failed", completed_from=completed,
            completed_to=completed, user=self.tester, db=self.db,
        )
        self.assertEqual(history.outcomes, {"Failed": 1})
        self.assertEqual(history.total, 1)
        row, = history.sessions
        self.assertEqual((row.id, row.checklist_name, row.checks_passed, row.checks_total), (session.id, "Login test", 1, 2))
        self.assertEqual(workflow.list_sessions(1, result="Passed", user=self.tester, db=self.db).total, 0)
        self.assertEqual(workflow.list_sessions(
            1, completed_from=completed + timedelta(days=1), user=self.tester, db=self.db,
        ).total, 0)
        self.assertEqual(workflow.list_sessions(1, user=self.head, db=self.db).total, 0)

    def test_return_from_completed_failed_session_uses_saved_checks(self):
        session = workflow.start_session(1, workflow.SessionStart(checklist_id=1), self.tester, self.db)
        failed, passed = session.results
        self.db.get(TestingResult, failed.id).actual_result = "Legacy note"
        self.db.flush()
        with self.assertRaises(ValidationError):
            workflow.ResultUpdate.model_validate({"result": "Failed", "comment": "No longer editable"})
        updated = workflow.update_result(session.id, failed.id, workflow.ResultUpdate(result="Failed"), self.tester, self.db)
        self.assertEqual(updated.actual_result, "Legacy note")
        with self.assertRaises(ValidationError):
            workflow.ReturnToFixes.model_validate({"failed_result_ids": [failed.id]})
        workflow.update_result(session.id, passed.id, workflow.ResultUpdate(result="Passed"), self.tester, self.db)
        completed = workflow.complete_session(session.id, self.tester, self.db)
        self.assertTrue(completed.can_return_for_fixes)
        with self.assertRaises(HTTPException) as not_failed:
            workflow.return_from_session(
                session.id, workflow.ReturnToFixes(failed_result_ids=[passed.id], reason="Reproduced twice."),
                self.tester, self.db,
            )
        self.assertEqual(not_failed.exception.status_code, 422)
        payload = workflow.ReturnToFixes(failed_result_ids=[failed.id], reason="Reproduced twice.")
        response = workflow.return_from_session(session.id, payload, self.tester, self.db)
        event = self.db.get(TaskStatusHistory, response.history_id)
        self.assertEqual(event.testing_session_id, session.id)
        self.assertEqual(event.reason, "Failed check: Sign in\n\nReproduced twice.")
        saved = workflow.read_session(session.id, self.tester, self.db)
        self.assertEqual(saved.results[0].actual_result, "Legacy note")
        self.assertEqual(saved.completed_at, completed.completed_at)
        self.assertFalse(saved.can_return_for_fixes)

    def test_only_assigned_tester_can_use_existing_mark_as_done_action(self):
        with self.assertRaises(HTTPException) as error:
            tasks.update_task(1, 2, TaskUpdate(status="Done"), self.tester, self.db)
        self.assertEqual(error.exception.status_code, 403)
        task = tasks.update_task(1, 1, TaskUpdate(status="Done"), self.tester, self.db)
        self.assertEqual(task.status, "Done")
        event, = workflow.list_status_history(1, 1, self.head, self.db)
        self.assertEqual((event.old_status, event.new_status, event.reason), ("In Testing", "Done", None))

    def test_return_rolls_back_both_statuses_when_commit_fails(self):
        session = workflow.start_session(1, workflow.SessionStart(checklist_id=1), self.tester, self.db)

        def fail_commit():
            self.db.flush()
            raise RuntimeError("test transaction failure")

        with patch.object(self.db, "commit", side_effect=fail_commit), self.assertRaises(RuntimeError):
            workflow.return_from_task(1, workflow.ReturnToFixes(reason="Failed to sign in"), self.tester, self.db)
        self.assertEqual(self.db.get(Task, 1).status, "In Testing")
        self.assertEqual(self.db.get(TestingSession, session.id).status, "In Progress")
        self.assertEqual(self.db.scalar(select(func.count()).select_from(TaskStatusHistory)), 0)
        self.assertEqual(self.db.scalar(select(func.count()).select_from(TaskComment)), 0)

    def test_return_from_card_closes_only_the_active_session(self):
        first = workflow.start_session(1, workflow.SessionStart(checklist_id=1), self.tester, self.db)
        for result in first.results:
            workflow.update_result(first.id, result.id, workflow.ResultUpdate(result="Passed"), self.tester, self.db)
        workflow.complete_session(first.id, self.tester, self.db)
        second = workflow.start_session(1, workflow.SessionStart(checklist_id=1), self.tester, self.db)
        returned = workflow.return_from_task(1, workflow.ReturnToFixes(reason="Intermittent failure"), self.tester, self.db)
        self.assertEqual(self.db.get(TaskStatusHistory, returned.history_id).testing_session_id, second.id)
        self.assertEqual(self.db.get(TestingSession, first.id).status, "Passed")
        self.assertEqual(self.db.get(TestingSession, second.id).status, "Failed")

    def test_repeated_returns_link_to_their_own_reports(self):
        first = workflow.start_session(1, workflow.SessionStart(checklist_id=1), self.tester, self.db)
        first_return = workflow.return_from_session(
            first.id, workflow.ReturnToFixes(reason="First report"), self.tester, self.db,
        )
        tasks.update_task(1, 1, TaskUpdate(status="In Progress"), self.head, self.db)
        tasks.update_task(1, 1, TaskUpdate(status="In Testing"), self.head, self.db)
        second = workflow.start_session(1, workflow.SessionStart(checklist_id=1), self.tester, self.db)
        second_return = workflow.return_from_session(
            second.id, workflow.ReturnToFixes(reason="Second report", attachment_id=1), self.tester, self.db,
        )
        feed = tasks.list_task_comments(1, 1, self.head, self.db)
        self.assertEqual(
            [comment.status_history_id for comment in feed], [first_return.history_id, second_return.history_id],
        )
        history = {event.id: event for event in workflow.list_status_history(1, 1, self.head, self.db)}
        self.assertEqual(history[feed[0].status_history_id].testing_session_id, first.id)
        self.assertEqual(history[feed[1].status_history_id].testing_session_id, second.id)
        self.assertEqual(history[feed[1].status_history_id].attachment_name, "login.png")

    def test_postgresql_comment_link_is_unique_and_belongs_to_the_same_task(self):
        if self.db.bind.dialect.name != "postgresql":
            self.skipTest("Requires an isolated PostgreSQL database with the feature migration applied")
        returned = workflow.return_from_task(1, workflow.ReturnToFixes(reason="Login is broken"), self.tester, self.db)
        for task_id in (2, 1):
            with self.subTest(task_id=task_id), self.assertRaises(IntegrityError), self.db.begin_nested():
                self.db.add(TaskComment(
                    task_id=task_id, user_id=self.tester.id, body="Invalid link", status_history_id=returned.history_id,
                ))
                self.db.flush()

    def test_task_testing_history_shows_successful_retest_to_project_members(self):
        first = workflow.start_session(1, workflow.SessionStart(checklist_id=1), self.tester, self.db)
        workflow.update_result(first.id, first.results[0].id, workflow.ResultUpdate(result="Failed"), self.tester, self.db)
        workflow.return_from_session(first.id, workflow.ReturnToFixes(reason="Login is broken"), self.tester, self.db)
        tasks.update_task(1, 1, TaskUpdate(status="In Progress"), self.head, self.db)
        tasks.update_task(1, 1, TaskUpdate(status="In Testing"), self.head, self.db)
        second = workflow.start_session(1, workflow.SessionStart(checklist_id=1), self.tester, self.db)
        self.assertEqual([review.id for review in workflow.list_task_testing_history(1, 1, self.head, self.db)], [first.id])
        for result in second.results:
            workflow.update_result(second.id, result.id, workflow.ResultUpdate(result="Passed"), self.tester, self.db)
        completed = workflow.complete_session(second.id, self.tester, self.db)
        latest, earlier = workflow.list_task_testing_history(1, 1, self.head, self.db)
        self.assertEqual(
            (latest.id, latest.status, latest.checklist_name, latest.tester_name, latest.checks_passed, latest.checks_total),
            (completed.id, "Passed", "Login test", "tester", 2, 2),
        )
        self.assertEqual((earlier.id, earlier.status), (first.id, "Failed"))
        with self.assertRaises(HTTPException) as denied:
            workflow.list_task_testing_history(1, 1, self.outside, self.db)
        self.assertEqual(denied.exception.status_code, 404)

    def test_task_testing_context_scopes_actions_to_assigned_tester_and_current_round(self):
        def context():
            return workflow.read_task_testing_context(1, 1, self.tester, self.db).session

        self.assertIsNone(context())
        with self.assertRaises(HTTPException) as denied:
            workflow.read_task_testing_context(1, 1, self.head, self.db)
        self.assertEqual(denied.exception.status_code, 403)
        first = workflow.start_session(1, workflow.SessionStart(checklist_id=1), self.tester, self.db)
        self.assertEqual((context().id, context().status), (first.id, "In Progress"))
        for result in first.results:
            outcome = "Failed" if result.item_position == 1 else "Passed"
            workflow.update_result(first.id, result.id, workflow.ResultUpdate(result=outcome), self.tester, self.db)
        workflow.complete_session(first.id, self.tester, self.db)
        self.assertEqual(context().status, "Failed")
        self.assertTrue(context().can_return_for_fixes)
        workflow.return_from_session(first.id, workflow.ReturnToFixes(reason="Login is broken"), self.tester, self.db)
        tasks.update_task(1, 1, TaskUpdate(status="In Progress"), self.head, self.db)
        tasks.update_task(1, 1, TaskUpdate(status="In Testing"), self.head, self.db)
        self.assertIsNone(context())
        second = workflow.start_session(1, workflow.SessionStart(checklist_id=1), self.tester, self.db)
        for result in second.results:
            workflow.update_result(second.id, result.id, workflow.ResultUpdate(result="Passed"), self.tester, self.db)
        workflow.complete_session(second.id, self.tester, self.db)
        self.assertEqual((context().id, context().status), (second.id, "Passed"))

    def test_active_session_list_includes_progress_and_card_metadata(self):
        session = workflow.start_session(1, workflow.SessionStart(checklist_id=1), self.tester, self.db)
        workflow.update_result(session.id, session.results[0].id, workflow.ResultUpdate(result="Failed"), self.tester, self.db)
        page = workflow.list_sessions(1, active=True, project_id=1, search="login test", user=self.tester, db=self.db)
        self.assertEqual(page.total, 1)
        row, = page.sessions
        self.assertEqual((row.id, row.task_priority, row.checklist_name), (session.id, session.task_priority, "Login test"))
        self.assertEqual((row.checks_recorded, row.checks_total, row.checks_passed, row.checks_failed), (1, 2, 0, 1))
        self.assertEqual((row.checks_blocked, row.checks_not_applicable), (0, 0))
        self.assertGreaterEqual(row.updated_at, row.started_at)
        self.assertEqual(workflow.list_sessions(1, active=True, search="unknown", user=self.tester, db=self.db).total, 0)

    def test_postgresql_protects_history_and_evidence_from_deletion(self):
        if self.db.bind.dialect.name != "postgresql":
            self.skipTest("Requires an isolated PostgreSQL database with the feature migration applied")
        workflow.return_from_task(1, workflow.ReturnToFixes(reason="Failed", attachment_id=1), self.tester, self.db)
        for action in (
            lambda: task_attachments.delete_task_attachment(1, 1, 1, self.tester, self.db),
            lambda: tasks.delete_task(1, 1, self.head, self.db),
            lambda: projects.delete_project(1, self.head, self.db),
        ):
            with self.assertRaises(HTTPException) as conflict:
                action()
            self.assertEqual(conflict.exception.status_code, 409)
        self.db.delete(self.db.get(TaskAttachment, 1))
        with self.assertRaises(IntegrityError):
            self.db.commit()
        self.db.rollback()
        self.assertIsNotNone(self.db.get(TaskAttachment, 1))
        self.assertEqual(self.db.scalar(select(func.count()).select_from(TaskStatusHistory)), 1)
