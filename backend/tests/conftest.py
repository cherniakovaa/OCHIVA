import os
import sys
from threading import Event, Thread
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.db.base import Base
from app.db.session import get_db
from app.main import app
from app.models.user import User
from app.models.workspace import Workspace
from app.models.workspace_member import WorkspaceMember


TEST_DATABASE_URL = os.environ.get("OCHIVA_TEST_DATABASE_URL", "sqlite://")

if TEST_DATABASE_URL.startswith("sqlite"):
    test_engine = create_engine(
        TEST_DATABASE_URL,
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
else:
    test_engine = create_engine(TEST_DATABASE_URL)
TestingSessionLocal = sessionmaker(
    bind=test_engine,
    autoflush=False,
    autocommit=False,
)


@pytest.fixture
def db_session() -> Session:
    Base.metadata.drop_all(bind=test_engine)
    Base.metadata.create_all(bind=test_engine)

    session = TestingSessionLocal()
    try:
        yield session
    finally:
        session.close()


@pytest.fixture
def client(db_session: Session, monkeypatch: pytest.MonkeyPatch):
    def override_get_db():
        yield db_session

    def idle_cleanup_scheduler():
        stop_event = Event()
        thread = Thread(target=stop_event.wait, daemon=True)
        thread.start()
        return stop_event, thread

    monkeypatch.setattr("app.main.start_attachment_cleanup_scheduler", idle_cleanup_scheduler)
    monkeypatch.setattr("app.api.auth.send_account_verification", lambda **kwargs: None)
    app.dependency_overrides[get_db] = override_get_db

    with TestClient(app) as test_client:
        yield test_client

    app.dependency_overrides.clear()


@pytest.fixture
def registered_user(client: TestClient, db_session: Session, monkeypatch: pytest.MonkeyPatch) -> dict:
    sent_verification_codes: list[tuple[str, str]] = []
    monkeypatch.setattr(
        "app.api.auth.send_account_verification",
        lambda *, recipient, code, expires_minutes: sent_verification_codes.append((recipient, code)),
    )

    def verify_account(email: str) -> None:
        code = next(code for recipient, code in reversed(sent_verification_codes) if recipient == email)
        response = client.post("/api/auth/verify-email-code", json={"email": email, "code": code})
        assert response.status_code == 200
        # Auxiliary accounts created by existing API tests represent legacy
        # users unless a test explicitly opts into onboarding below.
        verified_user = db_session.query(User).filter_by(email=email).one()
        verified_user.onboarding_required = False
        db_session.commit()

    payload = {
        "username": "auth_test_user",
        "email": "auth-test@example.com",
        "password": "ValidPass1!",
    }
    response = client.post("/api/auth/register", json=payload)
    assert response.status_code == 200
    verify_account(payload["email"])

    db_session.expire_all()
    user = db_session.query(User).filter_by(email=payload["email"]).one()
    # Existing tests that exercise the application API use this account as a
    # legacy user: exempt without inventing a historical completion timestamp.
    user.onboarding_required = False
    db_session.commit()
    db_session.refresh(user)

    return {"payload": payload, "user": user, "verify_account": verify_account}


@pytest.fixture
def onboarding_user(registered_user: dict, db_session: Session) -> dict:
    """A newly registered, verified account still completing onboarding."""
    user = registered_user["user"]
    user.onboarding_required = True
    user.onboarding_completed_at = None
    db_session.commit()
    db_session.refresh(user)
    return registered_user
