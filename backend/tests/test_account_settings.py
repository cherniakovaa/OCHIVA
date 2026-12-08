from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.core.security import verify_password
from app.models.user import User
from app.models.workspace import Workspace
from app.models.workspace_member import WorkspaceMember


def access_token(client: TestClient, payload: dict) -> str:
    response = client.post(
        "/api/auth/login",
        json={"identifier": payload["email"], "password": payload["password"]},
    )
    assert response.status_code == 200
    return response.json()["access_token"]


def test_profile_update_returns_only_authenticated_users_public_data(
    client: TestClient, registered_user: dict, db_session: Session
):
    token = access_token(client, registered_user["payload"])
    response = client.patch(
        "/api/users/me",
        headers={"Authorization": f"Bearer {token}"},
        json={"first_name": "Alicia", "last_name": "Example"},
    )

    assert response.status_code == 200
    assert response.json()["first_name"] == "Alicia"
    assert response.json()["last_name"] == "Example"
    assert "password_hash" not in response.json()
    db_session.refresh(registered_user["user"])
    assert registered_user["user"].first_name == "Alicia"


def test_about_me_stays_in_sync_between_onboarding_and_account_settings(
    client: TestClient, registered_user: dict
):
    token = access_token(client, registered_user["payload"])
    headers = {"Authorization": f"Bearer {token}"}
    onboarding = client.put(
        "/api/users/me/onboarding",
        headers=headers,
        json={
            "first_name": "Alicia",
            "last_name": "Example",
            "about_me": "Added during onboarding",
            "purposes": ["Project management"],
            "team_type": "Student team",
            "team_size": "2–5",
            "workspace_name": "Diploma Team",
            "workspace_type": "Student project",
            "workspace_description": "Planning a student project.",
        },
    )
    assert onboarding.status_code == 200

    updated = client.patch(
        "/api/users/me",
        headers=headers,
        json={
            "first_name": "Alicia",
            "last_name": "Example",
            "about_me": "Updated in account settings",
        },
    )
    assert updated.status_code == 200
    assert updated.json()["about_me"] == "Updated in account settings"

    restored = client.get("/api/users/me/onboarding", headers=headers)
    assert restored.status_code == 200
    assert restored.json()["about_me"] == "Updated in account settings"

    legacy_update = client.patch(
        "/api/users/me",
        headers=headers,
        json={"first_name": "Alicia", "last_name": "Example"},
    )
    assert legacy_update.status_code == 200
    assert legacy_update.json()["about_me"] == "Updated in account settings"


def test_password_change_checks_current_password_and_rehashes(
    client: TestClient, registered_user: dict, db_session: Session
):
    token = access_token(client, registered_user["payload"])
    headers = {"Authorization": f"Bearer {token}"}
    rejected = client.post(
        "/api/users/me/change-password",
        headers=headers,
        json={"current_password": "WrongPass1!", "new_password": "ChangedPass2!"},
    )
    assert rejected.status_code == 400

    response = client.post(
        "/api/users/me/change-password",
        headers=headers,
        json={"current_password": registered_user["payload"]["password"], "new_password": "ChangedPass2!"},
    )
    assert response.status_code == 204
    db_session.refresh(registered_user["user"])
    assert verify_password("ChangedPass2!", registered_user["user"].password_hash)
    assert registered_user["user"].password_hash != registered_user["payload"]["password"]


def test_workspace_settings_require_membership_and_admin_for_updates(
    client: TestClient, registered_user: dict, db_session: Session
):
    token = access_token(client, registered_user["payload"])
    headers = {"Authorization": f"Bearer {token}"}
    workspace = db_session.query(Workspace).filter_by(created_by=registered_user["user"].id).one()

    response = client.get(f"/api/workspaces/{workspace.id}", headers=headers)
    assert response.status_code == 200
    assert response.json()["current_user_role"] == "Admin"
    assert response.json()["member_count"] == 1

    updated = client.patch(
        f"/api/workspaces/{workspace.id}",
        headers=headers,
        json={"name": "Renamed Workspace"},
    )
    assert updated.status_code == 200
    assert updated.json()["name"] == "Renamed Workspace"

    member_response = client.post(
        "/api/auth/register",
        json={
            "username": "workspace_member",
            "email": "workspace-member@example.com",
            "password": "MemberPass1!",
        },
    )
    assert member_response.status_code == 200
    registered_user["verify_account"]("workspace-member@example.com")
    member = db_session.query(User).filter_by(username="workspace_member").one()
    db_session.add(WorkspaceMember(workspace_id=workspace.id, user_id=member.id, role="Member"))
    db_session.commit()
    member_token = access_token(client, {
        "email": "workspace-member@example.com",
        "password": "MemberPass1!",
    })
    denied = client.patch(
        f"/api/workspaces/{workspace.id}",
        headers={"Authorization": f"Bearer {member_token}"},
        json={"name": "Not Allowed"},
    )
    assert denied.status_code == 403


def test_notification_preferences_are_private_to_each_account(
    client: TestClient, registered_user: dict
):
    token = access_token(client, registered_user["payload"])
    headers = {"Authorization": f"Bearer {token}"}
    response = client.get("/api/users/me/preferences", headers=headers)
    assert response.status_code == 200
    assert response.json()["notifications"]["meetings"] is True

    updated = client.patch(
        "/api/users/me/preferences",
        headers=headers,
        json={"notifications": {"meetings": False}},
    )
    assert updated.status_code == 200
    assert updated.json()["notifications"]["meetings"] is False
    assert updated.json()["notifications"]["task_assignments"] is True
