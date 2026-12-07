from __future__ import annotations

import asyncio
import threading
from contextlib import asynccontextmanager
from typing import Any, AsyncIterator


class JobEventBus:
    """进程内轻量事件总线，用于 SSE 事件驱动推送，消除高频数据库轮询。"""

    def __init__(self) -> None:
        self._lock = threading.RLock()
        # channel -> set[(loop, queue)]
        self._subscribers: dict[str, set[tuple[asyncio.AbstractEventLoop, asyncio.Queue[Any]]]] = {}

    @asynccontextmanager
    async def subscribe(
        self, channel: str, maxsize: int = 32
    ) -> AsyncIterator[asyncio.Queue[Any]]:
        loop = asyncio.get_running_loop()
        queue: asyncio.Queue[Any] = asyncio.Queue(maxsize=maxsize)
        entry = (loop, queue)
        with self._lock:
            self._subscribers.setdefault(channel, set()).add(entry)
        try:
            yield queue
        finally:
            with self._lock:
                subs = self._subscribers.get(channel)
                if subs is not None:
                    subs.discard(entry)
                    if not subs:
                        self._subscribers.pop(channel, None)

    def publish(self, channel: str, payload: Any = None) -> None:
        """线程安全广播事件到订阅该频道的所有 SSE 协程。"""
        with self._lock:
            subs = list(self._subscribers.get(channel, ()))
        if not subs:
            return

        def _enqueue(q: asyncio.Queue[Any], item: Any) -> None:
            if q.full():
                try:
                    q.get_nowait()
                except asyncio.QueueEmpty:
                    pass
            try:
                q.put_nowait(item)
            except asyncio.QueueFull:
                pass

        for loop, q in subs:
            if loop.is_closed():
                continue
            try:
                loop.call_soon_threadsafe(_enqueue, q, payload)
            except RuntimeError:
                pass


job_event_bus = JobEventBus()
