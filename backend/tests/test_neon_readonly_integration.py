"""Opt-in, read-only FastAPI smoke test for the shared Neon database."""

import os

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import and_, or_, select, text

from app.core.config import settings
from app.core.jwt import create_access_token
from app.db.session import SessionLocal
from app.main import app
from app.models.project import Project
from app.models.project_member import ProjectMember
from app.models.user import User
from app.models.workspace import Workspace
from app.models.workspace_member import WorkspaceMember


pytestmark = pytest.mark.skipif(
    os.getenv("OCHIVA_NEON_READONLY_TEST") != "1",
    reason="Set OCHIVA_NEON_READONLY_TEST=1 to opt in to the Neon read-only check.",
)

READ_TABLES = (
    "users",
    "workspaces",
    "workspace_members",
    "workspace_invitations",
    "projects",
    "project_members",
    "tasks",
)
WRITE_PRIVILEGES = ("INSERT", "UPDATE", "DELETE", "TRUNCATE")


def test_neon_role_can_read_existing_workspace_and_project_data() -> None:
    assert settings.attachment_cleanup_enabled is False

    with SessionLocal() as db:
        connection = db.connection()
        role_name, read_only = connection.execute(
            text(
                "SELECT current_user, current_setting('transaction_read_only')"
            )
        ).one()
        assert role_name == "ochiva_app"
        assert read_only == "on"
        assert connection.execute(
            text("SELECT has_schema_privilege(current_user, 'public', 'CREATE')")
        ).scalar_one() is False

        for table_name in READ_TABLES:
            for privilege in WRITE_PRIVILEGES:
                has_write = connection.execute(
                    text(
                        "SELECT has_table_privilege(current_user, :table_name, :privilege)"
                    ),
                    {
                        "table_name": f"public.{table_name}",
                        "privilege": privilege,
                    },
                ).scalar_one()
                assert has_write is False, f"unexpected {privilege} on {table_name}"

        association = db.execute(
            select(User.id, Workspace.id, Project.id)
            .join(WorkspaceMember, WorkspaceMember.user_id == User.id)
            .join(Workspace, Workspace.id == WorkspaceMember.workspace_id)
            .join(Project, Project.workspace_id == Workspace.id)
            .join(
                ProjectMember,
                and_(
                    ProjectMember.project_id == Project.id,
                    ProjectMember.user_id == User.id,
                ),
            )
            .where(
                or_(
                    User.email_verification_required.is_(False),
                    User.email_verified_at.is_not(None),
                )
            )
            .order_by(User.id, Workspace.id, Project.id)
            .limit(1)
        ).first()

    assert association is not None, "No verified user with existing workspace and project membership was found."
    user_id, workspace_id, project_id = association
    token = create_access_token(user_id)
    headers = {"Authorization": f"Bearer {token}"}

    # Sign the test token locally; do not call /api/auth/login because it
    # updates the existing user's last_login_at value.
    with TestClient(app) as client:
        workspace = client.get(f"/api/workspaces/{workspace_id}", headers=headers)
        projects = client.get(
            "/api/projects",
            params={"workspace_id": workspace_id},
            headers=headers,
        )

    assert workspace.status_code == 200, workspace.text
    assert workspace.json()["id"] == workspace_id
    assert projects.status_code == 200, projects.text
    assert any(row["id"] == project_id for row in projects.json())
