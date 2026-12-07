from __future__ import annotations

import asyncio
import httpx


class SharedHttpPool:
    """全局复用的异步 HTTP 连接池（避免每次 LLM / GitHub / S3 调用重复 DNS/TCP/TLS 握手）。"""

    def __init__(self) -> None:
        self._client: httpx.AsyncClient | None = None
        self._loop: asyncio.AbstractEventLoop | None = None

    def get_client(self) -> httpx.AsyncClient:
        """获取绑定到当前运行事件循环的共享 AsyncClient；若事件循环变更（如测试场景）自动重建。"""
        current_loop: asyncio.AbstractEventLoop | None = None
        try:
            current_loop = asyncio.get_running_loop()
        except RuntimeError:
            current_loop = None

        if (
            self._client is None
            or self._client.is_closed
            or (current_loop is not None and self._loop is not None and self._loop is not current_loop)
        ):
            self._client = httpx.AsyncClient(
                timeout=httpx.Timeout(connect=10.0, read=45.0, write=30.0, pool=10.0),
                limits=httpx.Limits(
                    max_connections=100,
                    max_keepalive_connections=20,
                    keepalive_expiry=60.0,
                ),
                follow_redirects=True,
            )
            self._loop = current_loop
        return self._client

    async def aclose(self) -> None:
        client = self._client
        self._client = None
        self._loop = None
        if client is not None and not client.is_closed:
            try:
                await client.aclose()
            except Exception:
                pass


http_pool = SharedHttpPool()
