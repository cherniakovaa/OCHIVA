from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text

from app.db.session import engine
from app.api.auth import router as auth_router
from app.api.calendar import router as calendar_router
from app.api.users import router as users_router
from app.api.workspace_users import router as workspace_users_router
from app.api.projects import router as projects_router
from app.api.tasks import router as tasks_router
from app.api.workspaces import router as workspaces_router


app = FastAPI()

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
app.include_router(workspaces_router)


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
