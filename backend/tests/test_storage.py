"""MotionCopy 可插拔存储引擎（local & S3/MinIO/OSS/R2 AWS SigV4）回归测试"""
from __future__ import annotations

import asyncio
import hashlib
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace

import httpx

from app.services.storage import (
    CACHE_CONTROL_IMMUTABLE,
    StorageService,
    build_s3_put_request,
)


def _make_cfg(**overrides):
    base = {
        "PUBLIC_MEDIA_DIR": Path("."),
        "PUBLIC_UPLOADS_DIR": Path("."),
        "STORAGE_BACKEND": "local",
        "S3_ENDPOINT_URL": "",
        "S3_REGION": "us-east-1",
        "S3_BUCKET": "",
        "S3_ACCESS_KEY": "",
        "S3_SECRET_KEY": "",
        "S3_PUBLIC_BASE_URL": "",
        "S3_KEY_PREFIX": "motioncopy",
        "S3_FORCE_PATH_STYLE": True,
    }
    base.update(overrides)
    return SimpleNamespace(**base)


def test_local_storage() -> None:
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        cfg = _make_cfg(
            PUBLIC_MEDIA_DIR=root / "media",
            PUBLIC_UPLOADS_DIR=root / "uploads",
            STORAGE_BACKEND="local",
        )
        svc = StorageService(cfg)  # type: ignore[arg-type]
        assert svc.backend_name == "local"

        # 同步保存参考图（同时验证路径穿越防护只取 basename）
        up = svc.save_bytes_sync("uploads", "../evil/ref_abc.png", b"PNGDATA", "image/png")
        assert up.backend == "local"
        assert up.url == "/uploads/ref_abc.png"
        assert (root / "uploads" / "ref_abc.png").read_bytes() == b"PNGDATA"

        # 异步保存采集媒体
        med = asyncio.run(
            svc.save_bytes_async("media", "demo--clip.mp4", b"MP4BYTES", "video/mp4")
        )
        assert med.backend == "local"
        assert med.url == "/media/demo--clip.mp4"
        assert (root / "media" / "demo--clip.mp4").read_bytes() == b"MP4BYTES"


def test_sigv4_signing_and_url_styles() -> None:
    payload = b"hello-motioncopy"
    fixed_ts = datetime(2026, 12, 3, 8, 30, 0, tzinfo=timezone.utc)

    # 1. Path-style（MinIO / Cloudflare R2）
    url, headers = build_s3_put_request(
        endpoint_url="http://127.0.0.1:9000",
        bucket="motioncopy",
        object_key="motioncopy/media/demo.mp4",
        access_key="TEST_ACCESS_KEY",
        secret_key="TEST_SECRET_KEY",
        region="us-east-1",
        payload=payload,
        content_type="video/mp4",
        force_path_style=True,
        now=fixed_ts,
    )
    assert url == "http://127.0.0.1:9000/motioncopy/motioncopy/media/demo.mp4", url
    assert headers["Host"] == "127.0.0.1:9000"
    assert headers["Content-Type"] == "video/mp4"
    assert headers["Cache-Control"] == CACHE_CONTROL_IMMUTABLE
    assert headers["x-amz-date"] == "20261203T083000Z"
    assert headers["x-amz-content-sha256"] == hashlib.sha256(payload).hexdigest()
    assert headers["Authorization"].startswith(
        "AWS4-HMAC-SHA256 Credential=TEST_ACCESS_KEY/20261203/us-east-1/s3/aws4_request, "
        "SignedHeaders=host;x-amz-content-sha256;x-amz-date, Signature="
    ), headers["Authorization"]

    # 2. Virtual-hosted-style（阿里云 OSS / AWS S3）
    vh_url, vh_headers = build_s3_put_request(
        endpoint_url="https://oss-cn-hangzhou.aliyuncs.com",
        bucket="my-motion-bucket",
        object_key="motioncopy/uploads/ref_1.png",
        access_key="TEST_ACCESS_KEY",
        secret_key="TEST_SECRET_KEY",
        region="oss-cn-hangzhou",
        payload=payload,
        content_type="image/png",
        force_path_style=False,
        now=fixed_ts,
    )
    assert (
        vh_url
        == "https://my-motion-bucket.oss-cn-hangzhou.aliyuncs.com/motioncopy/uploads/ref_1.png"
    ), vh_url
    assert vh_headers["Host"] == "my-motion-bucket.oss-cn-hangzhou.aliyuncs.com"


def test_s3_sync_and_async_upload_with_cdn_url() -> None:
    captured: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        captured.append(request)
        return httpx.Response(200, text="OK")

    cfg = _make_cfg(
        STORAGE_BACKEND="s3",
        S3_ENDPOINT_URL="https://r2.example.invalid",
        S3_REGION="auto",
        S3_BUCKET="motion-assets",
        S3_ACCESS_KEY="TEST_KEY",
        S3_SECRET_KEY="TEST_SECRET",
        S3_PUBLIC_BASE_URL="https://cdn.example.invalid",
        S3_KEY_PREFIX="v1",
        S3_FORCE_PATH_STYLE=True,
    )
    svc = StorageService(cfg)  # type: ignore[arg-type]
    assert svc.backend_name == "s3"

    # 同步 PUT
    with httpx.Client(transport=httpx.MockTransport(handler)) as sync_client:
        res_sync = svc.save_bytes_sync(
            "uploads", "ref_demo.webp", b"WEBPDATA", "image/webp", client=sync_client
        )
    assert res_sync.backend == "s3"
    assert res_sync.url == "https://cdn.example.invalid/v1/uploads/ref_demo.webp"
    assert captured[-1].method == "PUT"
    assert str(captured[-1].url) == "https://r2.example.invalid/motion-assets/v1/uploads/ref_demo.webp"
    assert captured[-1].headers["content-type"] == "image/webp"
    assert captured[-1].headers["authorization"].startswith("AWS4-HMAC-SHA256 ")

    # 异步 PUT
    async def run_async() -> None:
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as async_client:
            res_async = await svc.save_bytes_async(
                "media", "repo--demo.mp4", b"VIDEODATA", "video/mp4", client=async_client
            )
            assert res_async.backend == "s3"
            assert res_async.url == "https://cdn.example.invalid/v1/media/repo--demo.mp4"

    asyncio.run(run_async())

    # 缺少必填项时给出清晰异常
    bad_svc = StorageService(_make_cfg(STORAGE_BACKEND="s3"))  # type: ignore[arg-type]
    raised = False
    try:
        bad_svc.save_bytes_sync("uploads", "a.png", b"123")
    except RuntimeError as exc:
        raised = "S3_ENDPOINT_URL" in str(exc) and "S3_BUCKET" in str(exc)
    assert raised, "缺少 S3 配置时应明确报错"


def run_tests() -> None:
    test_local_storage()
    test_sigv4_signing_and_url_styles()
    test_s3_sync_and_async_upload_with_cdn_url()
    print("ALL_STORAGE_TESTS_PASSED=True")


if __name__ == "__main__":
    run_tests()
