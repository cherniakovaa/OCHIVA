from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.models.user import User


def test_auth_001_successful_user_registration(
    client: TestClient,
    db_session: Session,
):
    payload = {
        "username": "new_auth_user",
        "email": "new-auth@example.com",
        "password": "ValidPass1!",
    }

    response = client.post("/api/auth/register", json=payload)

    assert response.status_code == 200
    assert response.json()["email"] == payload["email"]
    assert db_session.query(User).filter_by(email=payload["email"]).count() == 1


def test_auth_002_duplicate_email_registration(
    client: TestClient,
    db_session: Session,
):
    first_payload = {
        "username": "first_auth_user",
        "email": "duplicate@example.com",
        "password": "ValidPass1!",
    }
    second_payload = {
        "username": "second_auth_user",
        "email": first_payload["email"],
        "password": "AnotherPass1!",
    }

    first_response = client.post("/api/auth/register", json=first_payload)
    second_response = client.post("/api/auth/register", json=second_payload)

    assert first_response.status_code == 200
    assert second_response.status_code == 409
    assert second_response.json()["detail"] == "Email already registered"
    assert db_session.query(User).filter_by(email=first_payload["email"]).count() == 1


def test_auth_003_successful_login(
    client: TestClient,
    registered_user: dict,
):
    payload = registered_user["payload"]

    response = client.post(
        "/api/auth/login",
        json={"identifier": payload["email"], "password": payload["password"]},
    )

    assert response.status_code == 200
    assert response.json()["token_type"] == "bearer"
    assert response.json()["access_token"]


def test_auth_004_login_with_invalid_password(
    client: TestClient,
    registered_user: dict,
):
    payload = registered_user["payload"]

    response = client.post(
        "/api/auth/login",
        json={"identifier": payload["email"], "password": "WrongPass1!"},
    )

    assert response.status_code == 401
    assert response.json()["detail"] == "Invalid email or username or password"


def test_auth_005_unauthorized_access(client: TestClient):
    response = client.get("/api/users/me")

    assert response.status_code == 401
