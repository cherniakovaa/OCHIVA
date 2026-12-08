from datetime import datetime

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.jwt import create_access_token
from app.models.user import User
from app.models.workspace import Workspace
from app.models.workspace_member import WorkspaceMember


def _token(client: TestClient, email: str, password: str = "ValidPass1!") -> str:
    response = client.post("/api/auth/login", json={"identifier": email, "password": password})
    assert response.status_code == 200
    return response.json()["access_token"]


def _payload(*, complete: bool = False) -> dict:
    return {
        "first_name": "Alicia",
        "last_name": "Example",
        "about_me": "QA engineer and student",
        "purposes": ["Project management", "Testing and bug tracking"],
        "team_type": "Student team",
        "team_size": "2–5",
        "workspace_name": "Diploma Team",
        "workspace_type": "Student project",
        "workspace_description": "Planning our diploma project.",
        "complete": complete,
    }


def test_onboarding_draft_and_completion_persist_all_answers(
    client: TestClient, onboarding_user: dict, db_session: Session
):
    registered_user = onboarding_user
    token = _token(client, registered_user["payload"]["email"])
    headers = {"Authorization": f"Bearer {token}"}
    workspace_count = db_session.query(Workspace).count()

    initial = client.get("/api/users/me/onboarding", headers=headers)
    assert initial.status_code == 200
    assert initial.json()["onboarding_completed"] is False
    assert initial.json()["onboarding_required"] is True
    workspace_id = initial.json()["workspace"]["id"]

    saved = client.put("/api/users/me/onboarding", headers=headers, json=_payload())
    assert saved.status_code == 200
    assert saved.json()["onboarding_completed"] is False
    assert saved.json()["onboarding_required"] is True
    assert saved.json()["workspace"] == {
        "id": workspace_id,
        "name": "Diploma Team",
        "team_type": "Student team",
        "team_size": "2–5",
        "workspace_type": "Student project",
        "description": "Planning our diploma project.",
    }

    reloaded = client.get("/api/users/me/onboarding", headers=headers).json()
    assert reloaded["first_name"] == "Alicia"
    assert reloaded["last_name"] == "Example"
    assert reloaded["about_me"] == "QA engineer and student"
    assert reloaded["purposes"] == ["Project management", "Testing and bug tracking"]
    assert reloaded["workspace"]["name"] == "Diploma Team"

    completed = client.put(
        "/api/users/me/onboarding", headers=headers, json=_payload(complete=True)
    )
    assert completed.status_code == 200
    assert completed.json()["onboarding_completed"] is True
    assert completed.json()["onboarding_required"] is False
    db_session.refresh(registered_user["user"])
    assert registered_user["user"].onboarding_completed_at is not None
    assert registered_user["user"].onboarding_required is False
    assert db_session.query(Workspace).count() == workspace_count

    profile = client.get("/api/users/me", headers=headers)
    assert profile.status_code == 200
    assert profile.json()["about_me"] == "QA engineer and student"
    assert profile.json()["onboarding_purposes"] == ["Project management", "Testing and bug tracking"]
    assert profile.json()["onboarding_completed"] is True
    assert profile.json()["onboarding_required"] is False

    resumed_token = _token(client, registered_user["payload"]["email"])
    resumed = client.get(
        "/api/users/me/onboarding",
        headers={"Authorization": f"Bearer {resumed_token}"},
    )
    assert resumed.status_code == 200
    assert resumed.json()["onboarding_completed"] is True


def test_onboarding_requires_authentication_and_valid_choices(
    client: TestClient, onboarding_user: dict, db_session: Session
):
    registered_user = onboarding_user
    unauthenticated = client.get("/api/users/me/onboarding")
    assert unauthenticated.status_code == 401
    unauthenticated_update = client.put("/api/users/me/onboarding", json=_payload())
    assert unauthenticated_update.status_code == 401

    token = _token(client, registered_user["payload"]["email"])
    headers = {"Authorization": f"Bearer {token}"}
    invalid = _payload()
    invalid["team_type"] = "Workspace Admin"
    response = client.put("/api/users/me/onboarding", headers=headers, json=invalid)
    assert response.status_code == 422

    db_session.refresh(registered_user["user"])
    assert registered_user["user"].first_name == registered_user["payload"].get("first_name")
    assert registered_user["user"].onboarding_completed_at is None


def test_unverified_account_cannot_read_or_save_onboarding(client: TestClient, db_session: Session):
    account = {
        "username": "unverified_onboarding",
        "email": "unverified-onboarding@example.com",
        "password": "ValidPass1!",
    }
    assert client.post("/api/auth/register", json=account).status_code == 200
    user = db_session.query(User).filter_by(email=account["email"]).one()
    user.onboarding_required = False
    db_session.commit()
    headers = {"Authorization": f"Bearer {create_access_token(user.id)}"}

    assert client.get("/api/users/me", headers=headers).status_code == 403
    assert client.get("/api/users/me/onboarding", headers=headers).status_code == 403
    assert client.put(
        "/api/users/me/onboarding", headers=headers, json=_payload()
    ).status_code == 403
    assert client.post(
        "/api/auth/login",
        json={"identifier": account["email"], "password": account["password"]},
    ).status_code == 403


def test_onboarding_only_updates_the_authenticated_users_personal_workspace(
    client: TestClient, onboarding_user: dict, db_session: Session
):
    registered_user = onboarding_user
    second_account = {
        "username": "second_onboarding_user",
        "email": "second-onboarding@example.com",
        "password": "ValidPass1!",
    }
    registered = client.post("/api/auth/register", json=second_account)
    assert registered.status_code == 200
    registered_user["verify_account"](second_account["email"])
    second_user = db_session.query(User).filter_by(email=second_account["email"]).one()
    second_original_first_name = second_user.first_name
    second_workspace = db_session.query(Workspace).filter_by(created_by=second_user.id).one()

    token = _token(client, registered_user["payload"]["email"])
    payload = _payload()
    payload["workspace_id"] = second_workspace.id
    response = client.put(
        "/api/users/me/onboarding",
        headers={"Authorization": f"Bearer {token}"},
        json=payload,
    )
    assert response.status_code == 200
    db_session.refresh(second_workspace)
    assert second_workspace.name == f"{second_user.username}'s Workspace"
    db_session.refresh(second_user)
    assert second_user.first_name == second_original_first_name
    assert db_session.query(Workspace).count() == 2


def test_invited_user_onboarding_updates_only_their_personal_workspace(
    client: TestClient,
    registered_user: dict,
    db_session: Session,
    monkeypatch: pytest.MonkeyPatch,
):
    owner_token = _token(client, registered_user["payload"]["email"])
    owner_headers = {"Authorization": f"Bearer {owner_token}"}
    invited_workspace = db_session.query(Workspace).filter_by(
        created_by=registered_user["user"].id
    ).one()
    original_workspace_name = invited_workspace.name
    invitation_tokens: list[str] = []
    verification_codes: list[str] = []

    def capture_invitation(*, invitation_url: str, **_kwargs) -> None:
        invitation_tokens.append(invitation_url.rstrip("/").rsplit("/", 1)[-1])

    monkeypatch.setattr("app.api.workspace_users.send_workspace_invitation", capture_invitation)
    monkeypatch.setattr("app.api.auth.send_account_verification", lambda *, code, **_kwargs: verification_codes.append(code))
    invitation = client.post(
        f"/api/workspaces/{invited_workspace.id}/invitations",
        headers=owner_headers,
        json={
            "email": "onboarding-invite@example.com",
            "role": "Tester",
            "qualification": "Manual QA Tester",
        },
    )
    assert invitation.status_code == 201
    assert invitation_tokens

    registration = client.post(
        "/api/auth/register-with-invitation",
        json={
            "username": "onboarding_invited_user",
            "first_name": "Invited",
            "last_name": "Member",
            "email": "onboarding-invite@example.com",
            "password": "ValidPass1!",
            "token": invitation_tokens[-1],
        },
    )
    assert registration.status_code == 200
    assert registration.json()["verification_required"] is True
    invited_email = registration.json()["email"]
    verified = client.post("/api/auth/verify-email-code", json={"email": invited_email, "code": verification_codes[-1]})
    assert verified.status_code == 200
    invited_token = verified.json()["access_token"]
    invited_headers = {"Authorization": f"Bearer {invited_token}"}
    accepted = client.post(f"/api/invitations/{invitation_tokens[-1]}/accept", headers=invited_headers)
    assert accepted.status_code == 200
    assert client.get("/api/users/me/workspaces", headers=invited_headers).status_code == 403

    initial = client.get("/api/users/me/onboarding", headers=invited_headers)
    assert initial.status_code == 200
    assert initial.json()["onboarding_required"] is True
    personal_workspace_id = initial.json()["workspace"]["id"]
    assert personal_workspace_id != invited_workspace.id

    saved = client.put(
        "/api/users/me/onboarding",
        headers=invited_headers,
        json=_payload(),
    )
    assert saved.status_code == 200
    assert saved.json()["onboarding_required"] is True
    assert saved.json()["workspace"]["id"] == personal_workspace_id
    assert saved.json()["workspace"]["name"] == "Diploma Team"

    db_session.refresh(invited_workspace)
    assert invited_workspace.name == original_workspace_name
    membership = db_session.query(WorkspaceMember).filter_by(
        workspace_id=invited_workspace.id,
        user_id=db_session.query(User).filter_by(email=invited_email).one().id,
    ).one()
    assert membership.role == "Tester"


def test_failed_onboarding_commit_rolls_back_without_marking_complete(
    client: TestClient,
    onboarding_user: dict,
    db_session: Session,
    monkeypatch: pytest.MonkeyPatch,
):
    registered_user = onboarding_user
    token = _token(client, registered_user["payload"]["email"])
    original_commit = db_session.commit

    def fail_commit() -> None:
        raise SQLAlchemyError("simulated database failure")

    monkeypatch.setattr(db_session, "commit", fail_commit)
    response = client.put(
        "/api/users/me/onboarding",
        headers={"Authorization": f"Bearer {token}"},
        json=_payload(complete=True),
    )
    assert response.status_code == 500
    assert response.json()["detail"] == "Onboarding data could not be saved"

    monkeypatch.setattr(db_session, "commit", original_commit)
    db_session.expire_all()
    user = db_session.query(User).filter_by(id=registered_user["user"].id).one()
    workspace = db_session.query(Workspace).filter_by(created_by=user.id).one()
    assert user.first_name == registered_user["payload"].get("first_name")
    assert user.onboarding_completed_at is None
    assert user.onboarding_required is True
    assert workspace.name == f"{user.username}'s Workspace"


def test_existing_completed_users_are_not_reset_by_draft_saves(
    client: TestClient, registered_user: dict, db_session: Session
):
    user = registered_user["user"]
    user.onboarding_completed_at = datetime.utcnow()
    db_session.commit()
    token = _token(client, registered_user["payload"]["email"])

    response = client.put(
        "/api/users/me/onboarding",
        headers={"Authorization": f"Bearer {token}"},
        json=_payload(complete=False),
    )
    assert response.status_code == 200
    assert response.json()["onboarding_completed"] is True
    assert response.json()["onboarding_required"] is False
    db_session.refresh(user)
    assert user.onboarding_completed_at is not None


def test_legacy_verified_user_keeps_dashboard_access_without_false_completion(
    client: TestClient, registered_user: dict, db_session: Session
):
    user = registered_user["user"]
    assert user.onboarding_required is False
    assert user.onboarding_completed_at is None
    token = _token(client, registered_user["payload"]["email"])
    headers = {"Authorization": f"Bearer {token}"}

    me = client.get("/api/users/me", headers=headers)
    assert me.status_code == 200
    assert me.json()["onboarding_required"] is False
    assert me.json()["onboarding_completed"] is False
    assert client.get("/api/users/me/workspaces", headers=headers).status_code == 200
    db_session.refresh(user)
    assert user.onboarding_completed_at is None


def test_new_registration_requires_onboarding_until_backend_completion(
    client: TestClient, db_session: Session, monkeypatch: pytest.MonkeyPatch
):
    codes: list[str] = []
    monkeypatch.setattr(
        "app.api.auth.send_account_verification",
        lambda *, recipient, code, expires_minutes: codes.append(code),
    )
    account = {
        "username": "new_onboarding_account",
        "email": "new-onboarding@example.com",
        "password": "ValidPass1!",
    }
    assert client.post("/api/auth/register", json=account).status_code == 200
    user = db_session.query(User).filter_by(email=account["email"]).one()
    assert user.onboarding_required is True
    assert user.onboarding_completed_at is None
    verified = client.post(
        "/api/auth/verify-email-code",
        json={"email": account["email"], "code": codes[-1]},
    )
    assert verified.status_code == 200
    headers = {"Authorization": f"Bearer {verified.json()['access_token']}"}
    me = client.get("/api/users/me", headers=headers)
    assert me.status_code == 200
    assert me.json()["onboarding_required"] is True
    assert client.get("/api/users/me/workspaces", headers=headers).status_code == 403

    draft = client.put(
        "/api/users/me/onboarding", headers=headers, json=_payload()
    )
    assert draft.status_code == 200
    assert draft.json()["onboarding_required"] is True
    assert client.get("/api/users/me/workspaces", headers=headers).status_code == 403

    completed = client.put(
        "/api/users/me/onboarding",
        headers=headers,
        json=_payload(complete=True),
    )
    assert completed.status_code == 200
    assert completed.json()["onboarding_required"] is False
    assert client.get("/api/users/me/workspaces", headers=headers).status_code == 200
    db_session.refresh(user)
    assert user.onboarding_required is False
    assert user.onboarding_completed_at is not None


def test_incomplete_user_cannot_bypass_onboarding_through_api_state(
    client: TestClient, onboarding_user: dict
):
    token = _token(client, onboarding_user["payload"]["email"])
    headers = {"Authorization": f"Bearer {token}"}

    # The profile API remains available for the frontend gate, but protected
    # application data is decided from the persisted server-side flag.
    assert client.get("/api/users/me", headers=headers).json()["onboarding_required"] is True
    assert client.get("/api/users/me/workspaces", headers=headers).status_code == 403
    # Extra client fields cannot turn the server-side requirement off.
    profile = client.patch(
        "/api/users/me",
        headers=headers,
        json={"first_name": "Alicia", "last_name": "Example", "onboarding_required": False},
    )
    assert profile.status_code == 403
    assert client.get("/api/users/me/workspaces", headers=headers).status_code == 403
