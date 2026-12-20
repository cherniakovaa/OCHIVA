import asyncio
from urllib.parse import urlsplit

from fastapi import APIRouter, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.security import HTTPAuthorizationCredentials
from starlette.concurrency import run_in_threadpool

from app.api.dependencies import get_authenticated_user, get_current_user
from app.api.tasks import get_authorized_task
from app.core.config import settings
from app.core.task_comment_events import subscribe_to_task_comments
from app.db.session import SessionLocal


router = APIRouter()


def authorize_subscription(project_id: int, task_id: int, token: str) -> None:
    with SessionLocal() as db:
        credentials = HTTPAuthorizationCredentials(scheme="Bearer", credentials=token)
        user = get_current_user(get_authenticated_user(credentials, db))
        get_authorized_task(project_id, task_id, user, db)


@router.websocket("/api/projects/{project_id}/tasks/{task_id}/comments/live")
async def watch_task_comments(socket: WebSocket, project_id: int, task_id: int) -> None:
    frontend = urlsplit(settings.frontend_url)
    if socket.headers.get("origin") != f"{frontend.scheme}://{frontend.netloc}":
        await socket.close(code=1008)
        return

    await socket.accept()
    try:
        # Send the existing access token in the first frame, away from request URLs and logs.
        message = await asyncio.wait_for(socket.receive(), timeout=5)
        if message["type"] == "websocket.disconnect":
            return
        token = message.get("text")
        if not token or len(token) > 4096:
            await socket.close(code=1008)
            return
        await run_in_threadpool(authorize_subscription, project_id, task_id, token)

        with subscribe_to_task_comments(task_id) as pending:
            await socket.send_text("ready")
            disconnected = asyncio.create_task(socket.receive())
            changed = asyncio.create_task(pending.get())
            try:
                while True:
                    done, _ = await asyncio.wait(
                        (disconnected, changed), timeout=60, return_when=asyncio.FIRST_COMPLETED,
                    )
                    if disconnected in done:
                        if disconnected.result()["type"] != "websocket.disconnect":
                            await socket.close(code=1008)
                        return
                    # Check again before each event and periodically for idle subscriptions.
                    await run_in_threadpool(authorize_subscription, project_id, task_id, token)
                    if changed in done:
                        await socket.send_text("comments_changed")
                        changed = asyncio.create_task(pending.get())
            finally:
                disconnected.cancel()
                changed.cancel()
                await asyncio.gather(disconnected, changed, return_exceptions=True)
    except (HTTPException, TimeoutError):
        await socket.close(code=1008)
    except WebSocketDisconnect:
        pass
