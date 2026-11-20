from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.models.user import User
from app.models.workspace import Workspace
from app.models.workspace_member import WorkspaceMember


def login(client: TestClient, email: str, password: str = "ValidPass1!") -> str:
    response = client.post(
        "/api/auth/login",
        json={"identifier": email, "password": password},
    )
    assert response.status_code == 200
    return response.json()["access_token"]


def test_workspace_members_returns_database_role_and_join_date(
    client: TestClient,
    db_session: Session,
    registered_user: dict,
):
    owner: User = registered_user["user"]
    workspace = db_session.query(Workspace).filter_by(created_by=owner.id).one()
    member = User(
        username="workspace_member",
        email="workspace-member@example.com",
        password_hash=owner.password_hash,
    )
    db_session.add(member)
    db_session.flush()
    membership = WorkspaceMember(
        workspace_id=workspace.id,
        user_id=member.id,
        role="Member",
    )
    db_session.add(membership)
    db_session.commit()

    token = login(client, registered_user["payload"]["email"])
    response = client.get(
        f"/api/workspaces/{workspace.id}/members",
        headers={"Authorization": f"Bearer {token}"},
    )

    assert response.status_code == 200
    rows = response.json()
    owner_row = next(row for row in rows if row["user_id"] == owner.id)
    member_row = next(row for row in rows if row["user_id"] == member.id)
    assert owner_row["id"] == db_session.query(WorkspaceMember).filter_by(
        workspace_id=workspace.id, user_id=owner.id
    ).one().id
    assert owner_row["role"] == "Admin"
    assert owner_row["joined_at"]
    assert member_row["id"] == membership.id
    assert member_row["username"] == member.username
    assert member_row["email"] == member.email
    assert member_row["role"] == "Member"
    assert member_row["joined_at"]


def test_workspace_members_are_hidden_from_non_members(
    client: TestClient,
    db_session: Session,
    registered_user: dict,
):
    owner: User = registered_user["user"]
    workspace = db_session.query(Workspace).filter_by(created_by=owner.id).one()
    outsider_payload = {
        "username": "workspace_outsider",
        "email": "workspace-outsider@example.com",
        "password": "ValidPass1!",
    }
    registration = client.post("/api/auth/register", json=outsider_payload)
    assert registration.status_code == 200
    registered_user["verify_account"]("workspace-outsider@example.com")

    token = login(client, outsider_payload["email"])
    response = client.get(
        f"/api/workspaces/{workspace.id}/members",
        headers={"Authorization": f"Bearer {token}"},
    )

    assert response.status_code == 404
    assert response.json()["detail"] == "Workspace not found"
