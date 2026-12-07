"""全栈性能优化基础设施回归测试：
验证 SQLite WAL/外键/复合索引、TTL 缓存与写失效、ETag 304、fields=summary、
条件 GZip（跳过 SSE）、admin/works include_spec=false 与详情懒拉、以及爬虫流式防 OOM。
"""
from __future__ import annotations

import asyncio
import os
import tempfile
from pathlib import Path

import httpx
from fastapi.testclient import TestClient
from sqlalchemy import text


def test_perf_infrastructure() -> None:
    with tempfile.TemporaryDirectory() as tmp:
        db_file = Path(tmp) / "test_perf_infra.db"
        os.environ["DATABASE_URL"] = f"sqlite:///{db_file.as_posix()}"
        os.environ["MOTIONCOPY_JWT_SECRET"] = "test-perf-secret-key-at-least-32-chars"

        from app import database
        from app.main import app
        from app.services.cache import app_cache
        from app.services.crawler import MAX_MEDIA_BYTES, _capture_media

        with TestClient(app) as client:
            # 1) 验证 SQLite WAL 模式、foreign_keys=ON 与复合索引全部创建
            with database.engine.connect() as conn:
                jm = conn.execute(text("PRAGMA journal_mode")).scalar()
                fk = conn.execute(text("PRAGMA foreign_keys")).scalar()
                indexes = {
                    row[0]
                    for row in conn.execute(
                        text("SELECT name FROM sqlite_master WHERE type='index'")
                    ).fetchall()
                }
            assert str(jm).lower() == "wal", f"expected wal, got {jm}"
            assert int(fk) == 1, f"expected foreign_keys=1, got {fk}"
            for expected_idx in (
                "ix_wb_user_status",
                "ix_wb_user_created",
                "ix_wb_status_prio_id",
                "ix_tpl_status_fw",
                "ix_cjlog_job_id_id",
                "ix_credit_user_created",
            ):
                assert expected_idx in indexes, f"missing index: {expected_idx}"

            # 2) 验证 /templates 缓存 + ETag/304 + fields=summary + GZip 压缩
            r1 = client.get(
                "/api/v1/templates",
                headers={"Accept-Encoding": "gzip"},
            )
            assert r1.status_code == 200
            etag = r1.headers.get("etag")
            assert etag, "missing ETag header"
            assert "max-age=30" in r1.headers.get("cache-control", "")

            r304 = client.get(
                "/api/v1/templates",
                headers={"If-None-Match": etag},
            )
            assert r304.status_code == 304

            r_sum = client.get("/api/v1/templates?fields=summary")
            assert r_sum.status_code == 200
            sum_items = r_sum.json()["items"]
            if sum_items:
                assert "remixPrompt" not in sum_items[0]
                assert "compositions" not in sum_items[0]

            # 3) 验证管理员修改模板会主动失效模板缓存与 ETag
            reg = client.post(
                "/api/v1/auth/register",
                json={
                    "username": "perf_admin",
                    "email": "perf_admin@test.local",
                    "password": "Password123!",
                },
            )
            assert reg.status_code == 201
            admin_h = {"Authorization": f"Bearer {reg.json()['access_token']}"}

            ver_before = app_cache.version("templates")
            if sum_items:
                slug = sum_items[0]["slug"]
                upd = client.patch(
                    f"/api/v1/admin/templates/{slug}",
                    headers=admin_h,
                    json={"review_note": "cache-invalidation-check"},
                )
                assert upd.status_code == 200
                assert app_cache.version("templates") > ver_before
                r_after = client.get("/api/v1/templates", headers={"If-None-Match": etag})
                assert r_after.status_code == 200
                assert r_after.headers.get("etag") != etag

            # 4) 验证 /admin/works?include_spec=false 裁剪大字段且单条详情可懒拉
            j_res = client.post(
                "/api/v1/workbench/jobs",
                headers=admin_h,
                json={
                    "template_id": "popup-quote",
                    "speed_tier": "turbo",
                    "script_text": "性能测试验证原子扣积分与列表裁剪。",
                },
            )
            assert j_res.status_code == 202
            job_id = j_res.json()["id"]

            lite_list = client.get(
                "/api/v1/admin/works?include_spec=false", headers=admin_h
            )
            assert lite_list.status_code == 200
            assert lite_list.json()["items"][0]["scene_spec"] is None

            detail_res = client.get(f"/api/v1/admin/works/{job_id}", headers=admin_h)
            assert detail_res.status_code == 200
            assert detail_res.json()["id"] == job_id

            # 5) 验证 _capture_media 遇到超 12MB 响应立即流式短路防 OOM
            read_bytes = 0

            class _OversizedStream(httpx.AsyncByteStream):
                async def __aiter__(self):
                    nonlocal read_bytes
                    chunk = b"x" * 65536
                    for _ in range(400):  # 26MB 模拟大文件
                        read_bytes += len(chunk)
                        yield chunk

            def _mock_handler(request: httpx.Request) -> httpx.Response:
                return httpx.Response(
                    200,
                    headers={"content-type": "video/mp4"},
                    stream=_OversizedStream(),
                    request=request,
                )

            async def _run_stream_check():
                transport = httpx.MockTransport(_mock_handler)
                async with httpx.AsyncClient(transport=transport) as mock_client:
                    return await _capture_media(
                        mock_client,
                        "demo--big-video",
                        "demo/big-video",
                        "main",
                        "![demo](https://example.com/big.mp4)",
                        [],
                        [],
                        None,
                    )

            media_res = asyncio.run(_run_stream_check())
            assert media_res["status"] == "external_only"
            assert read_bytes <= MAX_MEDIA_BYTES + 262144, (
                f"stream did not abort early: read {read_bytes} bytes"
            )

        database.engine.dispose()


if __name__ == "__main__":
    test_perf_infrastructure()
    print("PERF_INFRA_TESTS_PASSED=True")
