import os
import unittest
from datetime import datetime
from urllib.parse import urlparse
from unittest.mock import patch

os.environ.setdefault("POSTGRES_HOST", "localhost")
os.environ.setdefault("POSTGRES_DB", "ochiva_test")
os.environ.setdefault("POSTGRES_USER", "ochiva_test")
os.environ.setdefault("POSTGRES_PASSWORD", "test")
os.environ.setdefault("POSTGRES_PORT", "5432")
os.environ.setdefault("JWT_SECRET_KEY", "test-only-secret")

from fastapi import HTTPException
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.api.auth import register_with_invitation
from app.api.projects import add_project_member
from app.api.workspace_users import (
    accept_invitation,
    create_invitation,
    create_qualification,
    delete_qualification,
    list_qualifications,
    remove_workspace_member,
    revoke_invitation,
    update_workspace_member_role,
    validate_invitation,
    workspace_activity_stats,
)
from app.core.email import EmailNotConfiguredError
from app.core.security import hash_password
from app.db.base import Base
from app.models.invitation import WorkspaceInvitation
from app.models.project import Project
from app.models.project_member import ProjectMember
from app.models.user import User
from app.models.workspace import Workspace
from app.models.workspace_member import WorkspaceMember
from app.schemas.project import ProjectMemberAdd
from app.schemas.user import UserCreateWithInvitation
from app.schemas.workspace_users import InvitationCreate, QualificationCreate, RoleUpdate


class WorkspaceUsersTest(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine(
            "sqlite+pysqlite://",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        Base.metadata.create_all(self.engine)
        self.db = Session(self.engine)
        self.admin = self.make_user("admin", "admin@example.com")
        self.member = self.make_user("member", "member@example.com")
        self.workspace = Workspace(name="Test Workspace", created_by=self.admin.id)
        self.db.add(self.workspace)
        self.db.flush()
        self.admin_membership = WorkspaceMember(
            workspace_id=self.workspace.id, user_id=self.admin.id, role="Admin"
        )
        self.member_membership = WorkspaceMember(
            workspace_id=self.workspace.id, user_id=self.member.id, role="Employee"
        )
        self.db.add_all([self.admin_membership, self.member_membership])
        self.db.commit()

    def tearDown(self):
        self.db.close()
        Base.metadata.drop_all(self.engine)
        self.engine.dispose()

    def make_user(self, username: str, email: str) -> User:
        user = User(username=username, email=email, password_hash=hash_password("Validpass1!"))
        self.db.add(user)
        self.db.flush()
        return user

    def create_invite(self, email: str):
        with patch("app.api.workspace_users.send_workspace_invitation") as send_email:
            result = create_invitation(
                self.workspace.id,
                InvitationCreate(email=email, role="Tester", qualification="Manual QA Tester"),
                self.admin,
                self.db,
            )
        return result, urlparse(send_email.call_args.kwargs["invitation_url"]).path.rsplit("/", 1)[-1]

    def test_workspace_activity_uses_membership_and_real_logins(self):
        self.admin.last_login_at = datetime.utcnow()
        stats = workspace_activity_stats(self.workspace.id, self.admin, self.db)
        self.assertEqual(stats["member_count"], 2)
        self.assertEqual(stats["recently_active_count"], 1)
        self.assertEqual(stats["role_counts"], {"Admin": 1, "PM": 0, "Employee": 1, "Tester": 0})

    def test_member_cannot_create_invitation(self):
        with self.assertRaises(HTTPException) as raised:
            create_invitation(
                self.workspace.id,
                InvitationCreate(email="new@example.com", role="PM"),
                self.member,
                self.db,
            )
        self.assertEqual(raised.exception.status_code, 403)

    def test_invitation_is_not_left_pending_when_email_is_not_configured(self):
        with patch(
            "app.api.workspace_users.send_workspace_invitation",
            side_effect=EmailNotConfiguredError("Email delivery is not configured"),
        ):
            with self.assertRaises(HTTPException) as raised:
                create_invitation(
                    self.workspace.id,
                    InvitationCreate(email="new@example.com", role="PM"),
                    self.admin,
                    self.db,
                )
        self.assertEqual(raised.exception.status_code, 503)
        invitation = self.db.scalar(select(WorkspaceInvitation).where(
            WorkspaceInvitation.email == "new@example.com"
        ))
        self.assertEqual(invitation.status, "Revoked")

    def test_new_invited_user_registers_as_workspace_member(self):
        _, token = self.create_invite("new@example.com")
        invitation_info = validate_invitation(token, self.db)
        self.assertEqual(invitation_info["workspace_name"], self.workspace.name)
        self.assertFalse(invitation_info["account_exists"])

        registration = register_with_invitation(
            UserCreateWithInvitation(
                username="newperson",
                email="new@example.com",
                password="Validpass1!",
                token=token,
                first_name="New",
                last_name="Person",
            ),
            self.db,
        )
        user = self.db.scalar(select(User).where(User.email == "new@example.com"))
        self.assertEqual(registration.email, "new@example.com")
        self.assertTrue(registration.verification_required)
        self.assertIsNotNone(user)
        self.assertTrue(validate_invitation(token, self.db)["account_exists"])

        membership = self.db.scalar(select(WorkspaceMember).where(
            WorkspaceMember.workspace_id == self.workspace.id,
            WorkspaceMember.user_id == user.id,
        ))
        invitation = self.db.scalar(select(WorkspaceInvitation).where(
            WorkspaceInvitation.email == "new@example.com"
        ))
        self.assertIsNone(membership)
        self.assertTrue(user.email_verification_required)
        self.assertEqual(invitation.status, "Pending")
        user.email_verified_at = datetime.utcnow()
        self.db.commit()
        self.assertEqual(accept_invitation(token, user, self.db)["message"], "Invitation accepted")
        membership = self.db.scalar(select(WorkspaceMember).where(
            WorkspaceMember.workspace_id == self.workspace.id,
            WorkspaceMember.user_id == user.id,
        ))
        self.assertIsNotNone(membership)
        self.assertEqual((membership.role, membership.qualification), ("Tester", "Manual QA Tester"))
        self.assertIsNone(self.db.scalar(select(ProjectMember.id).where(ProjectMember.user_id == user.id)))
        self.assertEqual(user.first_name, "New")
        self.assertEqual(user.last_name, "Person")
        self.assertTrue(user.onboarding_required)
        self.assertFalse(user.onboarding_completed)
        self.assertEqual(invitation.status, "Accepted")
        self.assertEqual(self.db.scalar(select(WorkspaceMember).where(
            WorkspaceMember.user_id == user.id, WorkspaceMember.role == "Admin"
        )).role, "Admin")

    def test_invitation_registration_rejects_a_different_submitted_email(self):
        _, token = self.create_invite("invited@example.com")
        with self.assertRaises(HTTPException) as raised:
            register_with_invitation(
                UserCreateWithInvitation(
                    username="wrongemail",
                    email="attacker@example.com",
                    password="ValidPass1!",
                    token=token,
                    first_name="Wrong",
                    last_name="Email",
                ),
                self.db,
            )
        self.assertEqual(raised.exception.status_code, 400)
        self.assertIsNone(self.db.scalar(select(User.id).where(User.email == "attacker@example.com")))

    def test_invitation_acceptance_rejects_a_different_verified_account(self):
        different_user = self.make_user("different", "different@example.com")
        different_user.email_verified_at = datetime.utcnow()
        self.db.commit()
        _, token = self.create_invite("invited@example.com")
        with self.assertRaises(HTTPException) as raised:
            accept_invitation(token, different_user, self.db)
        self.assertEqual(raised.exception.status_code, 403)

    def test_existing_invited_user_can_accept_and_repeat_safely(self):
        existing_user = self.make_user("existing", "Existing@example.com")
        existing_user.email_verified_at = datetime.utcnow()
        self.db.commit()
        _, token = self.create_invite("existing@example.com")
        self.assertTrue(validate_invitation(token, self.db)["account_exists"])
        self.assertEqual(accept_invitation(token, existing_user, self.db)["message"], "Invitation accepted")
        self.assertEqual(accept_invitation(token, existing_user, self.db)["message"], "Invitation already accepted")
        membership = self.db.scalar(select(WorkspaceMember).where(
            WorkspaceMember.workspace_id == self.workspace.id,
            WorkspaceMember.user_id == existing_user.id,
        ))
        self.assertEqual((membership.role, membership.qualification), ("Tester", "Manual QA Tester"))

    def test_delete_custom_qualification_preserves_defaults_and_other_roles(self):
        workspace_id = self.workspace.id
        custom = QualificationCreate(role="Employee", name="Platform Specialist")
        create_qualification(workspace_id, custom, self.admin, self.db)
        create_qualification(workspace_id, QualificationCreate(role="Tester", name=custom.name), self.admin, self.db)

        standard = QualificationCreate(role="Employee", name="frontend developer")
        with self.assertRaises(HTTPException) as protected:
            delete_qualification(workspace_id, standard, self.admin, self.db)
        self.assertEqual(protected.exception.status_code, 403)
        with self.assertRaises(HTTPException) as forbidden:
            delete_qualification(workspace_id, custom, self.member, self.db)
        self.assertEqual(forbidden.exception.status_code, 403)

        delete_qualification(workspace_id, custom, self.admin, self.db)
        self.assertEqual(list_qualifications(workspace_id, self.admin, self.db, custom_only=True),
                         {"Employee": [], "Tester": [custom.name]})
        self.assertIn("Frontend Developer", list_qualifications(workspace_id, self.admin, self.db)["Employee"])

    def test_delete_qualification_requires_reassigning_members_and_revoking_pending_invitations(self):
        workspace_id = self.workspace.id
        custom = QualificationCreate(role="Employee", name="Platform Specialist")
        create_qualification(workspace_id, custom, self.admin, self.db)
        self.member_membership.qualification = custom.name
        self.db.commit()
        with self.assertRaises(HTTPException) as assigned:
            delete_qualification(workspace_id, custom, self.admin, self.db)
        self.assertEqual(assigned.exception.status_code, 409)

        self.member_membership.qualification = "Frontend Developer"
        self.db.commit()
        with patch("app.api.workspace_users.send_workspace_invitation"):
            invitation = create_invitation(
                workspace_id, InvitationCreate(email="custom@example.com", role="Employee", qualification=custom.name),
                self.admin, self.db,
            )
        with self.assertRaises(HTTPException) as pending:
            delete_qualification(workspace_id, custom, self.admin, self.db)
        self.assertEqual(pending.exception.status_code, 409)

        revoke_invitation(workspace_id, invitation["id"], self.admin, self.db)
        delete_qualification(workspace_id, custom, self.admin, self.db)
        self.assertNotIn(custom.name, list_qualifications(workspace_id, self.admin, self.db)["Employee"])

    def test_custom_qualifications_are_scoped_to_workspace_and_role(self):
        other = Workspace(name="Other", created_by=self.admin.id)
        self.db.add(other)
        self.db.flush()
        self.db.add(WorkspaceMember(workspace_id=other.id, user_id=self.admin.id, role="Admin"))
        self.db.commit()
        payload = QualificationCreate(role="Employee", name=" Platform Specialist ")
        self.assertNotIn("Other", list_qualifications(self.workspace.id, self.admin, self.db)["Tester"])
        self.assertEqual(create_qualification(self.workspace.id, payload, self.admin, self.db), "Platform Specialist")
        self.assertIn("Platform Specialist", list_qualifications(self.workspace.id, self.admin, self.db)["Employee"])
        self.assertNotIn("Platform Specialist", list_qualifications(other.id, self.admin, self.db)["Employee"])
        with self.assertRaises(HTTPException) as duplicate:
            create_qualification(self.workspace.id, QualificationCreate(role="Employee", name="platform specialist"), self.admin, self.db)
        self.assertEqual(duplicate.exception.status_code, 409)
        with self.assertRaises(HTTPException) as forbidden:
            create_qualification(self.workspace.id, payload, self.member, self.db)
        self.assertEqual(forbidden.exception.status_code, 403)
        for workspace_id, role in ((other.id, "Employee"), (self.workspace.id, "Tester")):
            with self.assertRaises(HTTPException) as invalid:
                create_invitation(workspace_id, InvitationCreate(email="custom@example.com", role=role, qualification="Platform Specialist"), self.admin, self.db)
            self.assertEqual(invalid.exception.status_code, 422)
        updated = update_workspace_member_role(
            self.workspace.id, self.member_membership.id,
            RoleUpdate(role="Employee", qualification="Platform Specialist"), self.admin, self.db,
        )
        self.assertEqual(updated["qualification"], "Platform Specialist")
        manager = update_workspace_member_role(
            self.workspace.id, self.member_membership.id, RoleUpdate(role="PM"), self.admin, self.db,
        )
        self.assertIsNone(manager["qualification"])

    def test_last_admin_cannot_be_demoted_or_removed(self):
        self.db.delete(self.member_membership)
        self.db.commit()
        with self.assertRaises(HTTPException) as demotion:
            update_workspace_member_role(
                self.workspace.id,
                self.admin_membership.id,
                RoleUpdate(role="Employee", qualification="Frontend Developer"),
                self.admin,
                self.db,
            )
        self.assertEqual(demotion.exception.status_code, 409)
        with self.assertRaises(HTTPException) as removal:
            remove_workspace_member(self.workspace.id, self.admin_membership.id, self.admin, self.db)
        self.assertEqual(removal.exception.status_code, 409)

    def test_admin_can_add_team_members_only_to_projects_they_belong_to(self):
        project = Project(workspace_id=self.workspace.id, name="Team project", created_by=self.member.id)
        self.db.add(project)
        self.db.flush()
        candidate = self.make_user("qa", "qa@example.com")
        self.db.add_all([
            ProjectMember(project_id=project.id, user_id=self.member.id, role="Owner", is_project_head=True),
            WorkspaceMember(workspace_id=self.workspace.id, user_id=candidate.id, role="Tester", qualification="Manual QA Tester"),
        ])
        self.db.commit()
        payload = ProjectMemberAdd(user_id=candidate.id, role="Tester")
        with self.assertRaises(HTTPException) as denied:
            add_project_member(project.id, payload, self.admin, self.db)
        self.assertEqual(denied.exception.status_code, 403)

        self.db.add(ProjectMember(project_id=project.id, user_id=self.admin.id, role="Employee"))
        self.db.commit()
        added = add_project_member(project.id, payload, self.admin, self.db)
        self.assertEqual((added.user_id, added.role), (candidate.id, "Tester"))

    def test_admin_can_remove_membership_without_deleting_account(self):
        project = Project(
            workspace_id=self.workspace.id,
            name="Scoped project",
            created_by=self.admin.id,
        )
        self.db.add(project)
        self.db.flush()
        project_membership = ProjectMember(
            project_id=project.id,
            user_id=self.member.id,
            role="Employee",
        )
        self.db.add(project_membership)
        self.db.commit()
        project_membership_id = project_membership.id
        remove_workspace_member(self.workspace.id, self.member_membership.id, self.admin, self.db)
        self.assertIsNone(self.db.scalar(select(WorkspaceMember).where(
            WorkspaceMember.workspace_id == self.workspace.id,
            WorkspaceMember.user_id == self.member.id,
        )))
        self.assertIsNotNone(self.db.get(User, self.member.id))
        self.assertIsNone(self.db.get(ProjectMember, project_membership_id))

    def test_workspace_head_must_be_unassigned_before_workspace_removal(self):
        project = Project(
            workspace_id=self.workspace.id,
            name="Head project",
            created_by=self.admin.id,
        )
        self.db.add(project)
        self.db.flush()
        project_membership = ProjectMember(
            project_id=project.id,
            user_id=self.member.id,
            role="Tester",
            is_project_head=True,
        )
        self.db.add(project_membership)
        self.db.commit()

        with self.assertRaises(HTTPException) as blocked:
            remove_workspace_member(self.workspace.id, self.member_membership.id, self.admin, self.db)

        self.assertEqual(blocked.exception.status_code, 409)
        self.assertIsNotNone(self.db.get(ProjectMember, project_membership.id))
        self.assertIsNotNone(self.db.get(WorkspaceMember, self.member_membership.id))

    def test_revoked_and_expired_invitations_are_rejected(self):
        created, revoked_token = self.create_invite("revoked@example.com")
        revoke_invitation(self.workspace.id, created["id"], self.admin, self.db)
        with self.assertRaises(HTTPException) as revoked:
            validate_invitation(revoked_token, self.db)
        self.assertEqual(revoked.exception.status_code, 410)

        _, expired_token = self.create_invite("expired@example.com")
        expired = self.db.scalar(select(WorkspaceInvitation).where(
            WorkspaceInvitation.email == "expired@example.com"
        ))
        expired.expires_at = datetime(2000, 1, 1)
        self.db.commit()
        with self.assertRaises(HTTPException) as expiry:
            validate_invitation(expired_token, self.db)
        self.assertEqual(expiry.exception.status_code, 410)
        self.db.refresh(expired)
        self.assertEqual(expired.status, "Expired")
if __name__ == "__main__":
    unittest.main()
