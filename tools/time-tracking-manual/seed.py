"""Seed the local manual-testing database without calling registration or SMTP."""

import sys
from datetime import datetime, timedelta, timezone
from uuid import uuid4

from sqlalchemy import select, text

from app.core.config import settings
from app.core.security import hash_password
from app.db.session import SessionLocal, engine
from app.models.personal_task import PersonalTask
from app.models.project import Project
from app.models.project_member import ProjectMember
from app.models.task import Task
from app.models.time_tracking import TimeEntry, TimeEntryRevision, WorkSession
from app.models.user import User
from app.models.workspace import Workspace
from app.models.workspace_member import WorkspaceMember
from app.schemas.time_tracking import EntryResponse


DATABASE = "ochiva_time_tracking_manual"
USERS = {
    "Admin": ("time_admin", "Admin"),
    "PM": ("time_pm", "Manager"),
    "Employee": ("time_employee", "Engineer"),
    "Tester": ("time_tester", "Tester"),
}
TEST_PASSWORD = "LocalTimeTest1!"


def verify_database(require_revision: bool) -> None:
    url = settings.get_database_url()
    if (url.host, url.port, url.database, url.username) != ("db", 5432, DATABASE, "ochiva_test"):
        raise RuntimeError("Unexpected database destination.")
    if settings.attachment_cleanup_enabled or settings.smtp_host:
        raise RuntimeError("The test backend must use its isolated settings.")
    with engine.connect() as connection:
        destination = connection.execute(text(
            "select current_database(), current_user, current_setting('server_version')"
        )).one()
        if destination[0] != DATABASE or destination[1] != "ochiva_test" or not destination[2].startswith("16."):
            raise RuntimeError("Unexpected PostgreSQL identity.")
        if require_revision and connection.scalar(text("select version_num from alembic_version")) != "e94f3a7c2d10":
            raise RuntimeError("Time tracking migration is missing.")
        print(f"Verified {DATABASE} on PostgreSQL {destination[2].split()[0]}.")


def seed_history(db, user, task=None, project=None, personal=None):
    now = datetime.now(timezone.utc)
    start = (now - timedelta(days=2)).replace(hour=9, minute=0, second=0, microsecond=0)
    session = WorkSession(
        user_id=user.id, start_key=str(uuid4()), started_at=start,
        ended_at=start + timedelta(minutes=80), status="completed", version=4,
    )
    db.add(session)
    db.flush()
    for offset, duration, entry_type, tracked in (
        (0, 30, "work", False), (30, 10, "break", False), (40, 40, "work", True),
    ):
        context = {}
        if tracked and project is not None:
            context = {
                "workspace_id": project.workspace_id, "project_id": project.id,
                "task_id": task.id, "context_label": task.title,
            }
        db.add(TimeEntry(
            user_id=user.id, work_session_id=session.id, source="timer", entry_type=entry_type,
            started_at=start + timedelta(minutes=offset), ended_at=start + timedelta(minutes=offset + duration),
            context_kind="project_task" if context else "unassigned", **context,
        ))

    manual = TimeEntry(
        user_id=user.id, workspace_id=personal.workspace_id, personal_task_id=personal.id,
        context_kind="personal_task", context_label=personal.title, source="manual", entry_type="work",
        request_key=str(uuid4()), started_at=start + timedelta(hours=4),
        ended_at=start + timedelta(hours=4, minutes=20), description="QA seed: original manual entry",
    )
    db.add(manual)
    db.flush()
    before = EntryResponse.model_validate(manual).model_dump(mode="json")
    manual.ended_at += timedelta(minutes=5)
    manual.description = "QA seed: corrected manual entry"
    manual.version += 1
    db.add(TimeEntryRevision(
        time_entry_id=manual.id, changed_by=user.id, action="correct", previous_values=before,
        new_values=EntryResponse.model_validate(manual).model_dump(mode="json"),
        reason="QA seed: add the final five minutes.",
    ))


def seed() -> None:
    with SessionLocal.begin() as db:
        existing = set(db.scalars(select(User.username).where(
            User.username.in_([username for username, _ in USERS.values()])
        )))
        if existing:
            if len(existing) != len(USERS):
                raise RuntimeError("Only some manual test users exist. Existing data was preserved.")
            if db.scalar(select(Workspace.id).where(Workspace.name == "Atlas QA")) is None:
                raise RuntimeError("The manual test dataset is incomplete. Existing data was preserved.")
            print("Manual test dataset already exists; preserved current test entries.")
            return

        actors = {}
        for role, (username, last_name) in USERS.items():
            # Local QA accounts bypass onboarding without claiming a completion timestamp.
            actors[role] = User(
                username=username, email=f"{username}@example.com", first_name="QA", last_name=last_name,
                password_hash=hash_password(TEST_PASSWORD), email_verification_required=True, onboarding_required=False,
                email_verified_at=datetime.now(timezone.utc).replace(tzinfo=None),
            )
        db.add_all(actors.values())
        db.flush()
        admin_id = actors["Admin"].id
        atlas = Workspace(name="Atlas QA", created_by=admin_id)
        northstar = Workspace(name="Northstar QA", created_by=admin_id)
        db.add_all([atlas, northstar])
        db.flush()

        for workspace, roles in ((atlas, tuple(USERS)), (northstar, ("Admin", "Employee"))):
            for role in roles:
                qualifications = {"Employee": "Software Developer", "Tester": "Manual QA Tester"}
                db.add(WorkspaceMember(
                    workspace_id=workspace.id, user_id=actors[role].id, role=role,
                    qualification=qualifications.get(role),
                ))
        project_specs = [
            (atlas, "Atlas Delivery", "PM", ("Admin", "PM", "Employee", "Tester"), False),
            (atlas, "Atlas Internal", "PM", ("Admin", "PM"), False),
            (northstar, "Northstar Platform", "Admin", ("Admin", "Employee"), False),
            (northstar, "Northstar Archive", "Admin", ("Admin", "Employee"), True),
        ]
        projects = {}
        for workspace, name, head, roles, archived in project_specs:
            project = Project(name=name, workspace_id=workspace.id, created_by=admin_id, archived=archived)
            db.add(project)
            db.flush()
            projects[name] = project
            for role in roles:
                db.add(ProjectMember(
                    project_id=project.id, user_id=actors[role].id, role=role if role != "Admin" else "Employee",
                    is_project_head=role == head,
                ))
        db.flush()

        task_specs = [
            ("Atlas Delivery", "Implement sign-in", "Employee", "In Progress"),
            ("Atlas Delivery", "Test checkout flow", "Tester", "In Testing"),
            ("Atlas Delivery", "Plan release", "PM", "New"),
            ("Atlas Internal", "Review infrastructure", "Admin", "New"),
            ("Atlas Internal", "Review internal access", "PM", "New"),
            ("Northstar Platform", "Build activity export", "Employee", "New"),
            ("Northstar Platform", "Review deployment notes", "Admin", "In Progress"),
            ("Northstar Archive", "Legacy import (archived project)", "Employee", "Done"),
        ]
        task_by_role = {}
        for name, title, role, status in task_specs:
            project = projects[name]
            task = Task(
                project_id=project.id, title=title, created_by=admin_id, status=status,
                due_date=datetime.now(timezone.utc).date() + timedelta(days=7),
            )
            task.set_assignees([actors[role].id])
            db.add(task)
            task_by_role.setdefault(role, (task, project))

        personal_tasks = {}
        for role in USERS:
            task = PersonalTask(workspace_id=atlas.id, owner_id=actors[role].id, title=f"Private {role} notes")
            db.add(task)
            personal_tasks[role] = task
        db.add(PersonalTask(
            workspace_id=northstar.id, owner_id=actors["Employee"].id, title="Private Northstar checklist",
        ))
        db.flush()
        for role, user in actors.items():
            task, project = task_by_role[role]
            seed_history(db, user, task, project, personal_tasks[role])
    print("Seeded four accounts, two Workspaces, four projects, eight project tasks and sample corrections.")


if __name__ == "__main__":
    verify_only = "--verify" in sys.argv
    verify_database(require_revision=not verify_only)
    if not verify_only:
        seed()
