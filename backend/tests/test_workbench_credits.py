"""MotionCopy V1.2 工作台异步生成、会员拦截(403)、积分不足(402)与局部改字回归测试"""
from __future__ import annotations

import os
import time
from pathlib import Path
from fastapi.testclient import TestClient


def run_tests() -> None:
    test_db = Path(__file__).resolve().parent.parent / "data" / "test_workbench.db"
    if test_db.exists():
        test_db.unlink()
    os.environ["DATABASE_URL"] = f"sqlite:///{test_db.as_posix()}"

    from app.main import app

    try:
        with TestClient(app) as client:
            # 1. 首号成为 admin (svip, 500 积分)，次号成为 free 普通用户 (50 积分)
            admin_reg = client.post(
                "/api/v1/auth/register",
                json={
                    "username": "wb_admin",
                    "email": "wb_admin@test.local",
                    "password": "TestOnlyPassword123!",
                },
            )
            assert admin_reg.status_code == 201, admin_reg.text
            admin_h = {"Authorization": f"Bearer {admin_reg.json()['access_token']}"}
            assert admin_reg.json()["user"]["membership_tier"] == "svip"
            assert admin_reg.json()["user"]["credits"] == 500

            free_reg = client.post(
                "/api/v1/auth/register",
                json={
                    "username": "wb_free",
                    "email": "wb_free@test.local",
                    "password": "TestOnlyPassword123!",
                },
            )
            assert free_reg.status_code == 201, free_reg.text
            free_user = free_reg.json()["user"]
            free_h = {"Authorization": f"Bearer {free_reg.json()['access_token']}"}
            assert free_user["membership_tier"] == "free"
            assert free_user["credits"] == 50

            # 2. 免费用户选 SVIP / 极速档位必须返回 403 MEMBERSHIP_REQUIRED
            for tier in ("svip", "turbo"):
                blocked = client.post(
                    "/api/v1/workbench/jobs",
                    headers=free_h,
                    json={
                        "template_id": "popup-quote",
                        "speed_tier": tier,
                        "script_text": "测试会员拦截：普通用户不应直接进入高优通道。",
                    },
                )
                assert blocked.status_code == 403, blocked.text
                assert blocked.json()["detail"]["code"] == "MEMBERSHIP_REQUIRED"

            # 3. 免费用户提交快速档位（扣 5 积分，异步 202）
            ok_fast = client.post(
                "/api/v1/workbench/jobs",
                headers=free_h,
                json={
                    "template_id": "popup-quote",
                    "speed_tier": "fast",
                    "script_text": "约束越多，作品越不平均。把世界观和节奏立起来，才能脱颖而出。",
                },
            )
            assert ok_fast.status_code == 202, ok_fast.text
            job_id = ok_fast.json()["id"]

            # 等待异步制作完成
            done_job = None
            for _ in range(40):
                jr = client.get(f"/api/v1/workbench/jobs/{job_id}", headers=free_h)
                assert jr.status_code == 200
                done_job = jr.json()
                if done_job["status"] == "completed":
                    break
                time.sleep(0.15)
            assert done_job is not None and done_job["status"] == "completed", done_job
            assert done_job["scene_spec"] is not None
            assert len(done_job["scene_spec"]["scenes"]) >= 2

            # 4. 局部修改文字内容（不扣积分，立即持久化）
            spec = done_job["scene_spec"]
            spec["scenes"][0]["headline"] = "局部改字已生效"
            patch_res = client.patch(
                f"/api/v1/workbench/jobs/{job_id}/spec",
                headers=free_h,
                json={"scene_spec": spec},
            )
            assert patch_res.status_code == 200, patch_res.text
            assert patch_res.json()["scene_spec"]["scenes"][0]["headline"] == "局部改字已生效"

            # 校验积分余额为 50 - 5 = 45
            cred = client.get("/api/v1/workbench/credits", headers=free_h).json()
            assert cred["credits"] == 45, cred

            # 5. 管理员扣掉 43 积分（余 2 积分），测试 402 INSUFFICIENT_CREDITS 拦截
            adj = client.post(
                f"/api/v1/admin/users/{free_user['id']}/credits",
                headers=admin_h,
                json={"delta": -43, "reason": "测试余额不足拦截"},
            )
            assert adj.status_code == 200 and adj.json()["user"]["credits"] == 2

            no_cred = client.post(
                "/api/v1/workbench/jobs",
                headers=free_h,
                json={
                    "template_id": "data-pulse",
                    "speed_tier": "fast",
                    "script_text": "余额仅剩 2 积分，无法发起 5 积分任务。",
                },
            )
            assert no_cred.status_code == 402, no_cred.text
            assert no_cred.json()["detail"]["code"] == "INSUFFICIENT_CREDITS"

            # 6. 管理员升级该用户为 SVIP 并充值 100 积分 → 极速档位立即放行
            up_m = client.patch(
                f"/api/v1/admin/users/{free_user['id']}",
                headers=admin_h,
                json={"membership_tier": "svip"},
            )
            assert up_m.status_code == 200 and up_m.json()["membership_tier"] == "svip"

            up_c = client.post(
                f"/api/v1/admin/users/{free_user['id']}/credits",
                headers=admin_h,
                json={"delta": 100, "reason": "SVIP 测试充值"},
            )
            assert up_c.status_code == 200 and up_c.json()["user"]["credits"] == 102

            turbo_ok = client.post(
                "/api/v1/workbench/jobs",
                headers=free_h,
                json={
                    "template_id": "tiktok-kinetic",
                    "speed_tier": "turbo",
                    "script_text": "升级 SVIP 后极速通道畅通无阻！一秒出片还能在线改字。",
                },
            )
            assert turbo_ok.status_code == 202, turbo_ok.text
            assert turbo_ok.json()["priority"] == 1

            print("ALL_WORKBENCH_CREDITS_TESTS_PASSED=True")
    finally:
        from app.database import engine

        engine.dispose()
        if test_db.exists():
            test_db.unlink()


if __name__ == "__main__":
    run_tests()
