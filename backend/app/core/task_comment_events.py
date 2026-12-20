import asyncio
from collections.abc import Iterator
from contextlib import contextmanager
from threading import Lock


# The Compose backend runs a single Uvicorn process. Keep only a pending
# invalidation per open card, since REST always reads the committed entries.
_subscribers: dict[int, dict[asyncio.Queue[None], asyncio.AbstractEventLoop]] = {}
_lock = Lock()


@contextmanager
def subscribe_to_task_comments(task_id: int) -> Iterator[asyncio.Queue[None]]:
    pending: asyncio.Queue[None] = asyncio.Queue(maxsize=1)
    with _lock:
        _subscribers.setdefault(task_id, {})[pending] = asyncio.get_running_loop()
    try:
        yield pending
    finally:
        with _lock:
            listeners = _subscribers[task_id]
            del listeners[pending]
            if not listeners:
                del _subscribers[task_id]


def _invalidate(pending: asyncio.Queue[None]) -> None:
    if not pending.full():
        pending.put_nowait(None)


def publish_task_comment_change(task_id: int) -> None:
    with _lock:
        for pending, loop in _subscribers.get(task_id, {}).items():
            loop.call_soon_threadsafe(_invalidate, pending)
