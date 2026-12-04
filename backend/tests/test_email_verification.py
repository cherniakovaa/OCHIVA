from datetime import datetime, timedelta
import re

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.core.email import EmailNotConfiguredError
from app.core.email_tokens import TOKEN_PURPOSE_CHANGE, TOKEN_PURPOSE_VERIFY
from app.core.jwt import create_access_token
from app.models.email_token import EmailToken
from app.models.user import User


def _login(client: TestClient, identifier: str, password: str = "ValidPass1!") -> str:
    response = client.post("/api/auth/login", json={"identifier": identifier, "password": password})
    assert response.status_code == 200
    return response.json()["access_token"]


def _mock_registration_email(monkeypatch):
    sent: list[tuple[str, str]] = []
    monkeypatch.setattr(
        "app.api.auth.send_account_verification",
        lambda *, recipient, code, expires_minutes: sent.append((recipient, code)),
    )
    return sent


def test_registration_verifies_a_six_digit_code_once(
    client: TestClient,
    db_session: Session,
    monkeypatch,
):
    monkeypatch.setattr("app.core.email_tokens.secrets.randbelow", lambda _limit: 24681)
    sent = _mock_registration_email(monkeypatch)
    response = client.post("/api/auth/register", json={
        "username": "verify_new",
        "email": "verify-new@example.com",
        "password": "ValidPass1!",
    })
    assert response.status_code == 200
    assert response.json()["verification_required"] is True
    assert response.json()["email_sent"] is True
    assert "access_token" not in response.json()
    user = db_session.query(User).filter_by(email="verify-new@example.com").one()
    record = db_session.query(EmailToken).filter_by(user_id=user.id, purpose=TOKEN_PURPOSE_VERIFY).one()
    assert sent == [(user.email, "024681")]
    assert re.fullmatch(r"\d{6}", sent[0][1])
    assert record.token_hash != sent[0][1]
    assert record.expires_at - record.created_at == timedelta(minutes=10)
    assert record.attempt_count == 0

    issued_token = create_access_token(user.id)
    denied = client.get("/api/users/me", headers={"Authorization": f"Bearer {issued_token}"})
    assert denied.status_code == 403
    assert client.post("/api/auth/login", json={"identifier": user.email, "password": "ValidPass1!"}).status_code == 403
    invalid = client.post("/api/auth/verify-email-code", json={"email": user.email, "code": "000000"})
    assert invalid.status_code == 400
    assert "access_token" not in invalid.json()
    db_session.refresh(record)
    assert record.attempt_count == 1
    verified = client.post("/api/auth/verify-email-code", json={"email": user.email, "code": "024681"})
    assert verified.status_code == 200
    assert verified.json()["token_type"] == "bearer"
    headers = {"Authorization": f"Bearer {verified.json()['access_token']}"}
    db_session.refresh(user)
    assert user.email_verified_at is not None
    assert user.last_login_at == user.email_verified_at
    me = client.get("/api/users/me", headers=headers)
    assert me.status_code == 200
    assert me.json()["id"] == user.id
    workspaces = client.get("/api/users/me/workspaces", headers=headers)
    assert workspaces.status_code == 200
    assert workspaces.json()[0]["workspace"]["created_by"] == user.id
    repeated = client.post("/api/auth/verify-email-code", json={"email": user.email, "code": "024681"})
    assert repeated.status_code == 400
    assert "access_token" not in repeated.json()


def test_registration_code_attempt_limit_expiry_and_resend_cooldown(
    client: TestClient,
    db_session: Session,
    monkeypatch,
):
    monkeypatch.setattr("app.core.email_tokens.secrets.randbelow", lambda _limit: 123456)
    sent = _mock_registration_email(monkeypatch)
    client.post("/api/auth/register", json={
        "username": "limited_user",
        "email": "limited@example.com",
        "password": "ValidPass1!",
    })
    record = db_session.query(EmailToken).one()
    assert len(sent) == 1
    assert client.post("/api/auth/resend-verification", json={"email": "limited@example.com"}).status_code == 202
    assert len(sent) == 1

    for _ in range(4):
        assert client.post("/api/auth/verify-email-code", json={"email": "limited@example.com", "code": "999999"}).status_code == 400
    fifth_wrong = client.post("/api/auth/verify-email-code", json={"email": "limited@example.com", "code": "999999"})
    assert fifth_wrong.status_code == 429
    blocked = client.post("/api/auth/verify-email-code", json={"email": "limited@example.com", "code": "123456"})
    assert blocked.status_code == 429
    db_session.refresh(record)
    assert record.attempt_count == 5
    assert record.used_at is not None

    record.last_sent_at = datetime.utcnow() - timedelta(seconds=61)
    db_session.commit()
    resent = client.post("/api/auth/resend-verification", json={"email": "limited@example.com"})
    unknown = client.post("/api/auth/resend-verification", json={"email": "nobody@example.com"})
    assert resent.status_code == unknown.status_code == 202
    assert resent.json() == unknown.json()
    assert len(sent) == 2
    assert sent[-1][1] == "123456"
    assert client.post("/api/auth/verify-email-code", json={"email": "limited@example.com", "code": "123456"}).status_code == 200

    expiring_user = client.post("/api/auth/register", json={
        "username": "expired_user",
        "email": "expired-code@example.com",
        "password": "ValidPass1!",
    })
    assert expiring_user.status_code == 200
    expired_record = db_session.query(EmailToken).filter(EmailToken.user_id != record.user_id).one()
    expired_record.expires_at = datetime.utcnow() - timedelta(seconds=1)
    db_session.commit()
    expired = client.post("/api/auth/verify-email-code", json={"email": "expired-code@example.com", "code": "123456"})
    assert expired.status_code == 410


def test_registration_keeps_account_and_reports_delivery_failure(client: TestClient, monkeypatch):
    def fail_delivery(**_kwargs):
        raise EmailNotConfiguredError("do not expose this detail")

    monkeypatch.setattr("app.api.auth.send_account_verification", fail_delivery)
    response = client.post("/api/auth/register", json={
        "username": "no_mail_user",
        "email": "no-mail@example.com",
        "password": "ValidPass1!",
    })
    assert response.status_code == 200
    assert response.json()["email_sent"] is False
    assert "do not expose" not in response.text


def test_email_change_persists_after_authenticated_code_confirmation(
    client: TestClient,
    registered_user: dict,
    db_session: Session,
    monkeypatch,
):
    generated_codes = iter((24681, 24681, 13579))
    monkeypatch.setattr("app.core.email_tokens.secrets.randbelow", lambda _limit: next(generated_codes))
    sent: list[tuple[str, str]] = []
    monkeypatch.setattr(
        "app.api.users.send_email_change_confirmation",
        lambda *, recipient, code, expires_minutes: sent.append((recipient, code)),
    )
    user: User = registered_user["user"]
    access_token = _login(client, user.email)
    headers = {"Authorization": f"Bearer {access_token}"}

    bad_password = client.post("/api/users/me/email-change/request", headers=headers, json={
        "email": "updated@example.com",
        "current_password": "WrongPass1!",
    })
    assert bad_password.status_code == 400

    requested = client.post("/api/users/me/email-change/request", headers=headers, json={
        "email": "updated@example.com",
        "current_password": registered_user["payload"]["password"],
    })
    assert requested.status_code == 202
    assert requested.json()["resend_after_seconds"] == 60
    assert user.email == "auth-test@example.com"
    assert sent == [("updated@example.com", "024681")]
    assert client.post("/api/auth/login", json={"identifier": "updated@example.com", "password": "ValidPass1!"}).status_code == 401
    pending = client.get("/api/users/me/email-change/pending", headers=headers)
    assert pending.json()["pending_email"] == "updated@example.com"

    wrong = client.post("/api/users/me/email-change/confirm-code", headers=headers, json={"code": "999999"})
    assert wrong.status_code == 400
    db_session.refresh(user)
    assert user.email == "auth-test@example.com"

    too_soon = client.post("/api/users/me/email-change/resend-code", headers=headers)
    assert too_soon.status_code == 429
    pending = client.get("/api/users/me/email-change/pending", headers=headers)
    assert 0 < pending.json()["resend_after_seconds"] <= 60
    record = db_session.query(EmailToken).filter_by(user_id=user.id, purpose=TOKEN_PURPOSE_CHANGE).one()
    record.last_sent_at = datetime.utcnow() - timedelta(seconds=61)
    db_session.commit()
    resent = client.post("/api/users/me/email-change/resend-code", headers=headers)
    assert resent.status_code == 202
    assert resent.json()["resend_after_seconds"] == 60
    assert sent[-1] == ("updated@example.com", "013579")
    old_code = client.post("/api/users/me/email-change/confirm-code", headers=headers, json={"code": "024681"})
    assert old_code.status_code == 400

    confirmed = client.post("/api/users/me/email-change/confirm-code", headers=headers, json={"code": "013579"})
    assert confirmed.status_code == 200
    assert confirmed.json()["email"] == "updated@example.com"
    db_session.refresh(user)
    assert user.email_verified_at is not None
    assert client.get("/api/users/me/email-change/pending", headers=headers).json()["pending_email"] is None
    assert client.post("/api/users/me/email-change/confirm-code", headers=headers, json={"code": "024681"}).status_code == 400
    assert client.post("/api/auth/login", json={"identifier": "auth-test@example.com", "password": "ValidPass1!"}).status_code == 401
    assert client.post("/api/auth/login", json={"identifier": "updated@example.com", "password": "ValidPass1!"}).status_code == 200


def test_expired_email_change_can_be_cancelled_or_reused_after_expiry(
    client: TestClient,
    registered_user: dict,
    db_session: Session,
    monkeypatch,
):
    sent: list[tuple[str, str]] = []
    monkeypatch.setattr(
        "app.api.users.send_email_change_confirmation",
        lambda *, recipient, code, expires_minutes: sent.append((recipient, code)),
    )
    user: User = registered_user["user"]
    access_token = _login(client, user.email)
    headers = {"Authorization": f"Bearer {access_token}"}
    request = client.post("/api/users/me/email-change/request", headers=headers, json={
        "email": "expired-change@example.com",
        "current_password": registered_user["payload"]["password"],
    })
    assert request.status_code == 202
    record = db_session.query(EmailToken).filter_by(user_id=user.id, purpose=TOKEN_PURPOSE_CHANGE).one()
    record.expires_at = datetime.utcnow() - timedelta(seconds=1)
    db_session.commit()
    expired = client.post("/api/users/me/email-change/confirm-code", headers=headers, json={"code": sent[0][1]})
    assert expired.status_code == 410
    db_session.refresh(user)
    assert user.email == "auth-test@example.com"
    record.last_sent_at = datetime.utcnow() - timedelta(seconds=61)
    db_session.commit()

    new_request = client.post("/api/users/me/email-change/request", headers=headers, json={
        "email": "expired-change@example.com",
        "current_password": registered_user["payload"]["password"],
    })
    assert new_request.status_code == 202
    assert client.post("/api/users/me/email-change/cancel", headers=headers).status_code == 204
    db_session.refresh(record)
    assert record.pending_email is None
