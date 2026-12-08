"""Time tracking tests against an explicitly provisioned disposable PostgreSQL database."""

import os
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path
from uuid import uuid4

import pytest
from alembic.config import Config
from alembic.script import ScriptDirectory
from fastapi.testclient import TestClient
from sqlalchemy import select, text
from sqlalchemy.exc import IntegrityError

from app.core.config import settings
from app.core.jwt import create_access_token
from app.db.session import SessionLocal, engine
from app.main import app
from app.models.personal_task import PersonalTask
from app.models.project import Project
from app.models.project_member import ProjectMember
from app.models.task import Task
from app.models.time_tracking import WorkSession
from app.models.user import User
from app.models.workspace import Workspace
from app.models.workspace_member import WorkspaceMember


ROOT = "/api/time-tracking"
UTC = timezone.utc
BASE_TIME = datetime(2026, 10, 25, 8, tzinfo=UTC)


def headers(user_id):
    return {"Authorization": f"Bearer {create_access_token(user_id)}"}


def change(client, action, state, auth, **extra):
    return client.post(f"{ROOT}/{action}", headers=auth, json={
        "session_id": state["session_id"], "version": state["version"], **extra,
    })


@pytest.fixture
def actors():
    if os.getenv("OCHIVA_TIME_TRACKING_TEST") != "1":
        pytest.skip("Explicit disposable PostgreSQL opt-in required.")
    url = settings.get_database_url()
    assert url.drivername == "postgresql+psycopg"
    assert url.host == "127.0.0.1" and url.database == "ochiva_time_tracking_test"
    assert url.username == "ochiva_test" and url.port is not None
    assert not settings.attachment_cleanup_enabled
    with engine.connect() as connection:
        assert connection.scalar(text("select current_database()")) == url.database
        assert connection.scalar(text("select version()")).startswith("PostgreSQL 16.")
        alembic_config = Config()
        alembic_config.set_main_option("script_location", str(Path(__file__).resolve().parents[1] / "alembic"))
        assert connection.scalar(text("select version_num from alembic_version")) == ScriptDirectory.from_config(alembic_config).get_current_head()

    with SessionLocal.begin() as db:
        marker = uuid4().hex[:12]
        users = {}
        for role in ("Admin", "PM", "Employee", "Tester", "Outsider"):
            username = f"{role.lower()}_{marker}"
            # These synthetic actors are legacy-exempt so this suite isolates Time Tracking behavior.
            user = User(username=username, email=f"{username}@example.com", password_hash="synthetic", onboarding_required=False)
            db.add(user)
            users[role] = user
        db.flush()
        workspace = Workspace(name="Testing A", created_by=users["Admin"].id)
        other = Workspace(name="Testing B", created_by=users["Employee"].id)
        db.add_all([workspace, other])
        db.flush()
        for role in ("Admin", "PM", "Employee", "Tester"):
            db.add(WorkspaceMember(workspace_id=workspace.id, user_id=users[role].id, role=role))
        db.add(WorkspaceMember(workspace_id=other.id, user_id=users["Employee"].id, role="Admin"))
        project = Project(name="Time Tracking", workspace_id=workspace.id, created_by=users["Admin"].id)
        db.add(project)
        db.flush()
        for role in ("Admin", "PM", "Employee"):
            db.add(ProjectMember(
                project_id=project.id, user_id=users[role].id, role="PM" if role == "PM" else "Employee",
                is_project_head=role == "PM",
            ))
        task = Task(title="Project work", project_id=project.id, created_by=users["PM"].id)
        personal = PersonalTask(title="Private work", owner_id=users["Employee"].id, workspace_id=other.id)
        db.add_all([task, personal])
        db.flush()
        ids = {role: user.id for role, user in users.items()}
        ids.update(workspace=workspace.id, other=other.id, project=project.id, task=task.id, personal=personal.id)
    return ids


def test_lifecycle_and_context_switching(actors, monkeypatch):
    clock = [BASE_TIME]
    monkeypatch.setattr("app.core.time_tracking.utc_now", lambda: clock[0])
    auth = headers(actors["Employee"])
    context = {"workspace_id": actors["workspace"], "project_id": actors["project"], "task_id": actors["task"]}
    personal = {"workspace_id": actors["other"], "personal_task_id": actors["personal"]}
    start = {"request_id": str(uuid4())}
    with TestClient(app) as client, TestClient(app) as second_device:
        result = client.post(f"{ROOT}/start", headers=auth, json=start)
        assert result.status_code == 200
        initial = result.json()
        assert client.post(f"{ROOT}/start", headers=auth, json=start).json()["session_id"] == initial["session_id"]
        assert client.post(f"{ROOT}/start", headers=auth, json={"request_id": str(uuid4())}).status_code == 409
        assert second_device.get(f"{ROOT}/current", headers=auth).json()["session_id"] == initial["session_id"]
        assert change(client, "resume", initial, auth).status_code == 409

        clock[0] += timedelta(minutes=30)
        project = change(client, "switch-context", initial, auth, context=context).json()
        assert project["working_seconds"] == 1800
        clock[0] += timedelta(hours=1)
        paused = change(client, "pause", project, auth).json()
        assert paused["working_seconds"] == 5400
        assert change(client, "stop", project, auth).status_code == 409
        clock[0] += timedelta(minutes=5)
        switched = change(client, "switch-context", paused, auth, context=personal).json()
        assert switched["status"] == "paused" and switched["working_seconds"] == 5400
        clock[0] += timedelta(minutes=10)
        resumed = change(client, "resume", switched, auth).json()
        assert resumed["context"]["personal_task_id"] == actors["personal"]
        clock[0] += timedelta(minutes=75)
        final = change(client, "stop", resumed, auth).json()
        assert final["session_id"] == initial["session_id"] and final["working_seconds"] == 9900
        entries = client.get(f"{ROOT}/entries", headers=auth).json()
        assert [item["entry_type"] for item in entries] == ["work", "break", "break", "work", "work"]
        assert second_device.get(f"{ROOT}/current", headers=auth).json()["working_seconds"] == 9900
        assert change(client, "pause", resumed, auth).status_code == 409

        running = client.post(f"{ROOT}/start", headers=auth, json={"request_id": str(uuid4()), "context": {
            "workspace_id": actors["workspace"], "project_id": actors["project"],
        }}).json()
        assert running["context"]["task_id"] is None
        clock[0] += timedelta(minutes=1)
        paused = change(client, "pause", running, auth).json()
        clock[0] += timedelta(minutes=10)
        assert change(client, "stop", paused, auth).json()["working_seconds"] == 60


def test_manual_history_summary_dst_and_access(actors, monkeypatch):
    monkeypatch.setattr("app.core.time_tracking.utc_now", lambda: BASE_TIME)
    monkeypatch.setattr("app.api.time_tracking.utc_now", lambda: BASE_TIME)
    auth = headers(actors["Employee"])
    context = {"workspace_id": actors["other"], "personal_task_id": actors["personal"]}
    payload = {
        "request_id": str(uuid4()), "context": context, "started_at": "2026-10-24T21:30:00Z",
        "ended_at": "2026-10-25T02:30:00Z", "description": "Original",
    }
    query = {"start": "2026-10-24T21:45:00Z", "end": "2026-10-25T03:00:00Z", "timezone_name": "Europe/Warsaw"}
    with TestClient(app) as client:
        result = client.post(f"{ROOT}/entries", headers=auth, json=payload)
        assert result.status_code == 201
        entry = result.json()
        path = f"{ROOT}/entries/{entry['id']}"
        assert client.post(f"{ROOT}/entries", headers=auth, json=payload).json()["id"] == entry["id"]
        assert client.post(f"{ROOT}/entries", headers=auth, json={**payload, "request_id": str(uuid4())}).status_code == 409
        assert client.post(f"{ROOT}/entries", headers=auth, json={
            **payload, "request_id": str(uuid4()), "ended_at": payload["started_at"],
        }).status_code == 422
        assert client.post(f"{ROOT}/entries", headers=auth, json={
            **payload, "request_id": str(uuid4()), "ended_at": "2027-01-01T00:00:00Z",
        }).status_code == 422
        totals = client.get(f"{ROOT}/summary", headers=auth, params=query).json()
        assert totals["working_seconds"] == 17100
        assert [bucket["working_seconds"] for bucket in totals["buckets"]] == [900, 16200]
        for role in ("Admin", "PM", "Tester", "Outsider"):
            other = headers(actors[role])
            assert client.get(f"{path}/revisions", headers=other).status_code == 404
            assert client.get(f"{ROOT}/summary", headers=other, params={**query, "user_id": actors["Employee"]}).status_code == 403
            assert client.post(f"{path}/void", headers=other, json={"version": entry["version"]}).status_code == 404
            assert client.post(f"{ROOT}/start", headers=other, json={
                "request_id": str(uuid4()), "context": context,
            }).status_code == 404
        fixed = client.patch(path, headers=auth, json={
            **payload, "description": "Corrected", "reason": "Correction", "version": entry["version"],
        }).json()
        assert fixed["version"] == entry["version"] + 1
        with SessionLocal.begin() as db:
            db.delete(db.get(PersonalTask, actors["personal"]))
        saved = client.get(f"{ROOT}/entries", headers=auth).json()[0]
        assert saved["personal_task_id"] is None and saved["context_label"] == "Private work"
        assert client.post(f"{path}/void", headers=auth, json={"version": fixed["version"]}).status_code == 200
        revisions = client.get(f"{path}/revisions", headers=auth).json()
        assert [revision["action"] for revision in revisions] == ["void", "correct"]
        assert revisions[1]["previous_values"]["description"] == "Original"
        assert revisions[1]["new_values"]["description"] == "Corrected"
        assert client.get(f"{ROOT}/summary", headers=auth, params=query).json()["working_seconds"] == 0


def test_parallel_requests_and_database_uniqueness(actors):
    auth = headers(actors["Employee"])
    with TestClient(app) as client, ThreadPoolExecutor(max_workers=2) as pool:
        def begin(_):
            return client.post(f"{ROOT}/start", headers=auth, json={"request_id": str(uuid4())})

        responses = list(pool.map(begin, range(2)))
        assert sorted(result.status_code for result in responses) == [200, 409]
        session = next(result.json() for result in responses if result.status_code == 200)
        with pytest.raises(IntegrityError), SessionLocal.begin() as db:
            db.add(WorkSession(
                user_id=actors["Employee"], start_key=str(uuid4()), status="paused",
                started_at=datetime.now(UTC),
            ))
        with SessionLocal() as db:
            assert len(db.scalars(select(WorkSession).where(
                WorkSession.user_id == actors["Employee"], WorkSession.ended_at.is_(None),
            )).all()) == 1
        now = datetime.now(UTC)
        manual = client.post(f"{ROOT}/entries", headers=auth, json={
            "request_id": str(uuid4()), "started_at": session["started_at"], "ended_at": now.isoformat(),
        })
        assert manual.status_code == 409
        actions = list(pool.map(lambda action: change(client, action, session, auth), ("pause", "stop")))
        assert sorted(result.status_code for result in actions) == [200, 409]
        state = client.get(f"{ROOT}/current", headers=auth).json()
        if state["status"] == "paused":
            assert change(client, "stop", state, auth).status_code == 200
        new = client.post(f"{ROOT}/start", headers=auth, json={"request_id": str(uuid4())}).json()
        assert new["session_id"] != session["session_id"]
        assert change(client, "stop", session, auth).status_code == 409
        contexts = ({}, {"workspace_id": actors["workspace"], "project_id": actors["project"]})
        switches = list(pool.map(lambda context: change(client, "switch-context", new, auth, context=context),
                                 reversed(contexts)))
        # A no-op switch may complete before the change, but it never increments a version or creates an interval.
        assert all(result.status_code in (200, 409) for result in switches)
        assert client.get(f"{ROOT}/current", headers=auth).json()["version"] == new["version"] + 1


def test_project_reporting_and_retention(actors):
    auth = headers(actors["Employee"])
    context = {"workspace_id": actors["workspace"], "project_id": actors["project"], "task_id": actors["task"]}
    payload = {
        "request_id": str(uuid4()), "context": context,
        "started_at": "2026-01-03T08:00:00Z", "ended_at": "2026-01-03T09:00:00Z",
    }
    query = {"start": "2026-01-03T00:00:00Z", "end": "2026-01-04T00:00:00Z"}
    with TestClient(app) as client:
        assert client.post(f"{ROOT}/entries", headers=auth, json={
            **payload, "context": {**context, "workspace_id": actors["other"]},
        }).status_code == 404
        assert client.post(f"{ROOT}/entries", headers=auth, json={
            **payload, "context": {**context, "personal_task_id": actors["personal"]},
        }).status_code == 422
        assert client.post(f"{ROOT}/entries", headers=headers(actors["Tester"]), json=payload).status_code == 404
        saved = client.post(f"{ROOT}/entries", headers=auth, json=payload)
        assert saved.status_code == 201
        team = {**query, "scope": "team", "workspace_id": actors["workspace"], "project_id": actors["project"]}
        assert client.get(f"{ROOT}/summary", headers=headers(actors["PM"]), params=team).json()["working_seconds"] == 3600
        assert client.get(f"{ROOT}/summary", headers=auth, params=team).status_code == 403
        with SessionLocal.begin() as db:
            db.get(Project, actors["project"]).archived = True
        assert client.get(f"{ROOT}/summary", headers=headers(actors["Admin"]), params=team).json()["working_seconds"] == 3600
        with SessionLocal.begin() as db:
            db.delete(db.get(Project, actors["project"]))
            db.delete(db.scalar(select(WorkspaceMember).where(
                WorkspaceMember.workspace_id == actors["workspace"], WorkspaceMember.user_id == actors["Employee"],
            )))
        entry = client.get(f"{ROOT}/entries", headers=auth).json()[0]
        assert entry["id"] == saved.json()["id"] and entry["context_label"] == "Project work"
        assert entry["task_id"] is None and entry["project_id"] is None
        assert client.get(f"{ROOT}/summary", headers=auth, params=query).json()["working_seconds"] == 3600
        assert client.get(f"{ROOT}/summary", headers=auth, params={
            **query, "workspace_id": actors["workspace"],
        }).status_code == 404


def test_existing_tasks_and_my_work_remain_independent_of_timer(actors):
    employee = headers(actors["Employee"])
    project_path = f"/api/projects/{actors['project']}"
    workspace_path = f"/api/workspaces/{actors['workspace']}"
    with TestClient(app) as client:
        assert client.get(project_path, headers=employee).status_code == 200
        assert client.get(project_path, headers=headers(actors["Tester"])).status_code == 404
        task = client.post(f"{project_path}/tasks", headers=headers(actors["PM"]), json={
            "title": "Regression task", "assignee_ids": [actors["Employee"]],
        })
        assert task.status_code == 201
        personal = client.post(f"{workspace_path}/personal-tasks", headers=employee, json={
            "title": "Regression personal task",
        })
        assert personal.status_code == 201
        running = client.post(f"{ROOT}/start", headers=employee, json={
            "request_id": str(uuid4()), "context": {
                "workspace_id": actors["workspace"], "project_id": actors["project"], "task_id": task.json()["id"],
            },
        })
        assert running.status_code == 200
        assert change(client, "stop", running.json(), employee).status_code == 200
        project_task = client.get(f"{project_path}/tasks/{task.json()['id']}", headers=employee)
        assert project_task.status_code == 200 and project_task.json()["status"] == "New"
        work = client.get(f"{workspace_path}/work/my", headers=employee).json()
        assert work["project_tasks"] == []
        assert any(row["id"] == personal.json()["id"] for row in work["personal_tasks"])
