from __future__ import annotations

import json
import secrets
import threading
import time
from typing import Any

from ..config import settings

try:
    import redis  # type: ignore[import-untyped]
except Exception:  # pragma: no cover
    redis = None  # type: ignore[assignment]


_UNLOCK_LUA = """
if redis.call("get", KEYS[1]) == ARGV[1] then
    return redis.call("del", KEYS[1])
else
    return 0
end
"""


class InMemoryBitmapStore:
    """线程安全的本地内存降级存储，语义与 Redis Bitmap / KV / 分布式锁保持一致。"""

    def __init__(self) -> None:
        self._lock = threading.RLock()
        self._kv: dict[str, tuple[float | None, Any]] = {}
        self._bitmaps: dict[str, tuple[float | None, set[int]]] = {}
        self._locks: dict[str, tuple[float, str]] = {}

    def _is_expired(self, expires_at: float | None) -> bool:
        return expires_at is not None and expires_at <= time.monotonic()

    def exists(self, key: str) -> bool:
        with self._lock:
            if key in self._bitmaps:
                exp, _ = self._bitmaps[key]
                if self._is_expired(exp):
                    self._bitmaps.pop(key, None)
                    return False
                return True
            if key in self._kv:
                exp, _ = self._kv[key]
                if self._is_expired(exp):
                    self._kv.pop(key, None)
                    return False
                return True
            return False

    def setbit(self, key: str, offset: int, value: int, ttl_seconds: int | None = None) -> int:
        if offset < 0:
            raise ValueError("Bitmap offset 必须 >= 0")
        bit = 1 if value else 0
        with self._lock:
            entry = self._bitmaps.get(key)
            if entry is None or self._is_expired(entry[0]):
                bits: set[int] = set()
                exp = (time.monotonic() + ttl_seconds) if ttl_seconds else None
            else:
                exp, bits = entry
                if ttl_seconds and exp is None:
                    exp = time.monotonic() + ttl_seconds
            old = 1 if offset in bits else 0
            if bit == 1:
                bits.add(offset)
            else:
                bits.discard(offset)
            self._bitmaps[key] = (exp, bits)
            return old

    def getbit(self, key: str, offset: int) -> int:
        if offset < 0:
            return 0
        with self._lock:
            entry = self._bitmaps.get(key)
            if entry is None or self._is_expired(entry[0]):
                self._bitmaps.pop(key, None)
                return 0
            return 1 if offset in entry[1] else 0

    def bitcount(self, key: str) -> int:
        with self._lock:
            entry = self._bitmaps.get(key)
            if entry is None or self._is_expired(entry[0]):
                self._bitmaps.pop(key, None)
                return 0
            return len(entry[1])

    def get_bitmap_int(self, key: str, bit_width: int) -> int | None:
        """以与 Redis BITFIELD GET u{bit_width} 0 相同的大端位序返回整数（offset 0 对应最高位）。"""
        if bit_width <= 0:
            return 0
        with self._lock:
            entry = self._bitmaps.get(key)
            if entry is None or self._is_expired(entry[0]):
                self._bitmaps.pop(key, None)
                return None
            result = 0
            for offset in entry[1]:
                if 0 <= offset < bit_width:
                    result |= 1 << (bit_width - 1 - offset)
            return result

    def set_bitmap_offsets(
        self, key: str, offsets: list[int], ttl_seconds: int | None = None
    ) -> None:
        exp = (time.monotonic() + ttl_seconds) if ttl_seconds else None
        valid = {o for o in offsets if o >= 0}
        with self._lock:
            self._bitmaps[key] = (exp, valid)

    def get_json(self, key: str) -> Any | None:
        with self._lock:
            entry = self._kv.get(key)
            if entry is None or self._is_expired(entry[0]):
                self._kv.pop(key, None)
                return None
            return entry[1]

    def set_json(self, key: str, value: Any, ttl_seconds: int) -> None:
        exp = time.monotonic() + max(1, int(ttl_seconds))
        with self._lock:
            self._kv[key] = (exp, value)

    def delete(self, *keys: str) -> None:
        with self._lock:
            for key in keys:
                self._kv.pop(key, None)
                self._bitmaps.pop(key, None)

    def incr_with_ttl(self, key: str, ttl_seconds: int) -> int:
        now = time.monotonic()
        with self._lock:
            entry = self._kv.get(key)
            if entry is None or self._is_expired(entry[0]):
                self._kv[key] = (now + max(1, int(ttl_seconds)), 1)
                return 1
            exp, current = entry
            nxt = int(current) + 1
            self._kv[key] = (exp, nxt)
            return nxt

    def acquire_lock(self, key: str, ttl_ms: int = 5000) -> str | None:
        now = time.monotonic()
        token = secrets.token_hex(12)
        with self._lock:
            entry = self._locks.get(key)
            if entry is not None and entry[0] > now:
                return None
            self._locks[key] = (now + max(0.2, ttl_ms / 1000.0), token)
            return token

    def release_lock(self, key: str, token: str) -> None:
        with self._lock:
            entry = self._locks.get(key)
            if entry is not None and entry[1] == token:
                self._locks.pop(key, None)

    def clear_all(self) -> None:
        with self._lock:
            self._kv.clear()
            self._bitmaps.clear()
            self._locks.clear()


class RedisAccelerationClient:
    """可插拔 Redis 加速客户端：支持 Bitmap 签到、热点缓存与分布式锁，无感降级到本地内存。"""

    def __init__(self) -> None:
        self._lock = threading.RLock()
        self._client: Any | None = None
        self._fallback = InMemoryBitmapStore()
        self._circuit_open_until: float = 0.0
        self._last_error: str | None = None
        self._configured_url: str = ""
        self._mode: str = "fallback_memory"

    def _prefix(self, key: str) -> str:
        prefix = settings.REDIS_KEY_PREFIX
        return f"{prefix}:{key}" if prefix else key

    def _get_redis(self) -> Any | None:
        if not settings.REDIS_ENABLED or not settings.REDIS_URL or redis is None:
            self._mode = "fallback_memory"
            return None

        now = time.monotonic()
        if now < self._circuit_open_until:
            return None

        with self._lock:
            if self._client is not None and self._configured_url == settings.REDIS_URL:
                return self._client
            try:
                client = redis.Redis.from_url(
                    settings.REDIS_URL,
                    decode_responses=True,
                    socket_timeout=settings.REDIS_SOCKET_TIMEOUT,
                    socket_connect_timeout=settings.REDIS_SOCKET_TIMEOUT,
                    health_check_interval=30,
                )
                client.ping()
                self._client = client
                self._configured_url = settings.REDIS_URL
                self._last_error = None
                self._mode = "redis"
                return self._client
            except Exception as exc:
                self._client = None
                self._last_error = str(exc)
                self._circuit_open_until = now + 30.0
                self._mode = "fallback_memory"
                return None

    def _trip_circuit(self, exc: Exception) -> None:
        with self._lock:
            self._client = None
            self._last_error = str(exc)
            self._circuit_open_until = time.monotonic() + 30.0
            self._mode = "fallback_memory"

    @property
    def backend_mode(self) -> str:
        return "redis" if self._get_redis() is not None else "fallback_memory"

    def health_info(self) -> dict[str, Any]:
        client = self._get_redis()
        if client is not None:
            try:
                client.ping()
                return {
                    "mode": "redis",
                    "connected": True,
                    "configured": bool(settings.REDIS_URL),
                    "lastError": None,
                }
            except Exception as exc:
                self._trip_circuit(exc)
        return {
            "mode": "fallback_memory",
            "connected": False,
            "configured": bool(settings.REDIS_URL),
            "lastError": self._last_error,
        }

    def exists(self, key: str) -> bool:
        full_key = self._prefix(key)
        client = self._get_redis()
        if client is not None:
            try:
                return bool(client.exists(full_key))
            except Exception as exc:
                self._trip_circuit(exc)
        return self._fallback.exists(full_key)

    def setbit(
        self, key: str, offset: int, value: int, ttl_seconds: int | None = None
    ) -> int:
        full_key = self._prefix(key)
        bit = 1 if value else 0
        client = self._get_redis()
        if client is not None:
            try:
                old = int(client.setbit(full_key, offset, bit))
                if ttl_seconds:
                    client.expire(full_key, int(ttl_seconds))
                return old
            except Exception as exc:
                self._trip_circuit(exc)
        return self._fallback.setbit(full_key, offset, bit, ttl_seconds=ttl_seconds)

    def getbit(self, key: str, offset: int) -> int:
        full_key = self._prefix(key)
        client = self._get_redis()
        if client is not None:
            try:
                return int(client.getbit(full_key, offset))
            except Exception as exc:
                self._trip_circuit(exc)
        return self._fallback.getbit(full_key, offset)

    def bitcount(self, key: str) -> int:
        full_key = self._prefix(key)
        client = self._get_redis()
        if client is not None:
            try:
                return int(client.bitcount(full_key))
            except Exception as exc:
                self._trip_circuit(exc)
        return self._fallback.bitcount(full_key)

    def get_bitmap_int(self, key: str, bit_width: int) -> int | None:
        """通过 Redis BITFIELD 一次读取整月位图为无符号整数（offset 0 为最高位）。"""
        full_key = self._prefix(key)
        client = self._get_redis()
        if client is not None:
            try:
                if not client.exists(full_key):
                    return None
                res = client.execute_command("BITFIELD", full_key, "GET", f"u{bit_width}", 0)
                if not res:
                    return 0
                return int(res[0] or 0)
            except Exception as exc:
                self._trip_circuit(exc)
        return self._fallback.get_bitmap_int(full_key, bit_width)

    def set_bitmap_offsets(
        self, key: str, offsets: list[int], ttl_seconds: int | None = None
    ) -> None:
        """将一组偏移位批量写入 Bitmap（用于从 DB 回填自愈）。"""
        full_key = self._prefix(key)
        client = self._get_redis()
        if client is not None:
            try:
                pipe = client.pipeline(transaction=True)
                pipe.delete(full_key)
                if offsets:
                    for off in offsets:
                        if off >= 0:
                            pipe.setbit(full_key, off, 1)
                else:
                    # 写入 0 占位，避免空月每次请求都穿透 DB
                    pipe.setbit(full_key, 0, 0)
                if ttl_seconds:
                    pipe.expire(full_key, int(ttl_seconds))
                pipe.execute()
                return
            except Exception as exc:
                self._trip_circuit(exc)
        self._fallback.set_bitmap_offsets(full_key, offsets, ttl_seconds=ttl_seconds)

    def get_json(self, key: str) -> Any | None:
        full_key = self._prefix(key)
        client = self._get_redis()
        if client is not None:
            try:
                raw = client.get(full_key)
                if raw is None:
                    return None
                return json.loads(raw)
            except Exception as exc:
                self._trip_circuit(exc)
        return self._fallback.get_json(full_key)

    def set_json(self, key: str, value: Any, ttl_seconds: int) -> None:
        full_key = self._prefix(key)
        client = self._get_redis()
        if client is not None:
            try:
                client.setex(
                    full_key,
                    max(1, int(ttl_seconds)),
                    json.dumps(value, ensure_ascii=False, default=str),
                )
                return
            except Exception as exc:
                self._trip_circuit(exc)
        self._fallback.set_json(full_key, value, ttl_seconds)

    def delete(self, *keys: str) -> None:
        if not keys:
            return
        full_keys = [self._prefix(k) for k in keys]
        client = self._get_redis()
        if client is not None:
            try:
                client.delete(*full_keys)
                return
            except Exception as exc:
                self._trip_circuit(exc)
        self._fallback.delete(*full_keys)

    def incr_with_ttl(self, key: str, ttl_seconds: int) -> int:
        full_key = self._prefix(key)
        client = self._get_redis()
        if client is not None:
            try:
                val = int(client.incr(full_key))
                if val == 1:
                    client.expire(full_key, max(1, int(ttl_seconds)))
                return val
            except Exception as exc:
                self._trip_circuit(exc)
        return self._fallback.incr_with_ttl(full_key, ttl_seconds)

    def acquire_lock(self, key: str, ttl_ms: int = 5000) -> str | None:
        full_key = self._prefix(key)
        token = secrets.token_hex(12)
        client = self._get_redis()
        if client is not None:
            try:
                ok = client.set(full_key, token, nx=True, px=max(200, int(ttl_ms)))
                return token if ok else None
            except Exception as exc:
                self._trip_circuit(exc)
        return self._fallback.acquire_lock(full_key, ttl_ms=ttl_ms)

    def release_lock(self, key: str, token: str | None) -> None:
        if not token:
            return
        full_key = self._prefix(key)
        client = self._get_redis()
        if client is not None:
            try:
                client.eval(_UNLOCK_LUA, 1, full_key, token)
                return
            except Exception as exc:
                self._trip_circuit(exc)
        self._fallback.release_lock(full_key, token)

    def reset_for_tests(self) -> None:
        """测试隔离辅助方法：清空内存降级存储并重置熔断器。"""
        with self._lock:
            self._fallback.clear_all()
            self._circuit_open_until = 0.0
            self._last_error = None


redis_client = RedisAccelerationClient()
