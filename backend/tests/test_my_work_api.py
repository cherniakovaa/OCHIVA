import unittest
from datetime import date, datetime, timezone
from uuid import uuid4

from fastapi import HTTPException
from sqlalchemy import create_engine, event, select
from sqlalchemy.orm import Session

from app.api import personal_tasks, pm_work, tasks
from app.core.jwt import create_access_token
from app.db.base import Base
from app.models.personal_task import PersonalTask
from app.models.project import Project
from app.models.project_member import ProjectMember
from app.models.task import Task, TaskComment
from app.models.time_tracking import TimeEntry, WorkSession
from app.models.user import User
from app.models.workspace import Workspace
from app.models.workspace_member import WorkspaceMember
from app.schemas.personal_task import PersonalTaskStatusUpdate, PersonalTaskUpdate
from app.schemas.task import TaskUpdate


def test_admin_pm_work_lists_each_project_manager_once(client, registered_user, db_session):
    admin = registered_user["user"]
    workspace_id = db_session.scalar(select(Workspace.id).where(Workspace.created_by == admin.id))
    manager = User(
        username="multi_project_manager",
        email="multi-project-manager@example.test",
        password_hash="fixture",
        onboarding_purposes=["Manage projects"],
    )
    projects = [Project(name=name, workspace_id=workspace_id, created_by=admin.id) for name in ("First", "Second")]
    db_session.add_all([manager, *projects])
    db_session.flush()
    db_session.add(WorkspaceMember(workspace_id=workspace_id, user_id=manager.id, role="PM"))
    db_session.add_all(ProjectMember(project_id=project.id, user_id=manager.id, role="PM") for project in projects)
    db_session.commit()

    response = client.get(
        f"/api/workspaces/{workspace_id}/pm-work",
        headers={"Authorization": f"Bearer {create_access_token(admin.id)}"},
    )

    assert response.status_code == 200
    managers = response.json()["project_managers"]
    assert [entry["user_id"] for entry in managers] == [manager.id]
    assert [project["name"] for project in managers[0]["projects"]] == ["First", "Second"]


def test_pm_work_time_summary_route_returns_admin_scoped_totals(client, registered_user, db_session):
    admin = registered_user["user"]
    workspace_id = db_session.scalar(select(Workspace.id).where(Workspace.created_by == admin.id))
    manager = User(
        username="time_summary_pm",
        email="time-summary-pm@example.test",
        password_hash="fixture",
    )
    project = Project(name="Tracked work", workspace_id=workspace_id, created_by=admin.id)
    db_session.add_all([manager, project])
    db_session.flush()
    task = PersonalTask(workspace_id=workspace_id, owner_id=manager.id, title="Visible", visibility="work")
    db_session.add_all([
        WorkspaceMember(workspace_id=workspace_id, user_id=manager.id, role="PM"),
        ProjectMember(project_id=project.id, user_id=manager.id, role="PM"),
        task,
    ])
    db_session.flush()
    db_session.add(TimeEntry(
        user_id=manager.id,
        workspace_id=workspace_id,
        personal_task_id=task.id,
        context_kind="personal_task",
        request_key=str(uuid4()),
        started_at=datetime(2026, 10, 25, 8, tzinfo=timezone.utc),
        ended_at=datetime(2026, 10, 25, 8, 30, tzinfo=timezone.utc),
        entry_type="work",
        source="manual",
    ))
    db_session.commit()

    params = {
        "start": "2026-10-25T00:00:00Z",
        "end": "2026-10-26T00:00:00Z",
    }
    path = f"/api/workspaces/{workspace_id}/pm-work/time-summary"
    response = client.get(path, headers={"Authorization": f"Bearer {create_access_token(admin.id)}"}, params=params)
    assert response.status_code == 200
    assert response.json()["tasks"] == [{
        "project_manager_id": manager.id,
        "personal_task_id": task.id,
        "tracked_seconds": 1800.0,
    }]

    forbidden = client.get(
        path,
        headers={"Authorization": f"Bearer {create_access_token(manager.id)}"},
        params=params,
    )
    assert forbidden.status_code == 403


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

    def test_pm_work_contains_only_personal_work_tasks(self):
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
        self.assertEqual(manager.managed_project_tasks, [])
        self.assertEqual(manager.assigned_to_pm, [])
        self.assertEqual(manager.active_task_count, 1)
        self.assertEqual(manager.completed_task_count, 0)
        self.assertEqual(manager.overdue_task_count, 0)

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

        self.assertEqual(result.project_tasks, [])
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
        task.set_assignees([self.pm.id])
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

    def test_pm_private_personal_tasks_are_not_exposed_in_admin_pm_work(self):
        project = Project(id=1, workspace_id=1, name="Project", created_by=self.admin.id)
        self.db.add_all([
            project,
            ProjectMember(project_id=project.id, user_id=self.pm.id, role="PM"),
            PersonalTask(workspace_id=1, owner_id=self.pm.id, title="Private", visibility="private"),
            PersonalTask(workspace_id=1, owner_id=self.pm.id, title="Work", visibility="work"),
        ])
        self.db.commit()

        response = pm_work.read_pm_work(1, current_user=self.admin, db=self.db)
        self.assertEqual([task.title for task in response.project_managers[0].personal_tasks], ["Work"])

    def test_restricted_task_requires_assignment_or_explicit_access(self):
        project = Project(id=1, workspace_id=1, name="Project", created_by=self.admin.id)
        task = Task(project_id=1, title="Restricted", created_by=self.admin.id, visibility="restricted")
        self.db.add_all([
            project,
            ProjectMember(project_id=1, user_id=self.admin.id, role="Employee", is_project_head=True),
            ProjectMember(project_id=1, user_id=self.pm.id, role="PM"),
            ProjectMember(project_id=1, user_id=self.other.id, role="Employee"),
            task,
        ])
        self.db.commit()
        self.assertEqual(tasks.list_tasks(1, self.admin, self.db), [task])
        with self.assertRaises(HTTPException) as denied:
            tasks.get_authorized_task(1, task.id, self.other, self.db)
        self.assertEqual(denied.exception.status_code, 404)

        task.set_assignees([self.other.id])
        self.db.commit()
        self.assertEqual(tasks.get_authorized_task(1, task.id, self.other, self.db).id, task.id)

    def test_tester_returning_task_requires_and_persists_reason(self):
        tester = User(id=4, username="tester", email="tester@example.test", password_hash="fixture")
        self.db.add(tester)
        project = Project(id=1, workspace_id=1, name="Project", created_by=self.admin.id)
        task = Task(project_id=1, title="Test me", created_by=self.admin.id, status="In Testing", tester_id=tester.id)
        task.set_assignees([self.pm.id])
        self.db.add_all([
            project,
            ProjectMember(project_id=1, user_id=self.admin.id, role="Employee", is_project_head=True),
            ProjectMember(project_id=1, user_id=self.pm.id, role="Employee"),
            ProjectMember(project_id=1, user_id=tester.id, role="Tester"),
            WorkspaceMember(workspace_id=1, user_id=tester.id, role="Tester"),
            task,
        ])
        self.db.commit()
        with self.assertRaises(HTTPException) as missing:
            tasks.update_task(1, task.id, TaskUpdate(status="Needs Fixes"), tester, self.db)
        self.assertEqual(missing.exception.status_code, 422)
        tasks.update_task(1, task.id, TaskUpdate(status="Needs Fixes", reason="Fix the failing case"), tester, self.db)
        comment = self.db.query(TaskComment).one()
        self.assertEqual(comment.body, "Fix the failing case")

    def test_pm_work_is_admin_only_and_workspace_scoped(self):
        start = datetime(2026, 10, 25, 9, tzinfo=timezone.utc)
        end = datetime(2026, 10, 25, 10, tzinfo=timezone.utc)
        with self.assertRaises(HTTPException) as non_admin:
            pm_work.read_pm_work(1, current_user=self.pm, db=self.db)
        self.assertEqual(non_admin.exception.status_code, 403)
        with self.assertRaises(HTTPException) as time_non_admin:
            pm_work.read_pm_work_time_summary(1, start, end, current_user=self.pm, db=self.db)
        self.assertEqual(time_non_admin.exception.status_code, 403)

        with self.assertRaises(HTTPException) as unknown_workspace:
            pm_work.read_pm_work(2, current_user=self.admin, db=self.db)
        self.assertEqual(unknown_workspace.exception.status_code, 404)
        with self.assertRaises(HTTPException) as time_unknown_workspace:
            pm_work.read_pm_work_time_summary(2, start, end, current_user=self.admin, db=self.db)
        self.assertEqual(time_unknown_workspace.exception.status_code, 404)

    def test_pm_work_time_summary_is_batched_private_safe_and_workspace_scoped(self):
        start = datetime(2026, 10, 25, 9, tzinfo=timezone.utc)
        end = datetime(2026, 10, 25, 10, tzinfo=timezone.utc)
        first_project = Project(id=1, workspace_id=1, name="First", created_by=self.admin.id)
        second_project = Project(id=2, workspace_id=2, name="Second", created_by=self.other.id)
        first_manager_task = PersonalTask(
            workspace_id=1, owner_id=self.pm.id, title="Work task", visibility="work",
        )
        private_task = PersonalTask(
            workspace_id=1, owner_id=self.pm.id, title="Private task", visibility="private",
        )
        second_manager_task = PersonalTask(
            workspace_id=2, owner_id=self.other.id, title="Other workspace task", visibility="work",
        )
        self.db.add_all([
            first_project,
            second_project,
            ProjectMember(project_id=1, user_id=self.pm.id, role="PM"),
            ProjectMember(project_id=2, user_id=self.other.id, role="PM"),
            first_manager_task,
            private_task,
            second_manager_task,
        ])
        self.db.flush()

        def entry(
            task,
            owner,
            workspace_id,
            began,
            finished,
            *,
            entry_type="work",
            voided_at=None,
            work_session_id=None,
            source="manual",
        ):
            return TimeEntry(
                work_session_id=work_session_id,
                user_id=owner.id,
                workspace_id=workspace_id,
                personal_task_id=task.id,
                context_kind="personal_task",
                request_key=None if source == "timer" else str(uuid4()),
                started_at=began,
                ended_at=finished,
                entry_type=entry_type,
                source=source,
                voided_at=voided_at,
            )

        break_start = datetime(2026, 10, 25, 9, tzinfo=timezone.utc)
        break_end = datetime(2026, 10, 25, 10, tzinfo=timezone.utc)
        break_session = WorkSession(
            user_id=self.pm.id,
            start_key=str(uuid4()),
            started_at=break_start,
            ended_at=break_end,
            status="completed",
        )
        self.db.add(break_session)
        self.db.flush()

        self.db.add_all([
            # The first interval is clipped to the requested hour (3600 seconds).
            entry(first_manager_task, self.pm, 1,
                  datetime(2026, 10, 25, 8, 30, tzinfo=timezone.utc),
                  datetime(2026, 10, 25, 10, 30, tzinfo=timezone.utc)),
            # This represents the current corrected interval (1800 seconds).
            entry(first_manager_task, self.pm, 1,
                  datetime(2026, 10, 25, 9, 15, tzinfo=timezone.utc),
                  datetime(2026, 10, 25, 9, 45, tzinfo=timezone.utc)),
            entry(first_manager_task, self.pm, 1,
                  datetime(2026, 10, 25, 9, tzinfo=timezone.utc),
                  datetime(2026, 10, 25, 10, tzinfo=timezone.utc),
                  voided_at=datetime(2026, 10, 25, 10, 1, tzinfo=timezone.utc)),
            entry(first_manager_task, self.pm, 1,
                  break_start, break_end, entry_type="break",
                  work_session_id=break_session.id, source="timer"),
            entry(private_task, self.pm, 1,
                  datetime(2026, 10, 25, 9, tzinfo=timezone.utc),
                  datetime(2026, 10, 25, 10, tzinfo=timezone.utc)),
            # A mismatched historical workspace id must not cross the workspace boundary.
            entry(second_manager_task, self.other, 1,
                  datetime(2026, 10, 25, 9, tzinfo=timezone.utc),
                  datetime(2026, 10, 25, 10, tzinfo=timezone.utc)),
            entry(second_manager_task, self.other, 2,
                  datetime(2026, 10, 25, 9, 30, tzinfo=timezone.utc),
                  datetime(2026, 10, 25, 9, 45, tzinfo=timezone.utc)),
        ])
        self.db.commit()

        time_entry_queries = []

        def capture_time_entry_query(_connection, _cursor, statement, _parameters, _context, _executemany):
            if "time_entries" in statement.lower():
                time_entry_queries.append(statement)

        event.listen(self.engine, "before_cursor_execute", capture_time_entry_query)
        try:
            first_result = pm_work.read_pm_work_time_summary(
                1, start, end, current_user=self.admin, db=self.db,
            )
        finally:
            event.remove(self.engine, "before_cursor_execute", capture_time_entry_query)

        self.assertEqual(len(time_entry_queries), 1)
        self.assertEqual(len(first_result.tasks), 1)
        self.assertEqual(first_result.tasks[0].personal_task_id, first_manager_task.id)
        self.assertEqual(first_result.tasks[0].project_manager_id, self.pm.id)
        self.assertEqual(first_result.tasks[0].tracked_seconds, 5400)

        second_result = pm_work.read_pm_work_time_summary(
            2, start, end, current_user=self.other, db=self.db,
        )
        self.assertEqual(len(second_result.tasks), 1)
        self.assertEqual(second_result.tasks[0].personal_task_id, second_manager_task.id)
        self.assertEqual(second_result.tasks[0].tracked_seconds, 900)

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
