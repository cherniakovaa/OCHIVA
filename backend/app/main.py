from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text

from app.core.attachment_cleanup_scheduler import start_attachment_cleanup_scheduler
from app.core.config import settings
from app.db.session import engine
from app.api.auth import router as auth_router
from app.api.calendar import router as calendar_router
from app.api.users import router as users_router
from app.api.workspace_users import router as workspace_users_router
from app.api.projects import router as projects_router
from app.api.tasks import router as tasks_router
from app.api.task_comment_socket import router as task_comment_socket_router
from app.api.testing_queue import router as testing_queue_router
from app.api.testing_sessions import router as testing_sessions_router
from app.api.tester_checklists import router as tester_checklists_router
from app.api.task_attachments import router as task_attachments_router
from app.api.personal_tasks import router as personal_tasks_router
from app.api.pm_work import router as pm_work_router
from app.api.workspaces import router as workspaces_router
from app.api.time_tracking import router as time_tracking_router


@asynccontextmanager
async def attachment_lifespan(app: FastAPI):
    if not settings.attachment_cleanup_enabled:
        yield
        return

    stop_event, thread = start_attachment_cleanup_scheduler()
    try:
        yield
    finally:
        stop_event.set()
        thread.join(timeout=5)


app = FastAPI(lifespan=attachment_lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth_router)
app.include_router(calendar_router)
app.include_router(users_router)
app.include_router(workspace_users_router)
app.include_router(projects_router)
app.include_router(tasks_router)
app.include_router(task_comment_socket_router)
app.include_router(testing_queue_router)
app.include_router(testing_sessions_router)
app.include_router(tester_checklists_router)
app.include_router(task_attachments_router)
app.include_router(personal_tasks_router)
app.include_router(pm_work_router)
app.include_router(workspaces_router)
app.include_router(time_tracking_router)


@app.get("/health")
def health_check():
    try:
        with engine.connect() as connection:
            connection.execute(text("SELECT 1"))

        return {"status": "ok"}

    except Exception:
        raise HTTPException(
            status_code=503,
            detail="Database unavailable",
        )
