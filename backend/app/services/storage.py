"""可插拔媒体存储引擎：支持 local（本地磁盘）与 S3 兼容协议（MinIO / Cloudflare R2 / 阿里云 OSS / 腾讯云 COS / AWS S3）。

基于 Python 标准库实现 AWS Signature Version 4 (SigV4) 并复用 httpx，零新增重型依赖。
"""
from __future__ import annotations

import asyncio
import hashlib
import hmac
import mimetypes
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Literal
from urllib.parse import quote, urlsplit

import httpx

from ..config import Settings, settings
from .http_pool import http_pool

MediaCategory = Literal["media", "uploads"]

CACHE_CONTROL_IMMUTABLE = "public, max-age=31536000, immutable"

EXT_MIME_FALLBACK = {
    ".mp4": "video/mp4",
    ".webm": "video/webm",
    ".gif": "image/gif",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
}


@dataclass(frozen=True)
class StoredObject:
    """媒体写入结果"""

    url: str
    backend: Literal["local", "s3"]
    key: str
    size: int


def _hmac_sha256(key: bytes, msg: str) -> bytes:
    return hmac.new(key, msg.encode("utf-8"), hashlib.sha256).digest()


def _guess_content_type(filename: str, explicit: str | None = None) -> str:
    if explicit and explicit.strip():
        return explicit.strip().split(";")[0].strip().lower()
    ext = Path(filename).suffix.lower()
    if ext in EXT_MIME_FALLBACK:
        return EXT_MIME_FALLBACK[ext]
    guessed, _ = mimetypes.guess_type(filename)
    return guessed or "application/octet-stream"


def _encode_s3_path(path: str) -> str:
    """对 S3 Canonical URI 按段进行 RFC 3986 URL 编码，保留斜杠"""
    parts = [quote(seg, safe="-_.~") for seg in path.lstrip("/").split("/") if seg != ""]
    return "/" + "/".join(parts)


def build_s3_put_request(
    *,
    endpoint_url: str,
    bucket: str,
    object_key: str,
    access_key: str,
    secret_key: str,
    region: str,
    payload: bytes,
    content_type: str,
    force_path_style: bool = True,
    now: datetime | None = None,
) -> tuple[str, dict[str, str]]:
    """构造带标准 AWS SigV4 签名的 S3 PUT 请求 URL 与请求头"""
    clean_endpoint = endpoint_url.strip().rstrip("/")
    parsed = urlsplit(clean_endpoint)
    if not parsed.scheme or not parsed.netloc:
        raise ValueError("S3_ENDPOINT_URL 格式无效，需包含协议与域名，例如 http://127.0.0.1:9000")

    clean_key = object_key.lstrip("/")
    base_path = parsed.path.rstrip("/")

    if force_path_style:
        host = parsed.netloc
        canonical_uri = _encode_s3_path(f"{base_path}/{bucket}/{clean_key}")
    else:
        host = f"{bucket}.{parsed.netloc}"
        canonical_uri = _encode_s3_path(f"{base_path}/{clean_key}")

    request_url = f"{parsed.scheme}://{host}{canonical_uri}"

    ts = (now or datetime.now(timezone.utc)).astimezone(timezone.utc)
    amz_date = ts.strftime("%Y%m%dT%H%M%SZ")
    date_stamp = ts.strftime("%Y%m%d")
    payload_hash = hashlib.sha256(payload).hexdigest()

    # 签名最核心的三个头部，避免中间代理改写 Content-Type 导致校验失败
    canonical_headers = (
        f"host:{host}\n"
        f"x-amz-content-sha256:{payload_hash}\n"
        f"x-amz-date:{amz_date}\n"
    )
    signed_headers = "host;x-amz-content-sha256;x-amz-date"

    canonical_request = "\n".join(
        [
            "PUT",
            canonical_uri,
            "",
            canonical_headers,
            signed_headers,
            payload_hash,
        ]
    )
    credential_scope = f"{date_stamp}/{region}/s3/aws4_request"
    string_to_sign = "\n".join(
        [
            "AWS4-HMAC-SHA256",
            amz_date,
            credential_scope,
            hashlib.sha256(canonical_request.encode("utf-8")).hexdigest(),
        ]
    )

    k_date = _hmac_sha256(f"AWS4{secret_key}".encode("utf-8"), date_stamp)
    k_region = _hmac_sha256(k_date, region)
    k_service = _hmac_sha256(k_region, "s3")
    k_signing = _hmac_sha256(k_service, "aws4_request")
    signature = hmac.new(
        k_signing, string_to_sign.encode("utf-8"), hashlib.sha256
    ).hexdigest()

    authorization = (
        f"AWS4-HMAC-SHA256 Credential={access_key}/{credential_scope}, "
        f"SignedHeaders={signed_headers}, Signature={signature}"
    )

    headers = {
        "Host": host,
        "Content-Type": content_type,
        "Cache-Control": CACHE_CONTROL_IMMUTABLE,
        "x-amz-content-sha256": payload_hash,
        "x-amz-date": amz_date,
        "Authorization": authorization,
    }
    return request_url, headers


class StorageService:
    """统一媒体存储抽象：支持 local 与 S3 兼容对象存储"""

    def __init__(self, cfg: Settings | None = None) -> None:
        self._cfg = cfg or settings

    @property
    def backend_name(self) -> Literal["local", "s3"]:
        return "s3" if self._cfg.STORAGE_BACKEND == "s3" else "local"

    def _build_object_key(self, category: MediaCategory, filename: str) -> str:
        safe_name = Path(filename).name
        prefix = self._cfg.S3_KEY_PREFIX.strip("/")
        if prefix:
            return f"{prefix}/{category}/{safe_name}"
        return f"{category}/{safe_name}"

    def _validate_s3_config(self) -> None:
        missing = [
            name
            for name, val in (
                ("S3_ENDPOINT_URL", self._cfg.S3_ENDPOINT_URL),
                ("S3_BUCKET", self._cfg.S3_BUCKET),
                ("S3_ACCESS_KEY", self._cfg.S3_ACCESS_KEY),
                ("S3_SECRET_KEY", self._cfg.S3_SECRET_KEY),
            )
            if not val
        ]
        if missing:
            raise RuntimeError(
                f"STORAGE_BACKEND=s3 缺少必要环境变量：{', '.join(missing)}"
            )

    def _resolve_public_url(self, object_key: str, request_url: str) -> str:
        if self._cfg.S3_PUBLIC_BASE_URL:
            base = self._cfg.S3_PUBLIC_BASE_URL.rstrip("/")
            encoded_key = _encode_s3_path(object_key)
            return f"{base}{encoded_key}"
        return request_url

    def _save_local(self, category: MediaCategory, filename: str, data: bytes) -> StoredObject:
        safe_name = Path(filename).name
        target_dir = (
            self._cfg.PUBLIC_MEDIA_DIR
            if category == "media"
            else self._cfg.PUBLIC_UPLOADS_DIR
        )
        target_dir.mkdir(parents=True, exist_ok=True)
        (target_dir / safe_name).write_bytes(data)
        return StoredObject(
            url=f"/{category}/{safe_name}",
            backend="local",
            key=f"{category}/{safe_name}",
            size=len(data),
        )

    def _prepare_s3_put(
        self,
        category: MediaCategory,
        filename: str,
        data: bytes,
        content_type: str | None = None,
    ) -> tuple[str, dict[str, str], str, str]:
        self._validate_s3_config()
        object_key = self._build_object_key(category, filename)
        mime = _guess_content_type(filename, content_type)
        request_url, headers = build_s3_put_request(
            endpoint_url=self._cfg.S3_ENDPOINT_URL,
            bucket=self._cfg.S3_BUCKET,
            object_key=object_key,
            access_key=self._cfg.S3_ACCESS_KEY,
            secret_key=self._cfg.S3_SECRET_KEY,
            region=self._cfg.S3_REGION,
            payload=data,
            content_type=mime,
            force_path_style=self._cfg.S3_FORCE_PATH_STYLE,
        )
        public_url = self._resolve_public_url(object_key, request_url)
        return request_url, headers, object_key, public_url

    def save_bytes_sync(
        self,
        category: MediaCategory,
        filename: str,
        data: bytes,
        content_type: str | None = None,
        client: httpx.Client | None = None,
    ) -> StoredObject:
        """同步写入媒体（供工作台参考图上传接口使用）"""
        if self.backend_name == "local":
            return self._save_local(category, filename, data)

        request_url, headers, object_key, public_url = self._prepare_s3_put(
            category, filename, data, content_type
        )
        if client is not None:
            resp = client.put(request_url, content=data, headers=headers, timeout=30.0)
        else:
            with httpx.Client(timeout=30.0) as tmp_client:
                resp = tmp_client.put(request_url, content=data, headers=headers)

        if resp.status_code not in (200, 201, 204):
            raise RuntimeError(
                f"对象存储上传失败（HTTP {resp.status_code}）：{resp.text[:200]}"
            )
        return StoredObject(
            url=public_url,
            backend="s3",
            key=object_key,
            size=len(data),
        )

    async def save_bytes_async(
        self,
        category: MediaCategory,
        filename: str,
        data: bytes,
        content_type: str | None = None,
        client: httpx.AsyncClient | None = None,
    ) -> StoredObject:
        """异步写入媒体（供 GitHub 异步采集器与工作台上传使用，避免阻塞事件循环）"""
        if self.backend_name == "local":
            return await asyncio.to_thread(self._save_local, category, filename, data)

        request_url, headers, object_key, public_url = await asyncio.to_thread(
            self._prepare_s3_put, category, filename, data, content_type
        )
        target_client = client if client is not None else http_pool.get_client()
        resp = await target_client.put(
            request_url, content=data, headers=headers, timeout=30.0
        )

        if resp.status_code not in (200, 201, 204):
            raise RuntimeError(
                f"对象存储上传失败（HTTP {resp.status_code}）：{resp.text[:200]}"
            )
        return StoredObject(
            url=public_url,
            backend="s3",
            key=object_key,
            size=len(data),
        )


storage_service = StorageService()
