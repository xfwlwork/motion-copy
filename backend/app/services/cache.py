from __future__ import annotations

import threading
import time
from typing import Any, Callable, TypeVar

T = TypeVar("T")


class TTLCache:
    """线程安全的轻量进程内 TTL 缓存，支持按命名空间版本号批量失效。"""

    def __init__(self) -> None:
        self._lock = threading.RLock()
        self._entries: dict[str, tuple[float, int, Any]] = {}
        self._namespaces: dict[str, int] = {}

    def version(self, namespace: str) -> int:
        with self._lock:
            return self._namespaces.get(namespace, 1)

    def get(self, namespace: str, key: str) -> Any | None:
        full_key = f"{namespace}:{key}"
        now = time.monotonic()
        with self._lock:
            ns_ver = self._namespaces.get(namespace, 1)
            item = self._entries.get(full_key)
            if item is None:
                return None
            expires_at, item_ver, value = item
            if item_ver != ns_ver or expires_at <= now:
                self._entries.pop(full_key, None)
                return None
            return value

    def set(self, namespace: str, key: str, value: Any, ttl_seconds: float) -> Any:
        full_key = f"{namespace}:{key}"
        expires_at = time.monotonic() + max(0.5, float(ttl_seconds))
        with self._lock:
            ns_ver = self._namespaces.get(namespace, 1)
            self._entries[full_key] = (expires_at, ns_ver, value)
        return value

    def get_or_set(
        self,
        namespace: str,
        key: str,
        ttl_seconds: float,
        loader: Callable[[], T],
    ) -> T:
        cached = self.get(namespace, key)
        if cached is not None:
            return cached
        value = loader()
        self.set(namespace, key, value, ttl_seconds)
        return value

    def invalidate(self, namespace: str) -> int:
        """推进命名空间版本号并清理该命名空间下已有缓存条目。"""
        prefix = f"{namespace}:"
        with self._lock:
            next_ver = self._namespaces.get(namespace, 1) + 1
            self._namespaces[namespace] = next_ver
            stale_keys = [k for k in self._entries if k.startswith(prefix)]
            for k in stale_keys:
                self._entries.pop(k, None)
            return next_ver

    def clear_all(self) -> None:
        with self._lock:
            self._entries.clear()
            for ns in list(self._namespaces.keys()):
                self._namespaces[ns] += 1


app_cache = TTLCache()
