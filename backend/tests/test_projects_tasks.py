import unittest
from datetime import date
from unittest.mock import MagicMock, patch

from fastapi import HTTPException
from pydantic import ValidationError
from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from app.api import projects, tasks, testing_queue, workspace_users
from app.db.base import Base
from app.models.project import Project
from app.models.project_member import ProjectMember
from app.models.task import Task
from app.models.user import User
from app.models.workspace import Workspace
from app.models.workspace_member import WorkspaceMember
from app.schemas.project import ProjectCreate, ProjectHeadsUpdate, ProjectMemberAdd, ProjectMemberRoleUpdate, ProjectUpdate
from app.schemas.task import TaskCreate, TaskUpdate
from app.schemas.workspace_users import RoleUpdate


class ProjectPermissionTests(unittest.TestCase):
    def setUp(self):
        self.project = Project(id=15, workspace_id=3, name="Project", created_by=1)
        self.pm = User(id=2, username="pm", email="pm@example.test")
        self.db = MagicMock()

    def test_pm_can_manage_but_not_delete_project(self):
        self.db.scalar.side_effect = [ProjectMember(role="PM"), ProjectMember(role="PM"), None]
        self.assertTrue(projects.can_manage_project(self.project, self.pm, self.db))
        self.assertFalse(projects.can_delete_project(self.project, self.pm, self.db))

    def test_member_cannot_manage_project_or_members(self):
        self.db.scalar.side_effect = [
            ProjectMember(role="Member"),
            None,
            ProjectMember(role="Member"),
            None,
        ]
        self.assertFalse(projects.can_manage_project(self.project, self.pm, self.db))
        self.assertFalse(projects.can_manage_members(self.project, self.pm, self.db))

    def test_owner_can_delete_project(self):
        owner = User(id=8, username="owner", email="owner@example.test")
        self.db.scalar.return_value = ProjectMember(role="Employee", is_project_head=True)
        self.assertTrue(projects.can_delete_project(self.project, owner, self.db))

    def test_legacy_owner_role_without_head_flag_does_not_grant_head_permissions(self):
        owner = User(id=8, username="owner", email="owner@example.test")
        self.db.scalar.side_effect = [
            ProjectMember(role="Owner", is_project_head=False),
            ProjectMember(role="Owner", is_project_head=False),
            None,
        ]
        self.assertFalse(projects.is_project_head(self.project, owner, self.db))
        self.assertFalse(projects.can_delete_project(self.project, owner, self.db))

    def test_non_admin_creator_does_not_keep_head_permissions_after_assigning_owner(self):
        self.db.scalar.side_effect = [ProjectMember(role="Employee"), None, ProjectMember(role="Employee"), None]
        creator = User(id=self.project.created_by)
        self.assertFalse(projects.can_delete_project(self.project, creator, self.db))
        self.assertFalse(projects.can_manage_members(self.project, creator, self.db))

    def test_assigned_head_must_be_unassigned_before_member_removal(self):
        self.db.scalar.return_value = ProjectMember(user_id=8, role="Employee", is_project_head=True)
        with patch.object(projects, "get_project_or_404", return_value=self.project), patch.object(
            projects, "can_manage_members", return_value=True
        ):
            with self.assertRaises(HTTPException) as raised:
                projects.remove_project_member(15, 8, self.pm, self.db)
        self.assertEqual(raised.exception.status_code, 409)
        self.db.delete.assert_not_called()

    def test_removing_member_assigned_to_task_is_rejected(self):
        self.db.scalar.side_effect = [ProjectMember(user_id=8, role="Employee"), 44]
        with patch.object(projects, "get_project_or_404", return_value=self.project), patch.object(
            projects, "can_manage_members", return_value=True
        ):
            with self.assertRaises(HTTPException) as raised:
                projects.remove_project_member(15, 8, self.pm, self.db)
        self.assertEqual(raised.exception.status_code, 409)
        self.assertIn("Reassign or unassign", raised.exception.detail)
        self.db.delete.assert_not_called()

    def test_member_removal_succeeds_when_no_task_assignment_exists(self):
        member = ProjectMember(user_id=8, role="Employee")
        self.db.scalar.side_effect = [member, None]
        with patch.object(projects, "get_project_or_404", return_value=self.project), patch.object(
            projects, "can_manage_members", return_value=True
        ):
            projects.remove_project_member(15, 8, self.pm, self.db)
        self.db.delete.assert_called_once_with(member)
        self.db.commit.assert_called_once()

    def test_project_creation_requires_workspace_membership_and_designates_head_without_changing_role(self):
        self.db.scalar.side_effect = [MagicMock(role="Admin"), "Admin"]

        def assign_project_id():
            self.db.add.call_args_list[0].args[0].id = 25

        self.db.flush.side_effect = assign_project_id
        creator = User(id=1, username="owner", email="owner@example.test")
        payload = ProjectCreate(workspace_id=3, name="Persisted project")
        created = projects.create_project(payload, creator, self.db)
        self.assertEqual(created.id, 25)
        self.assertEqual(created.created_by, creator.id)
        membership = self.db.add.call_args_list[1].args[0]
        self.assertEqual(membership.project_id, 25)
        self.assertEqual(membership.user_id, creator.id)
        self.assertEqual(membership.role, "Employee")
        self.assertTrue(membership.is_project_head)

    def test_project_creation_can_assign_another_workspace_member_as_owner(self):
        self.db.scalar.side_effect = [MagicMock(role="Admin"), "PM"]
        creator = User(id=1)
        created = projects.create_project(
            ProjectCreate(workspace_id=3, name="Delegated", owner_user_id=8), creator, self.db,
        )
        self.assertEqual(created.created_by, creator.id)
        memberships = [call.args[0] for call in self.db.add.call_args_list[1:]]
        self.assertEqual([(member.user_id, member.role, member.is_project_head) for member in memberships],
                         [(8, "Employee", True), (1, "Employee", False)])

    def test_project_rejects_owner_outside_workspace(self):
        self.db.scalar.side_effect = [MagicMock(role="Admin"), None]
        with self.assertRaises(HTTPException) as raised:
            projects.create_project(ProjectCreate(workspace_id=3, name="Invalid", owner_user_id=8), User(id=1), self.db)
        self.assertEqual(raised.exception.status_code, 400)
        self.db.add.assert_not_called()

    def test_project_rejects_ineligible_workspace_role_as_head(self):
        self.db.scalar.side_effect = [MagicMock(role="Admin"), "Employee"]
        with self.assertRaises(HTTPException) as raised:
            projects.create_project(ProjectCreate(workspace_id=3, name="Invalid", owner_user_id=8), User(id=1), self.db)
        self.assertEqual(raised.exception.status_code, 400)
        self.db.add.assert_not_called()

    def test_non_admin_must_select_owner(self):
        self.db.scalar.return_value = MagicMock(role="Member")
        with self.assertRaises(HTTPException) as raised:
            projects.create_project(ProjectCreate(workspace_id=3, name="Missing owner"), User(id=1), self.db)
        self.assertEqual(raised.exception.status_code, 422)
        self.db.add.assert_not_called()

    def test_project_creation_rejects_user_outside_workspace(self):
        self.db.scalar.return_value = None
        creator = User(id=1, username="owner", email="owner@example.test")
        with self.assertRaises(HTTPException) as raised:
            projects.create_project(ProjectCreate(workspace_id=99, name="Forbidden"), creator, self.db)
        self.assertEqual(raised.exception.status_code, 404)
        self.db.add.assert_not_called()

    def test_project_manager_cannot_assign_pm_role(self):
        target = User(id=8, username="newpm", email="newpm@example.test")
        self.db.get.return_value = target
        self.db.scalar.side_effect = [ProjectMember(role="PM"), None]
        with patch.object(projects, "get_project_or_404", return_value=self.project), patch.object(
            projects, "can_manage_members", return_value=True
        ):
            with self.assertRaises(HTTPException) as raised:
                projects.add_project_member(15, ProjectMemberAdd(user_id=8, role="PM"), self.pm, self.db)
        self.assertEqual(raised.exception.status_code, 403)
        self.db.get.assert_not_called()
        self.db.add.assert_not_called()

    def test_project_owner_can_assign_pm_role(self):
        owner = User(id=1, username="owner", email="owner@example.test")
        target = User(id=8, username="newpm", email="newpm@example.test")
        self.db.get.return_value = target
        self.db.scalar.side_effect = [ProjectMember(role="Employee", is_project_head=True), MagicMock(), None]
        with patch.object(projects, "get_project_or_404", return_value=self.project), patch.object(
            projects, "can_manage_members", return_value=True
        ):
            added = projects.add_project_member(15, ProjectMemberAdd(user_id=8, role="PM"), owner, self.db)
        self.assertEqual(added.role, "PM")
        self.assertEqual(added.user_id, 8)

    def test_non_member_cannot_read_project(self):
        self.db.scalar.return_value = None
        with self.assertRaises(HTTPException) as raised:
            projects.require_project_member(self.project, self.pm, self.db)
        self.assertEqual(raised.exception.status_code, 404)


class ProjectHeadsTests(unittest.TestCase):
    def test_project_requires_at_least_one_head(self):
        with self.assertRaises(ValidationError):
            ProjectHeadsUpdate(user_ids=[])

    def test_heads_can_be_reassigned_without_changing_creator_membership(self):
        engine = create_engine("sqlite+pysqlite://")
        self.addCleanup(engine.dispose)
        Base.metadata.create_all(engine)
        with Session(engine) as db:
            creator, head, candidate, other_admin, outsider, employee, pm_member, tester_member = [
                User(id=user_id, username=name, email=f"{name}@example.test", password_hash="fixture")
                for user_id, name in enumerate(("creator", "head", "candidate", "other_admin", "outsider", "employee", "pm_member", "tester_member"), start=1)
            ]
            head_workspace_membership = WorkspaceMember(workspace_id=1, user_id=head.id, role="PM")
            db.add_all([
                creator, head, candidate, other_admin, outsider, employee, pm_member, tester_member,
                Workspace(id=1, name="Workspace", created_by=creator.id),
                WorkspaceMember(workspace_id=1, user_id=creator.id, role="Admin"),
                head_workspace_membership,
                WorkspaceMember(workspace_id=1, user_id=candidate.id, role="PM"),
                WorkspaceMember(workspace_id=1, user_id=other_admin.id, role="Admin"),
                WorkspaceMember(workspace_id=1, user_id=employee.id, role="Employee"),
                WorkspaceMember(workspace_id=1, user_id=pm_member.id, role="PM"),
                WorkspaceMember(workspace_id=1, user_id=tester_member.id, role="PM"),
            ])
            db.commit()
            project = projects.create_project(ProjectCreate(workspace_id=1, name="Project", owner_user_id=head.id), creator, db)
            with self.assertRaises(HTTPException) as no_access:
                projects.update_project_heads(project.id, ProjectHeadsUpdate(user_ids=[other_admin.id]), other_admin, db)
            self.assertEqual(no_access.exception.status_code, 404)
            self.assertFalse(projects.can_manage_project(project, other_admin, db))
            self.assertFalse(projects.can_delete_project(project, other_admin, db))
            with self.assertRaises(HTTPException) as wrong_workspace:
                projects.update_project_heads(project.id, ProjectHeadsUpdate(user_ids=[outsider.id]), head, db)
            self.assertEqual(wrong_workspace.exception.status_code, 400)
            with self.assertRaises(HTTPException) as ineligible:
                projects.update_project_heads(project.id, ProjectHeadsUpdate(user_ids=[employee.id]), head, db)
            self.assertEqual(ineligible.exception.status_code, 400)
            with self.assertRaises(HTTPException) as demotion:
                workspace_users.update_workspace_member_role(
                    1, head_workspace_membership.id,
                    RoleUpdate(role="Employee", qualification="Frontend Developer"), creator, db,
                )
            self.assertEqual(demotion.exception.status_code, 409)

            db.add_all([
                ProjectMember(project_id=project.id, user_id=pm_member.id, role="PM"),
                ProjectMember(project_id=project.id, user_id=tester_member.id, role="Tester"),
            ])
            db.commit()
            added = projects.update_project_heads(
                project.id,
                ProjectHeadsUpdate(user_ids=[head.id, candidate.id, pm_member.id, tester_member.id]),
                creator,
                db,
            )
            self.assertEqual(
                {member["user_id"]: (member["role"], member["is_project_head"]) for member in added},
                {
                    creator.id: ("Employee", False),
                    head.id: ("Employee", True),
                    candidate.id: ("Employee", True),
                    pm_member.id: ("PM", True),
                    tester_member.id: ("Tester", True),
                },
            )
            changed = projects.update_project_heads(project.id, ProjectHeadsUpdate(user_ids=[candidate.id]), candidate, db)
            self.assertEqual(
                {member["user_id"]: (member["role"], member["is_project_head"]) for member in changed},
                {
                    creator.id: ("Employee", False),
                    head.id: ("Employee", False),
                    candidate.id: ("Employee", True),
                    pm_member.id: ("PM", False),
                    tester_member.id: ("Tester", False),
                },
            )
            self.assertFalse(projects.can_delete_project(project, head, db))
            self.assertTrue(projects.can_delete_project(project, candidate, db))
            created_task = tasks.create_task(project.id, TaskCreate(title="Head-created task"), candidate, db)
            self.assertEqual(created_task.title, "Head-created task")
            with self.assertRaises(HTTPException) as former_head_denied:
                tasks.create_task(project.id, TaskCreate(title="Former head task"), head, db)
            self.assertEqual(former_head_denied.exception.status_code, 403)
            self.assertTrue(projects.can_add_project_members(project, creator, db))
            self.assertEqual([item.id for item in projects.list_projects(1, creator, db)], [project.id])
            self.assertTrue(projects.can_delete_project(project, creator, db))
            self.assertTrue(projects.can_manage_members(project, creator, db))

            projects.add_project_member(project.id, ProjectMemberAdd(user_id=other_admin.id, role="PM"), creator, db)
            self.assertTrue(projects.can_delete_project(project, other_admin, db))
            projects.add_project_member(project.id, ProjectMemberAdd(user_id=employee.id), other_admin, db)
            updated = projects.update_project_member_role(
                project.id, employee.id, ProjectMemberRoleUpdate(role="Tester"), other_admin, db,
            )
            self.assertEqual(updated.role, "Tester")
            projects.remove_project_member(project.id, employee.id, other_admin, db)
            heads = projects.update_project_heads(project.id, ProjectHeadsUpdate(user_ids=[head.id]), other_admin, db)
            self.assertEqual([row["user_id"] for row in heads if row["is_project_head"]], [head.id])

    def test_legacy_owner_requires_explicit_role_resolution_and_loses_head_privileges(self):
        engine = create_engine("sqlite+pysqlite://")
        self.addCleanup(engine.dispose)
        Base.metadata.create_all(engine)
        with Session(engine) as db:
            admin = User(id=1, username="admin", email="admin@example.test", password_hash="fixture")
            legacy = User(id=2, username="legacy", email="legacy@example.test", password_hash="fixture")
            successor = User(id=3, username="successor", email="successor@example.test", password_hash="fixture")
            db.add_all([
                admin, legacy, successor,
                Workspace(id=1, name="Workspace", created_by=admin.id),
                WorkspaceMember(workspace_id=1, user_id=admin.id, role="Admin"),
                WorkspaceMember(workspace_id=1, user_id=legacy.id, role="PM"),
                WorkspaceMember(workspace_id=1, user_id=successor.id, role="PM"),
            ])
            db.flush()
            project = Project(workspace_id=1, name="Legacy project", created_by=admin.id)
            db.add(project)
            db.flush()
            db.add_all([
                ProjectMember(project_id=project.id, user_id=admin.id, role="Employee"),
                ProjectMember(project_id=project.id, user_id=legacy.id, role="Owner", is_project_head=True),
            ])
            db.commit()

            with self.assertRaises(HTTPException) as missing_resolution:
                projects.update_project_heads(project.id, ProjectHeadsUpdate(user_ids=[successor.id]), admin, db)
            self.assertEqual(missing_resolution.exception.status_code, 409)
            self.assertTrue(projects.is_project_head(project, legacy, db))

            projects.update_project_heads(
                project.id,
                ProjectHeadsUpdate(user_ids=[successor.id], role_resolutions={legacy.id: "Tester"}),
                admin,
                db,
            )
            legacy_member = db.query(ProjectMember).filter_by(project_id=project.id, user_id=legacy.id).one()
            successor_member = db.query(ProjectMember).filter_by(project_id=project.id, user_id=successor.id).one()
            self.assertEqual(legacy_member.role, "Tester")
            self.assertFalse(legacy_member.is_project_head)
            self.assertFalse(projects.can_delete_project(project, legacy, db))
            self.assertTrue(successor_member.is_project_head)


class ProjectProgressTests(unittest.TestCase):
    def test_progress_follows_tasks_and_project_membership(self):
        engine = create_engine("sqlite+pysqlite://")
        self.addCleanup(engine.dispose)
        Base.metadata.create_all(engine)
        with Session(engine) as db:
            user = User(id=1, username="owner", email="owner@example.test", password_hash="fixture")
            db.add_all([
                user,
                Workspace(id=1, name="Workspace", created_by=1),
                Project(id=1, name="Visible", workspace_id=1, created_by=1, progress=75, status="On hold"),
                Project(id=2, name="Empty", workspace_id=1, created_by=1),
                Project(id=3, name="Private", workspace_id=1, created_by=1),
                ProjectMember(project_id=1, user_id=1, role="Owner", is_project_head=True),
                ProjectMember(project_id=2, user_id=1, role="Owner", is_project_head=True),
            ])
            db.commit()

            done = tasks.create_task(1, TaskCreate(title="Done", status="Done"), user, db)
            testing = tasks.create_task(1, TaskCreate(title="Testing", status="In Testing"), user, db)
            tasks.create_task(1, TaskCreate(title="New"), user, db)
            db.add(Task(project_id=3, title="Private task", status="Done", created_by=1))
            db.commit()

            visible = {project.id: project for project in projects.list_projects(1, user, db)}
            self.assertEqual(set(visible), {1, 2})
            self.assertEqual((visible[1].completed_tasks, visible[1].total_tasks, visible[1].progress), (1, 3, 33))
            self.assertEqual((visible[2].completed_tasks, visible[2].total_tasks, visible[2].progress), (0, 0, 0))
            self.assertEqual(projects.read_project(1, user, db), visible[1])

            tasks.update_task(1, testing.id, TaskUpdate(status="Done"), user, db)
            updated = projects.update_project(1, ProjectUpdate(description="Updated"), user, db)
            self.assertEqual((updated.status, updated.progress), ("On hold", 67))
            tasks.delete_task(1, done.id, user, db)
            self.assertEqual(projects.read_project(1, user, db).progress, 50)
            with self.assertRaises(HTTPException) as needs_fixes:
                tasks.update_task(1, testing.id, TaskUpdate(status="Needs Fixes"), user, db)
            self.assertEqual(needs_fixes.exception.status_code, 409)
            self.assertEqual(projects.read_project(1, user, db).progress, 50)


class TaskPermissionTests(unittest.TestCase):
    def setUp(self):
        self.user = User(id=4, username="member", email="member@example.test")
        self.db = MagicMock()
        self.enterContext(patch.object(tasks, "can_manage_task", return_value=True))

    def test_non_project_assignee_is_rejected(self):
        self.db.scalar.return_value = None
        with self.assertRaises(HTTPException) as raised:
            tasks.validate_assignee(15, 90, self.db)
        self.assertEqual(raised.exception.status_code, 400)
        self.assertIn("project member", raised.exception.detail)

    def test_non_member_cannot_access_task_routes(self):
        project = Project(id=15, workspace_id=3, name="Project", created_by=1)
        with patch.object(tasks, "get_project_or_404", return_value=project), patch.object(
            tasks, "require_project_member", side_effect=HTTPException(status_code=404, detail="Project not found")
        ):
            with self.assertRaises(HTTPException) as raised:
                tasks.get_authorized_project(15, self.user, self.db)
        self.assertEqual(raised.exception.status_code, 404)

    def test_create_task_checks_project_access_and_persists_task(self):
        with patch.object(tasks, "get_authorized_project") as access, patch.object(
            tasks, "validate_assignee"
        ) as assignee_check, patch.object(tasks, "is_project_head", return_value=True):
            payload = TaskCreate(title="Implement endpoint", assignee_id=6)
            created = tasks.create_task(15, payload, self.user, self.db)
        access.assert_called_once_with(15, self.user, self.db)
        assignee_check.assert_called_once_with(15, 6, self.db)
        task = self.db.add.call_args.args[0]
        self.assertIsInstance(task, Task)
        self.assertEqual(task.created_by, self.user.id)
        self.assertIs(created, task)

    def test_task_creation_requires_owner_or_admin_and_project_membership(self):
        engine = create_engine("sqlite+pysqlite://")
        self.addCleanup(engine.dispose)
        Base.metadata.create_all(engine)
        with Session(engine) as db:
            users = {
                role: User(id=index, username=role, email=f"{role}@example.test", password_hash="fixture")
                for index, role in enumerate(("owner", "admin", "pm", "employee", "outside"), 1)
            }
            db.add_all(users.values())
            db.add_all([
                Workspace(id=1, name="Workspace", created_by=1),
                Project(id=1, name="Project", workspace_id=1, created_by=1),
                ProjectMember(project_id=1, user_id=1, role="Owner", is_project_head=True),
                ProjectMember(project_id=1, user_id=2, role="Employee"),
                ProjectMember(project_id=1, user_id=3, role="PM"),
                ProjectMember(project_id=1, user_id=4, role="Employee"),
                WorkspaceMember(workspace_id=1, user_id=2, role="Admin"),
                WorkspaceMember(workspace_id=1, user_id=5, role="Admin"),
            ])
            db.commit()

            for role in ("owner", "admin"):
                task = tasks.create_task(1, TaskCreate(title=role, status="In Testing", assignee_ids=[4]), users[role], db)
                self.assertEqual((task.status, task.assignee_ids), ("In Testing", [4]))
            for role, code in (("pm", 403), ("employee", 403), ("outside", 404)):
                with self.subTest(role=role), self.assertRaises(HTTPException) as raised:
                    tasks.create_task(1, TaskCreate(title=role), users[role], db)
                self.assertEqual(raised.exception.status_code, code)
            self.assertEqual(len(tasks.list_tasks(1, users["employee"], db)), 2)
            task = tasks.create_task(1, TaskCreate(title="New task for fixes", status="Needs Fixes"), users["owner"], db)
            self.assertEqual(task.status, "Needs Fixes")

    def test_update_task_is_scoped_to_project_and_revalidates_assignee(self):
        task = Task(id=5, project_id=15, title="Old", status="New", priority="Medium", created_by=4)
        self.db.scalar.return_value = task
        with patch.object(tasks, "get_authorized_project") as access, patch.object(
            tasks, "validate_assignee"
        ) as assignee_check:
            updated = tasks.update_task(15, 5, TaskUpdate(title="Updated", assignee_id=7), self.user, self.db)
        access.assert_called_once_with(15, self.user, self.db)
        assignee_check.assert_called_once_with(15, 7, self.db)
        self.assertEqual(updated.title, "Updated")
        self.db.commit.assert_called_once()

    def test_delete_task_checks_access_and_removes_task(self):
        task = Task(id=5, project_id=15, title="Delete", status="New", priority="Medium", created_by=4)
        self.db.scalar.return_value = task
        with patch.object(tasks, "get_authorized_project") as access:
            tasks.delete_task(15, 5, self.user, self.db)
        access.assert_called_once_with(15, self.user, self.db)
        self.db.delete.assert_called_once_with(task)
        self.db.commit.assert_called_once()

    def test_update_task_replaces_assignees_without_duplicates(self):
        task = Task(id=5, project_id=15, title="Review", status="New", priority="Medium", created_by=4)
        task.set_assignees([6])
        self.db.scalar.return_value = task
        with patch.object(tasks, "get_authorized_project"), patch.object(tasks, "validate_assignee") as check:
            updated = tasks.update_task(15, 5, TaskUpdate(assignee_ids=[8, 6, 8]), self.user, self.db)
            self.assertEqual(updated.assignee_ids, [6, 8])
            self.assertEqual(updated.assignee_id, 6)
            self.assertEqual([call.args[1] for call in check.call_args_list], [6, 8])

            tasks.update_task(15, 5, TaskUpdate(title="New title"), self.user, self.db)
            self.assertEqual(task.assignee_ids, [6, 8])

            tasks.update_task(15, 5, TaskUpdate(assignee_ids=[]), self.user, self.db)
            self.assertEqual(task.assignee_ids, [])

    def test_update_task_does_not_change_assignees_if_one_is_invalid(self):
        task = Task(id=5, project_id=15, title="Review", status="New", priority="Medium", created_by=4)
        task.set_assignees([6])
        self.db.scalar.side_effect = [task, 10, None]
        with patch.object(tasks, "get_authorized_project"), self.assertRaises(HTTPException) as raised:
            tasks.update_task(15, 5, TaskUpdate(assignee_ids=[6, 99]), self.user, self.db)
        self.assertEqual(raised.exception.status_code, 400)
        self.assertEqual(task.assignee_ids, [6])
        self.db.commit.assert_not_called()


class TesterAssignmentTests(unittest.TestCase):
    def setUp(self):
        engine = create_engine("sqlite+pysqlite://")
        self.addCleanup(engine.dispose)
        Base.metadata.create_all(engine)
        self.db = Session(engine)
        self.addCleanup(self.db.close)
        self.users = {
            role: User(id=index, username=role, email=f"{role}@example.test", password_hash="fixture")
            for index, role in enumerate(("owner", "head", "pm", "admin", "employee", "tester", "outside"), 1)
        }
        self.db.add_all(self.users.values())
        self.db.add_all([
            Workspace(id=1, name="Workspace", created_by=1),
            Project(id=1, name="Visible", workspace_id=1, created_by=1),
            Project(id=2, name="Hidden", workspace_id=1, created_by=1),
        ])
        for role, user in self.users.items():
            self.db.add(WorkspaceMember(workspace_id=1, user_id=user.id, role="Admin" if role == "admin" else "Member"))
            if role != "outside":
                self.db.add(ProjectMember(
                    project_id=1, user_id=user.id,
                    role={"owner": "Owner", "pm": "PM", "tester": "Tester"}.get(role, "Employee"),
                    is_project_head=role == "head",
                ))
        self.db.commit()

    def test_assignment_permissions_and_existing_assignees(self):
        task = tasks.create_task(1, TaskCreate(title="Test me", assignee_ids=[4, 5], tester_id=6), self.users["head"], self.db)
        for role in ("owner", "head", "pm", "admin"):
            with self.subTest(role=role):
                tasks.update_task(1, task.id, TaskUpdate(tester_id=None), self.users[role], self.db)
                updated = tasks.update_task(1, task.id, TaskUpdate(tester_id=6), self.users[role], self.db)
                self.assertEqual((updated.tester_id, updated.assignee_ids), (6, [4, 5]))
        for role, tester_id, expected in (("employee", 6, 403), ("tester", 6, 403), ("pm", 7, 422)):
            with self.subTest(role=role, tester_id=tester_id), self.assertRaises(HTTPException) as raised:
                tasks.update_task(1, task.id, TaskUpdate(tester_id=tester_id), self.users[role], self.db)
            self.assertEqual(raised.exception.status_code, expected)
        with self.assertRaises(HTTPException) as raised:
            tasks.update_task(1, task.id, TaskUpdate(priority="High"), self.users["tester"], self.db)
        self.assertEqual(raised.exception.status_code, 403)

    def test_queue_filters_pages_and_checks_current_access(self):
        self.db.add_all([
            Task(project_id=1, title="Login 100%", created_by=1, tester_id=6, status="In Testing", priority="High"),
            Task(project_id=1, title="Login due later", created_by=1, tester_id=6, status="In Testing", priority="High", due_date=date(2026, 12, 12)),
            Task(project_id=1, title="Login due sooner", created_by=1, tester_id=6, status="In Testing", priority="High", due_date=date(2026, 12, 5)),
            Task(project_id=1, title="Login low", created_by=1, tester_id=6, status="In Testing", priority="Low"),
            Task(project_id=1, title="Login new", created_by=1, tester_id=6),
            Task(project_id=1, title="Login being fixed", created_by=1, tester_id=6, status="In Progress"),
            Task(project_id=1, title="Login returned", created_by=1, tester_id=6, status="Needs Fixes"),
            Task(project_id=1, title="Login completed", created_by=1, tester_id=6, status="Done"),
            Task(project_id=2, title="Login private", created_by=1, tester_id=6, status="In Testing"),
            Task(project_id=1, title="Unassigned", created_by=1, status="In Testing"),
        ])
        self.db.commit()

        def queue(**filters):
            return testing_queue.list_testing_queue(self.users["tester"], self.db, **filters)

        first_page = queue(limit=1)
        self.assertEqual(first_page.total, 4)
        self.assertEqual([task.title for task in first_page.tasks], ["Login due sooner"])
        self.assertEqual(
            [task.title for task in queue(limit=3, offset=1).tasks],
            ["Login due later", "Login 100%", "Login low"],
        )
        filtered = queue(workspace_id=1, project_id=1, priority="High", search="100%")
        self.assertEqual([(task.title, task.project_name) for task in filtered.tasks], [("Login 100%", "Visible")])
        self.assertEqual(queue(project_id=2).tasks, [])
        task = self.db.get(Task, filtered.tasks[0].id)
        for status, expected_total in (("Needs Fixes", 0), ("In Progress", 0), ("In Testing", 1), ("Done", 0)):
            with self.subTest(status=status):
                task.status = status
                self.db.flush()
                self.assertEqual(queue(search="100%").total, expected_total)
        self.db.query(ProjectMember).filter_by(project_id=1, user_id=6).delete()
        self.db.commit()
        self.assertEqual(queue().tasks, [])


if __name__ == "__main__":
    unittest.main()
