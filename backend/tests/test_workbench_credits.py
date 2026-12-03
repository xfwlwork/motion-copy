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

            # 7. 验证新增的 4 个标准模板预设与专属拆镜结构
            presets_res = client.get("/api/v1/workbench/presets")
            assert presets_res.status_code == 200, presets_res.text
            preset_ids = [t["id"] for t in presets_res.json()["templates"]]
            for expected_id in (
                "popup-quote",
                "data-pulse",
                "tiktok-kinetic",
                "split-comparison",
                "story-timeline",
                "audiogram-wave",
                "pixel-dialogue",
            ):
                assert expected_id in preset_ids, f"缺少模板预设: {expected_id}"

            new_cases = [
                (
                    "split-comparison",
                    "传统剪辑需要 2 小时，而模板 30 秒出片；以前改字很麻烦，现在毫秒生效。",
                    lambda s: s["aspectRatio"] == "16:9"
                    and bool(s["scenes"][0].get("leftText"))
                    and bool(s["scenes"][0].get("rightText")),
                ),
                (
                    "story-timeline",
                    "第一步：提炼核心观点；第二步：选定主题色；第三步：导出成片。",
                    lambda s: s["aspectRatio"] == "16:9"
                    and s["scenes"][0]["kicker"] == "第一步",
                ),
                (
                    "audiogram-wave",
                    "好内容值得被更多人听见，30 秒声波切片让播客完播率翻倍。",
                    lambda s: s["aspectRatio"] == "1:1"
                    and s["width"] == 960
                    and s["height"] == 960
                    and s["scenes"][0]["kicker"].startswith("EP."),
                ),
                (
                    "pixel-dialogue",
                    "小像素：还在手动 K 关键帧吗？助手：贴上对话就能出像素小剧场！",
                    lambda s: s["aspectRatio"] == "16:9"
                    and s["scenes"][0]["kicker"] == "小像素"
                    and s["scenes"][1]["kicker"] == "助手",
                ),
            ]
            for tpl_id, script, checker in new_cases:
                create_r = client.post(
                    "/api/v1/workbench/jobs",
                    headers=admin_h,
                    json={
                        "template_id": tpl_id,
                        "speed_tier": "turbo",
                        "script_text": script,
                    },
                )
                assert create_r.status_code == 202, create_r.text
                jid = create_r.json()["id"]
                finished = None
                for _ in range(40):
                    jr = client.get(f"/api/v1/workbench/jobs/{jid}", headers=admin_h)
                    assert jr.status_code == 200
                    finished = jr.json()
                    if finished["status"] == "completed":
                        break
                    time.sleep(0.1)
                assert finished is not None and finished["status"] == "completed", finished
                spec_data = finished["scene_spec"]
                assert spec_data is not None and checker(spec_data), (tpl_id, spec_data)

            # 8. 验证工作台任务分页、默认瘦身(include_spec=false)、筛选、搜索与删除控制
            page1 = client.get(
                "/api/v1/workbench/jobs?page=1&page_size=2&status=history",
                headers=admin_h,
            )
            assert page1.status_code == 200, page1.text
            p1_data = page1.json()
            assert p1_data["total"] == 4, p1_data
            assert p1_data["total_pages"] == 2, p1_data
            assert len(p1_data["items"]) == 2, p1_data
            assert all(it["scene_spec"] is None and it["has_spec"] is True for it in p1_data["items"]), p1_data

            page2 = client.get(
                "/api/v1/workbench/jobs?page=2&page_size=2&status=history",
                headers=admin_h,
            )
            assert page2.status_code == 200, page2.text
            p2_data = page2.json()
            assert len(p2_data["items"]) == 2, p2_data
            assert {it["id"] for it in p1_data["items"]}.isdisjoint(
                {it["id"] for it in p2_data["items"]}
            )

            # 传 include_spec=true 时返回完整 scene_spec
            with_spec = client.get(
                "/api/v1/workbench/jobs?page=1&page_size=1&include_spec=true",
                headers=admin_h,
            )
            assert with_spec.status_code == 200
            assert with_spec.json()["items"][0]["scene_spec"] is not None

            # 按模板与关键字筛选
            by_tpl = client.get(
                "/api/v1/workbench/jobs?template_id=pixel-dialogue",
                headers=admin_h,
            )
            assert by_tpl.status_code == 200
            assert by_tpl.json()["total"] == 1
            assert by_tpl.json()["items"][0]["template_id"] == "pixel-dialogue"

            by_q = client.get(
                "/api/v1/workbench/jobs?q=声波切片",
                headers=admin_h,
            )
            assert by_q.status_code == 200
            assert by_q.json()["total"] == 1
            assert by_q.json()["items"][0]["template_id"] == "audiogram-wave"

            # 他人无权删除（404）
            target_del_id = by_q.json()["items"][0]["id"]
            other_del = client.delete(
                f"/api/v1/workbench/jobs/{target_del_id}",
                headers=free_h,
            )
            assert other_del.status_code == 404, other_del.text

            # 本人删除已完成作品成功，总数减 1
            ok_del = client.delete(
                f"/api/v1/workbench/jobs/{target_del_id}",
                headers=admin_h,
            )
            assert ok_del.status_code == 200 and ok_del.json()["deleted_id"] == target_del_id
            after_del = client.get(
                "/api/v1/workbench/jobs?status=history",
                headers=admin_h,
            )
            assert after_del.json()["total"] == 3, after_del.json()

            # 制作中的任务不可删除（返回 409）
            slow_job = client.post(
                "/api/v1/workbench/jobs",
                headers=admin_h,
                json={
                    "template_id": "popup-quote",
                    "speed_tier": "fast",
                    "script_text": "测试进行中任务删除保护：制作尚未完成时应拦截删除。",
                },
            )
            assert slow_job.status_code == 202, slow_job.text
            slow_id = slow_job.json()["id"]
            conflict_del = client.delete(
                f"/api/v1/workbench/jobs/{slow_id}",
                headers=admin_h,
            )
            assert conflict_del.status_code == 409, conflict_del.text

            # 9. 验证自定义分辨率(1080p)与目标时长(15s)精确对齐
            presets_meta = client.get("/api/v1/workbench/presets").json()
            assert [r["id"] for r in presets_meta["resolutions"]] == [
                "480p",
                "720p",
                "1080p",
            ]
            assert any(d["seconds"] == 15 for d in presets_meta["durations"])

            hd_job = client.post(
                "/api/v1/workbench/jobs",
                headers=admin_h,
                json={
                    "template_id": "popup-quote",
                    "speed_tier": "turbo",
                    "script_text": "第一幕测试 1080p 超清分辨率；第二幕验证 15 秒精准时长对齐；第三幕导出矢量无损。",
                    "resolution": "1080p",
                    "target_duration": 15,
                },
            )
            assert hd_job.status_code == 202, hd_job.text
            hd_id = hd_job.json()["id"]
            hd_done = None
            for _ in range(40):
                jr = client.get(f"/api/v1/workbench/jobs/{hd_id}", headers=admin_h)
                assert jr.status_code == 200
                hd_done = jr.json()
                if hd_done["status"] == "completed":
                    break
                time.sleep(0.1)
            assert hd_done is not None and hd_done["status"] == "completed", hd_done
            hd_spec = hd_done["scene_spec"]
            assert hd_spec["resolution"] == "1080p", hd_spec
            assert hd_spec["width"] == 1920 and hd_spec["height"] == 1080, hd_spec
            assert hd_spec["designWidth"] == 1280 and hd_spec["designHeight"] == 720, hd_spec
            assert abs(hd_spec["totalDurationSec"] - 15.0) <= 0.15, hd_spec

            print("ALL_WORKBENCH_CREDITS_TESTS_PASSED=True")
    finally:
        from app.database import engine

        engine.dispose()
        if test_db.exists():
            test_db.unlink()


if __name__ == "__main__":
    run_tests()
