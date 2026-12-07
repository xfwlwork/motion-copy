"""MotionCopy V1.1 异步采集队列、进度日志/结果明细与定时计划回归测试"""
from __future__ import annotations

import os
import time
from pathlib import Path
from unittest.mock import AsyncMock, patch

from fastapi.testclient import TestClient


async def _fake_crawl_repo(repo_input: str, *, require_qualified: bool = False, on_stage=None):
    from app.services.crawler import parse_repo_input, to_slug

    owner, name = parse_repo_input(repo_input)
    full_name = f"{owner}/{name}"
    if on_stage:
        on_stage("fetch", f"模拟拉取 {full_name}", "INFO")
        on_stage("extract", f"模拟解析 {full_name}", "INFO")
    if "skip-me" in full_name:
        if on_stage:
            on_stage("filter", f"过滤非动效仓库 {full_name}", "WARN")
        return None
    if "fail-me" in full_name:
        raise ValueError("模拟 GitHub 404 错误")
    slug = to_slug(full_name)
    return {
        "slug": slug,
        "repoFullName": full_name,
        "repoUrl": f"https://github.com/{full_name}",
        "homepage": None,
        "author": {"login": owner},
        "title": f"Mock 动效 {full_name}",
        "originalName": name,
        "summary": "用于验证异步采集与明细落库的测试动效模板",
        "creativeIntent": None,
        "framework": "hyperframes",
        "techStack": ["HyperFrames"],
        "categories": ["场景叙事"],
        "styleTags": ["测试"],
        "aspectRatio": "16:9",
        "width": 1920,
        "height": 1080,
        "durationSec": 15.0,
        "fps": 24,
        "language": "zh-CN",
        "license": "MIT",
        "stars": 42,
        "defaultBranch": "main",
        "entryFiles": ["index.html"],
        "variables": [],
        "compositions": [],
        "tracks": {"hasCaptions": False, "hasAudio": False, "audioFiles": [], "customFonts": []},
        "media": {"status": "pending_render", "kind": "none"},
        "remixPrompt": "mock prompt",
        "commands": {"install": "npm install", "dev": "npm run dev"},
        "summarizedBy": "rule",
        "repoUpdatedAt": "2026-12-01T00:00:00Z",
        "ingestedAt": "2026-12-02T00:00:00Z",
    }


def run_tests() -> None:
    test_db = Path(__file__).resolve().parent.parent / "data" / "test_async_crawler.db"
    if test_db.exists():
        test_db.unlink()
    os.environ["DATABASE_URL"] = f"sqlite:///{test_db.as_posix()}"

    from app.main import app

    try:
        with (
            patch("app.services.task_manager.crawl_github_repo", side_effect=_fake_crawl_repo),
            patch(
                "app.services.task_manager.search_github_repos",
                new=AsyncMock(return_value=["demo/good-motion", "demo/skip-me", "demo/fail-me"]),
            ),
            TestClient(app) as client,
        ):
            # 1. 注册管理员
            reg = client.post(
                "/api/v1/auth/register",
                json={
                    "username": "crawler_admin",
                    "email": "crawler_admin@test.local",
                    "password": "TestOnlyPassword123!",
                },
            )
            assert reg.status_code == 201, reg.text
            headers = {"Authorization": f"Bearer {reg.json()['access_token']}"}

            # 2. 验证默认定时计划已初始化并支持 CRUD
            scheds = client.get("/api/v1/admin/crawler/schedules", headers=headers)
            assert scheds.status_code == 200 and len(scheds.json()) >= 1, scheds.text

            new_sched = client.post(
                "/api/v1/admin/crawler/schedules",
                headers=headers,
                json={
                    "name": "高频测试巡检",
                    "enabled": True,
                    "interval_minutes": 60,
                    "max_limit": 5,
                    "auto_publish": False,
                    "skip_existing": True,
                },
            )
            assert new_sched.status_code == 201, new_sched.text
            sched_id = new_sched.json()["id"]

            upd = client.patch(
                f"/api/v1/admin/crawler/schedules/{sched_id}",
                headers=headers,
                json={"interval_minutes": 120, "enabled": False},
            )
            assert upd.status_code == 200 and upd.json()["enabled"] is False

            # 3. 异步提交单仓采集（立刻返回 202）
            run_single = client.post(
                "/api/v1/admin/crawler/run",
                headers=headers,
                json={
                    "mode": "single",
                    "repo_url": "https://github.com/demo/single-popup",
                    "auto_publish": False,
                },
            )
            assert run_single.status_code == 202, run_single.text
            job_id = run_single.json()["id"]

            # 轮询等待异步完成并校验 logs + items
            detail = None
            for _ in range(30):
                d_res = client.get(f"/api/v1/admin/crawler/jobs/{job_id}", headers=headers)
                assert d_res.status_code == 200
                detail = d_res.json()
                if detail["status"] in ("success", "partial", "failed", "cancelled"):
                    break
                time.sleep(0.1)

            assert detail is not None and detail["status"] == "success", detail
            assert detail["created_count"] == 1
            assert detail["progress_percent"] == 100
            assert len(detail["logs"]) >= 3
            assert len(detail["items"]) == 1
            assert detail["items"][0]["outcome"] == "created"
            assert detail["items"][0]["template_slug"] == "demo--single-popup"

            # 4. 手动触发定时计划（验证 created + skipped + failed 混合结果落库）
            trig = client.post(
                f"/api/v1/admin/crawler/schedules/{sched_id}/trigger",
                headers=headers,
            )
            assert trig.status_code == 202, trig.text
            batch_job_id = trig.json()["id"]

            batch_detail = None
            for _ in range(40):
                b_res = client.get(
                    f"/api/v1/admin/crawler/jobs/{batch_job_id}", headers=headers
                )
                batch_detail = b_res.json()
                if batch_detail["status"] in ("success", "partial", "failed", "cancelled"):
                    break
                time.sleep(0.1)

            assert batch_detail is not None and batch_detail["status"] in ("success", "partial"), batch_detail
            assert batch_detail["created_count"] >= 1
            assert len(batch_detail["items"]) >= 3
            assert len(batch_detail["logs"]) >= 5

            # 4.5 回归测试：定时调度到期通过子线程 _tick_due_schedules 触发不会卡死在 queued 且正确推进 next_run_at
            from datetime import datetime, timedelta, timezone
            from app.database import SessionLocal
            from app.models import CrawlerSchedule
            from app.services.task_manager import task_manager

            db = SessionLocal()
            try:
                sched_row = db.query(CrawlerSchedule).filter(CrawlerSchedule.id == sched_id).first()
                assert sched_row is not None
                sched_row.enabled = True
                sched_row.next_run_at = datetime.now(timezone.utc) - timedelta(minutes=5)
                db.commit()
            finally:
                db.close()

            due_ids = task_manager._tick_due_schedules()
            assert len(due_ids) == 1, f"到期计划应仅触发 1 次，实际: {due_ids}"
            sched_job_id = due_ids[0]
            task_manager._schedule_job_task(sched_job_id)

            # 立刻再扫描一次不应重复生成僵尸 queued 任务
            assert task_manager._tick_due_schedules() == []

            sched_detail = None
            for _ in range(40):
                sr = client.get(f"/api/v1/admin/crawler/jobs/{sched_job_id}", headers=headers)
                sched_detail = sr.json()
                if sched_detail["status"] in ("success", "partial", "failed", "cancelled"):
                    break
                time.sleep(0.1)
            assert sched_detail is not None and sched_detail["status"] in ("success", "partial"), sched_detail

            # 5. 删除测试定时计划
            del_s = client.delete(
                f"/api/v1/admin/crawler/schedules/{sched_id}", headers=headers
            )
            assert del_s.status_code == 200

            print("ALL_ASYNC_CRAWLER_TESTS_PASSED=True")
    finally:
        from app.database import engine

        engine.dispose()
        if test_db.exists():
            test_db.unlink()


if __name__ == "__main__":
    run_tests()
