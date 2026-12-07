"""MotionCopy 后台 AI 模型池、在线连通测试、多模型等级限制与提示词一键测试回归测试"""
from __future__ import annotations

import os
import tempfile
from pathlib import Path
from unittest.mock import AsyncMock, patch

import httpx
from fastapi.testclient import TestClient


def run_tests() -> None:
    with tempfile.TemporaryDirectory() as tmp:
        db_path = Path(tmp) / "test_admin_ai.db"
        os.environ["DATABASE_URL"] = f"sqlite:///{db_path.as_posix()}"
        os.environ["ALLOW_PUBLIC_ADMIN_BOOTSTRAP"] = "true"
        os.environ["SEED_ADMIN_PASSWORD"] = " "
        os.environ["LLM_API_KEY"] = " "
        os.environ["OPENAI_API_KEY"] = " "

        from app.main import app
        from app.services import llm_client, workbench_engine

        with TestClient(app) as client:
            # 1. 注册 admin (svip) 与普通 free 用户
            admin_reg = client.post(
                "/api/v1/auth/register",
                json={
                    "username": "ai_admin",
                    "email": "ai_admin@test.local",
                    "password": "TestOnlyPassword123!",
                },
            )
            assert admin_reg.status_code == 201, admin_reg.text
            admin_h = {"Authorization": f"Bearer {admin_reg.json()['access_token']}"}
            assert "ai:manage" in admin_reg.json()["user"]["permissions"]

            free_reg = client.post(
                "/api/v1/auth/register",
                json={
                    "username": "ai_free",
                    "email": "ai_free@test.local",
                    "password": "TestOnlyPassword123!",
                },
            )
            assert free_reg.status_code == 201, free_reg.text
            free_h = {"Authorization": f"Bearer {free_reg.json()['access_token']}"}

            # 普通用户无权访问后台 AI 配置（403）
            denied = client.get("/api/v1/admin/ai/models", headers=free_h)
            assert denied.status_code == 403, denied.text

            # 2. 管理员新增两个模型：Free 基础模型 & SVIP 高阶模型
            m_free_res = client.post(
                "/api/v1/admin/ai/models",
                headers=admin_h,
                json={
                    "name": "基础极速模型",
                    "provider_label": "自建网关",
                    "base_url": "https://mock-free.local/v1",
                    "api_key": "sk-free-secret-key-1234",
                    "model_id": "gpt-4o-mini",
                    "min_membership_tier": "free",
                    "is_enabled": True,
                    "is_default": True,
                    "description": "免费全员可用",
                },
            )
            assert m_free_res.status_code == 201, m_free_res.text
            m_free = m_free_res.json()
            assert m_free["has_api_key"] is True
            assert "sk-free-secret-key-1234" not in str(m_free)
            assert m_free["api_key_masked"] == "sk-f****1234"

            m_svip_res = client.post(
                "/api/v1/admin/ai/models",
                headers=admin_h,
                json={
                    "name": "旗舰推理模型",
                    "provider_label": "OpenAI",
                    "base_url": "https://mock-svip.local/v1",
                    "api_key": "sk-svip-secret-key-9999",
                    "model_id": "gpt-4.1",
                    "min_membership_tier": "svip",
                    "is_enabled": True,
                    "is_default": False,
                    "description": "SVIP 专属高质量拆镜",
                },
            )
            assert m_svip_res.status_code == 201, m_svip_res.text
            m_svip = m_svip_res.json()

            # 编辑模型时 api_key 留空，不应清空原有密钥
            patch_res = client.patch(
                f"/api/v1/admin/ai/models/{m_free['id']}",
                headers=admin_h,
                json={"description": "更新后的简介", "api_key": ""},
            )
            assert patch_res.status_code == 200
            assert patch_res.json()["has_api_key"] is True
            assert patch_res.json()["api_key_masked"] == "sk-f****1234"

            # 3. 模型在线连通性测试（Mock 成功 & Mock 401 失败）
            async def mock_ok_post(self, url, headers=None, json=None):  # noqa: A002
                assert headers["Authorization"] == "Bearer sk-free-secret-key-1234"
                return httpx.Response(
                    200,
                    json={
                        "choices": [
                            {"message": {"content": '{"status":"ok","reply":"连接成功"}'}}
                        ]
                    },
                    request=httpx.Request("POST", url),
                )

            with patch.object(httpx.AsyncClient, "post", new=mock_ok_post):
                test_ok = client.post(
                    "/api/v1/admin/ai/models/test",
                    headers=admin_h,
                    json={"model_config_id": m_free["id"]},
                )
                assert test_ok.status_code == 200, test_ok.text
                assert test_ok.json()["ok"] is True

            # 确认测试结果已持久化到模型列表
            listed = client.get("/api/v1/admin/ai/models", headers=admin_h).json()
            free_item = next(x for x in listed if x["id"] == m_free["id"])
            assert free_item["last_test_status"] == "ok"
            assert free_item["last_test_latency_ms"] is not None

            async def mock_err_post(self, url, headers=None, json=None):  # noqa: A002
                return httpx.Response(
                    401,
                    json={"error": {"message": "Invalid API Key"}},
                    request=httpx.Request("POST", url),
                )

            with patch.object(httpx.AsyncClient, "post", new=mock_err_post):
                test_err = client.post(
                    "/api/v1/admin/ai/models/test",
                    headers=admin_h,
                    json={
                        "base_url": "https://mock-bad.local/v1",
                        "api_key": "sk-bad-key",
                        "model_id": "bad-model",
                    },
                )
                assert test_err.status_code == 200
                assert test_err.json()["ok"] is False
                assert "401" in (test_err.json()["error"] or "")

            # 4. 工作台 presets 仅暴露脱敏公开字段，Free 用户选 SVIP 模型被 403 拦截
            presets = client.get("/api/v1/workbench/presets").json()
            assert len(presets["models"]) == 2
            assert all("api_key" not in m and "base_url" not in m for m in presets["models"])

            blocked_script = client.post(
                "/api/v1/workbench/ai-script",
                headers=free_h,
                json={
                    "topic": "测试会员模型拦截",
                    "template_id": "popup-quote",
                    "model_id": m_svip["id"],
                },
            )
            assert blocked_script.status_code == 403, blocked_script.text
            assert blocked_script.json()["detail"]["code"] == "MEMBERSHIP_REQUIRED"

            blocked_job = client.post(
                "/api/v1/workbench/jobs",
                headers=free_h,
                json={
                    "template_id": "popup-quote",
                    "speed_tier": "fast",
                    "script_text": "普通用户不应使用 SVIP 专属模型发起任务。",
                    "model_id": m_svip["id"],
                },
            )
            assert blocked_job.status_code == 403, blocked_job.text
            assert blocked_job.json()["detail"]["code"] == "MEMBERSHIP_REQUIRED"
            # 拦截后积分未被扣除（仍为 50）
            assert client.get("/api/v1/workbench/credits", headers=free_h).json()["credits"] == 50

            # 5. 提示词配置保存、一键测试与恢复默认
            prompts_before = client.get("/api/v1/admin/ai/prompts", headers=admin_h).json()
            assert {p["key"] for p in prompts_before} == {
                "script_writer",
                "scene_storyboard",
                "director_planner",
                "director_shot_coder",
            }

            custom_prompt = (
                "你是自定义口播专家，请仅返回 JSON："
                '{"scriptText":"口播","recommendedTemplateId":"popup-quote","recommendedAccent":"#2563EB","reason":"理由"}'
            )
            saved_p = client.put(
                "/api/v1/admin/ai/prompts/script_writer",
                headers=admin_h,
                json={"system_prompt": custom_prompt},
            )
            assert saved_p.status_code == 200, saved_p.text
            assert saved_p.json()["is_customized"] is True
            assert saved_p.json()["system_prompt"] == custom_prompt

            with patch.object(
                workbench_engine,
                "chat_json",
                new=AsyncMock(
                    return_value={
                        "scriptText": "一键测试成功！三步做出高级动效，效率翻倍。",
                        "recommendedTemplateId": "story-timeline",
                        "recommendedAccent": "#6366F1",
                        "reason": "三步结构适合时间轴",
                    }
                ),
            ):
                p_test = client.post(
                    "/api/v1/admin/ai/prompts/test",
                    headers=admin_h,
                    json={
                        "key": "script_writer",
                        "system_prompt": custom_prompt,
                        "topic": "三步上手 MotionCopy",
                        "template_id": "popup-quote",
                        "model_config_id": m_svip["id"],
                    },
                )
                assert p_test.status_code == 200, p_test.text
                pt_body = p_test.json()
                assert pt_body["ok"] is True
                assert pt_body["model_name"] == "旗舰推理模型"
                assert pt_body["recommended_template_id"] == "story-timeline"

            reset_p = client.put(
                "/api/v1/admin/ai/prompts/script_writer",
                headers=admin_h,
                json={"reset_to_default": True},
            )
            assert reset_p.status_code == 200
            assert reset_p.json()["is_customized"] is False

            # 删除默认模型后，剩余启用模型自动晋升默认
            del_res = client.delete(
                f"/api/v1/admin/ai/models/{m_free['id']}", headers=admin_h
            )
            assert del_res.status_code == 200
            after_list = client.get("/api/v1/admin/ai/models", headers=admin_h).json()
            assert len(after_list) == 1 and after_list[0]["is_default"] is True

        from app.database import engine

        engine.dispose()

    print("ALL_ADMIN_AI_CONFIG_TESTS_PASSED=True")


if __name__ == "__main__":
    run_tests()
