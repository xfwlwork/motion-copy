"""MotionCopy V2.0 多线程 AI 导演引擎回归测试：静态安全校验、并发生成、Overrides 隔离与单镜重绘"""
from __future__ import annotations

import json
import os
import time
from pathlib import Path
from fastapi.testclient import TestClient


def _test_static_security_validator() -> None:
    from app.services.director_engine import MAX_SHOT_CODE_BYTES, validate_shot_code

    valid_code = """
    window.film = {
      slots: { headline: { type: "text", label: "标题", default: "Hello" } },
      frame(ctx, t, duration, props, helpers) {
        ctx.fillStyle = "#000";
        ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
      }
    };
    """
    ok, msg = validate_shot_code(valid_code)
    assert ok, f"合法代码不应被拦截: {msg}"

    # 1. 拦截各类危险 API
    dangerous_cases = [
        'window.film = { frame(ctx){ fetch("https://evil.com"); } };',
        'window.film = { frame(ctx){ localStorage.getItem("token"); } };',
        'window.film = { frame(ctx){ console.log(document.cookie); } };',
        'window.film = { frame(ctx){ eval("1+1"); } };',
        'window.film = { frame(ctx){ setInterval(() => {}, 10); } };',
        'window.film = { frame(ctx){ window.parent.postMessage("x", "*"); } };',
        'window.film = { frame(ctx){ new WebSocket("wss://evil.com"); } };',
    ]
    for bad in dangerous_cases:
        ok, reason = validate_shot_code(bad)
        assert not ok, f"危险代码未被拦截: {bad}"
        assert "安全拦截" in reason, reason

    # 2. 拦截超长代码
    oversized = "window.film = { frame(ctx){} }; //" + ("a" * (MAX_SHOT_CODE_BYTES + 10))
    ok, reason = validate_shot_code(oversized)
    assert not ok and "上限" in reason

    # 3. 拦截缺少协议入口的代码
    ok, reason = validate_shot_code("function render() {}")
    assert not ok and "window.film" in reason

    # 4. 校验 3D Three.js 模式必须包含 init() 与 frame()
    bad_3d = 'window.film = { mode: "three", frame(st, t) {} };'
    ok, reason = validate_shot_code(bad_3d)
    assert not ok and "init" in reason

    good_3d = 'window.film = { mode: "three", init(THREE){ return {}; }, frame(st, t) {} };'
    ok, msg = validate_shot_code(good_3d)
    assert ok, f"合法 3D 代码不应被拦截: {msg}"


def run_tests() -> None:
    test_db = Path(__file__).resolve().parent.parent / "data" / "test_director.db"
    if test_db.exists():
        test_db.unlink()
    os.environ["DATABASE_URL"] = f"sqlite:///{test_db.as_posix()}"
    os.environ["LLM_API_KEY"] = ""

    from app.config import settings
    settings.LLM_API_KEY = ""

    _test_static_security_validator()

    from app.database import SessionLocal
    from app.main import app
    from app.models import WorkbenchJob

    try:
        with TestClient(app) as client:
            # 1. 注册 admin(svip, 500分) 与 free(50分)
            admin_reg = client.post(
                "/api/v1/auth/register",
                json={
                    "username": "dir_admin",
                    "email": "dir_admin@test.local",
                    "password": "TestOnlyPassword123!",
                },
            )
            assert admin_reg.status_code == 201, admin_reg.text
            admin_h = {"Authorization": f"Bearer {admin_reg.json()['access_token']}"}

            free_reg = client.post(
                "/api/v1/auth/register",
                json={
                    "username": "dir_free",
                    "email": "dir_free@test.local",
                    "password": "TestOnlyPassword123!",
                },
            )
            assert free_reg.status_code == 201, free_reg.text
            free_h = {"Authorization": f"Bearer {free_reg.json()['access_token']}"}

            # 2. 校验 3D Motion.md 风格列表接口
            styles_resp = client.get("/api/v1/workbench/motion-styles")
            assert styles_resp.status_code == 200, styles_resp.text
            styles_data = styles_resp.json()
            style_ids = {s["id"] for s in styles_data["styles"]}
            assert {"3d-cyber-city", "3d-obsidian-product", "3d-isometric-world", "3d-popup-stage"} <= style_ids
            assert styles_data["pricing"]["fast"] == 15
            assert styles_data["pricing"]["regen"]["free"] == 3
            assert styles_data["pricing"]["regen"]["svip"] == 1

            # 3. 免费用户选 turbo 通道必须被 403 拦截
            blocked = client.post(
                "/api/v1/workbench/director/jobs",
                headers=free_h,
                json={
                    "motion_style_id": "3d-cyber-city",
                    "speed_tier": "turbo",
                    "script_text": "第一步拆解剧本；第二步并发构建 3D 场景；第三步在线预览导出。",
                },
            )
            assert blocked.status_code == 403, blocked.text
            assert blocked.json()["detail"]["code"] == "MEMBERSHIP_REQUIRED"

            # 4. 免费用户创建多线程 AI 3D 导演任务（扣 15 积分，剩余 35）
            create_resp = client.post(
                "/api/v1/workbench/director/jobs",
                headers=free_h,
                json={
                    "motion_style_id": "3d-cyber-city",
                    "speed_tier": "fast",
                    "aspect_ratio": "16:9",
                    "resolution": "720p",
                    "target_duration": 12,
                    "script_text": "告别平平无奇的 PPT 模板；多线程 AI 导演直接构建真 3D 都市与电影运镜；改字调色零等待，还能单镜对话重绘。",
                },
            )
            assert create_resp.status_code == 202, create_resp.text
            created = create_resp.json()
            assert created["template_id"] == "director:3d-cyber-city"
            assert created["credits_cost"] == 15
            job_id = created["id"]

            # 等待多线程任务完成
            done_job = None
            for _ in range(60):
                r = client.get(f"/api/v1/workbench/jobs/{job_id}", headers=free_h)
                assert r.status_code == 200
                done_job = r.json()
                if done_job["status"] in ("completed", "failed"):
                    break
                time.sleep(0.1)

            assert done_job is not None and done_job["status"] == "completed", done_job
            spec = done_job["scene_spec"]
            assert spec["version"] == 2
            assert spec["engineMode"] == "director"
            assert abs(spec["totalDurationSec"] - 12.0) <= 0.2
            shots = spec["shots"]
            assert 2 <= len(shots) <= 4
            for sh in shots:
                assert sh["status"] == "ready"
                assert "window.film" in sh["code"]
                assert 'mode: "three"' in sh["code"]
                assert "THREE.PerspectiveCamera" in sh["code"]
                assert "headline" in sh["slots"]

            # 验证积分扣减正确（50 - 15 = 35）
            credits_after_create = client.get("/api/v1/workbench/credits", headers=free_h).json()["credits"]
            assert credits_after_create == 35, credits_after_create

            # 5. 测试人工微调隔离层 Overrides（0 积分消耗）
            target_shot_id = shots[0]["id"]
            ov_resp = client.patch(
                f"/api/v1/workbench/jobs/{job_id}/shots/{target_shot_id}/overrides",
                headers=free_h,
                json={
                    "overrides": {
                        "headline": "手动精修后的 3D 电影片名",
                        "accent": "#F43F5E",
                    },
                    "duration_sec": 4.5,
                },
            )
            assert ov_resp.status_code == 200, ov_resp.text
            ov_spec = ov_resp.json()["scene_spec"]
            assert ov_spec["shots"][0]["overrides"]["headline"] == "手动精修后的 3D 电影片名"
            assert ov_spec["shots"][0]["durationSec"] == 4.5
            assert client.get("/api/v1/workbench/credits", headers=free_h).json()["credits"] == 35

            # 6. 测试单镜局部对话重绘（切换 3D 立体书舞台，保留 overrides，free 扣 3 积分 -> 剩余 32）
            regen_resp = client.post(
                f"/api/v1/workbench/jobs/{job_id}/shots/{target_shot_id}/regenerate",
                headers=free_h,
                json={
                    "instruction": "把这一镜切换为 3D 立体书折叠舞台，暖阳软阴影与朱砂红",
                    "keep_slots": True,
                },
            )
            assert regen_resp.status_code == 200, regen_resp.text
            regen_spec = regen_resp.json()["scene_spec"]
            regen_shot = regen_spec["shots"][0]
            assert regen_shot["revision"] == 2
            assert regen_shot["overrides"]["headline"] == "手动精修后的 3D 电影片名"
            assert regen_shot["overrides"]["accent"] == "#F43F5E"
            assert "#F4EDE1" in regen_shot["code"]  # 已响应“立体书” 3D 舞台重绘指令
            assert client.get("/api/v1/workbench/credits", headers=free_h).json()["credits"] == 32

            # 7. 测试失败镜头免费重试（0 积分）
            db = SessionLocal()
            try:
                row = db.query(WorkbenchJob).filter(WorkbenchJob.id == job_id).first()
                assert row is not None and row.scene_spec_json
                raw_spec = json.loads(row.scene_spec_json)
                raw_spec["shots"][1]["status"] = "failed"
                raw_spec["shots"][1]["errorMessage"] = "模拟单镜失败"
                row.scene_spec_json = json.dumps(raw_spec, ensure_ascii=False)
                db.commit()
            finally:
                db.close()

            retry_shot_id = shots[1]["id"]
            retry_resp = client.post(
                f"/api/v1/workbench/jobs/{job_id}/shots/{retry_shot_id}/regenerate",
                headers=free_h,
                json={"instruction": "重试该镜头", "keep_slots": True},
            )
            assert retry_resp.status_code == 200, retry_resp.text
            assert retry_resp.json()["scene_spec"]["shots"][1]["status"] == "ready"
            # 失败重试不扣积分，余额仍为 32
            assert client.get("/api/v1/workbench/credits", headers=free_h).json()["credits"] == 32

            # 8. SVIP 管理员支持 turbo 通道（扣 20 分，6 并发上限，支持最多 8 镜）
            svip_resp = client.post(
                "/api/v1/workbench/director/jobs",
                headers=admin_h,
                json={
                    "motion_style_id": "paper-stopmotion",
                    "speed_tier": "turbo",
                    "aspect_ratio": "9:16",
                    "resolution": "1080p",
                    "script_text": "第一幕定格开场；第二幕拆解纸艺；第三幕点亮重点；第四幕震撼收尾。",
                },
            )
            assert svip_resp.status_code == 202, svip_resp.text
            svip_id = svip_resp.json()["id"]
            for _ in range(60):
                sr = client.get(f"/api/v1/workbench/jobs/{svip_id}", headers=admin_h).json()
                if sr["status"] in ("completed", "failed"):
                    assert sr["status"] == "completed", sr
                    assert sr["scene_spec"]["aspectRatio"] == "9:16"
                    assert sr["scene_spec"]["width"] == 1080
                    assert sr["scene_spec"]["height"] == 1920
                    assert sr["scene_spec"]["watermark"] is False
                    break
                time.sleep(0.1)

        print("ALL DIRECTOR ENGINE TESTS PASSED!")
    finally:
        from app.database import engine
        engine.dispose()
        if test_db.exists():
            test_db.unlink()


if __name__ == "__main__":
    run_tests()
