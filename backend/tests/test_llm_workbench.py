"""MotionCopy OpenAI 兼容 LLM 接入回归测试（全 Mock，零外网调用）"""
from __future__ import annotations

import asyncio
import json
import os
import tempfile
from pathlib import Path
from unittest.mock import AsyncMock, patch

import httpx
from fastapi.testclient import TestClient


def _make_response(status_code: int, body: dict) -> httpx.Response:
    return httpx.Response(
        status_code=status_code,
        json=body,
        request=httpx.Request("POST", "https://mock-llm.local/v1/chat/completions"),
    )


def run_tests() -> None:
    with tempfile.TemporaryDirectory() as tmp:
        db_path = Path(tmp) / "test_llm.db"
        os.environ["DATABASE_URL"] = f"sqlite:///{db_path.as_posix()}"
        os.environ["ALLOW_PUBLIC_ADMIN_BOOTSTRAP"] = "true"
        os.environ["SEED_ADMIN_PASSWORD"] = " "
        os.environ["LLM_API_BASE_URL"] = "https://mock-llm.local/v1"
        os.environ["LLM_API_KEY"] = "test-mock-key-only"
        os.environ["LLM_MODEL"] = "mock-gpt-test"

        from app.config import _load_layered_env, settings
        from app.services import crawler, llm_client, workbench_engine

        # 0. 验证分层 env 加载：backend/.env 空占位不会遮蔽根目录 .env.local 的有效值
        hi_env = Path(tmp) / "backend.env"
        lo_env = Path(tmp) / "root.env.local"
        hi_env.write_text("TEST_LAYER_KEY=\nTEST_OVERRIDE_KEY=from_backend\n", encoding="utf-8")
        lo_env.write_text(
            "TEST_LAYER_KEY=from_root_local\nTEST_OVERRIDE_KEY=from_root_local\n",
            encoding="utf-8",
        )
        os.environ.pop("TEST_LAYER_KEY", None)
        os.environ.pop("TEST_OVERRIDE_KEY", None)
        _load_layered_env([hi_env, lo_env])
        assert os.environ.get("TEST_LAYER_KEY") == "from_root_local"
        assert os.environ.get("TEST_OVERRIDE_KEY") == "from_backend"
        os.environ.pop("TEST_LAYER_KEY", None)
        os.environ.pop("TEST_OVERRIDE_KEY", None)

        # 同步 settings（若模块已提前导入）
        settings.LLM_API_BASE_URL = "https://mock-llm.local/v1"
        settings.LLM_API_KEY = "test-mock-key-only"
        settings.LLM_MODEL = "mock-gpt-test"

        # 1. 验证 response_format 400 自动重试 + Markdown ```json 围栏容错解析
        call_payloads: list[dict] = []

        async def mock_post_retry(self, url, headers=None, json=None):  # noqa: A002
            call_payloads.append(json or {})
            if len(call_payloads) == 1:
                assert "response_format" in (json or {})
                return _make_response(400, {"error": "response_format not supported"})
            assert "response_format" not in (json or {})
            return _make_response(
                200,
                {
                    "choices": [
                        {
                            "message": {
                                "content": '```json\n{"ok": true, "value": 42}\n```'
                            }
                        }
                    ]
                },
            )

        with patch.object(httpx.AsyncClient, "post", new=mock_post_retry):
            parsed = asyncio.run(
                llm_client.chat_json(
                    system_prompt="return json",
                    user_prompt="ping",
                )
            )
            assert parsed == {"ok": True, "value": 42}, parsed
            assert len(call_payloads) == 2

        # 2. 验证工作台 AI 智能拆镜（split-comparison 双栏结构）
        mock_ai_spec = {
            "globalTitle": "AI 智能对比拆镜",
            "scenes": [
                {
                    "kicker": "VS 01",
                    "leftLabel": "BEFORE · 手动剪辑",
                    "leftText": "逐帧调整 2 小时效率极低",
                    "rightLabel": "AFTER · AI 拆镜",
                    "rightText": "10 秒自动提炼核心亮点",
                    "durationSec": 3.4,
                },
                {
                    "kicker": "VS 02",
                    "leftLabel": "BEFORE · 返工困难",
                    "leftText": "改一个字要重新导出工程",
                    "rightLabel": "AFTER · 在线改字",
                    "rightText": "局部改字毫秒实时生效",
                    "durationSec": 3.0,
                },
            ],
        }
        with patch.object(
            workbench_engine,
            "chat_json",
            new=AsyncMock(return_value=mock_ai_spec),
        ):
            spec = asyncio.run(
                workbench_engine.build_scene_spec_with_ai(
                    template_id="split-comparison",
                    script_text="对比一下传统剪辑和 AI 拆镜的效率差距",
                    reference_image_url=None,
                    accent_color="#10B981",
                    speed_tier="svip",
                )
            )
            assert spec["generatedBy"] == "llm", spec
            assert spec["llmModel"] == "mock-gpt-test", spec
            assert len(spec["scenes"]) == 2
            assert spec["scenes"][0]["leftText"] == "逐帧调整 2 小时效率极低"
            assert spec["scenes"][0]["rightText"] == "10 秒自动提炼核心亮点"
            assert spec["totalDurationSec"] == 6.4

        # 3. 验证 LLM 超时/异常时自动降级到规则引擎（不报错、不丢分镜）
        with patch.object(
            workbench_engine,
            "chat_json",
            new=AsyncMock(return_value=None),
        ):
            fallback_spec = asyncio.run(
                workbench_engine.build_scene_spec_with_ai(
                    template_id="popup-quote",
                    script_text="第一句观点很清晰。第二句落地可执行。",
                    reference_image_url=None,
                    accent_color="#2563EB",
                    speed_tier="fast",
                )
            )
            assert fallback_spec["generatedBy"] == "rule", fallback_spec
            assert len(fallback_spec["scenes"]) == 2

        # 4. 验证后端采集器 LLM 中文总结
        with patch.object(
            crawler,
            "chat_json",
            new=AsyncMock(
                return_value={
                    "title": "像素小剧场对话动效模板",
                    "summary": "16-bit 复古像素风双人对话框动效，适合知识科普与趣味口播切片。",
                    "categories": ["场景叙事", "无效分类会被过滤"],
                    "styleTags": ["像素风", "对话小剧场"],
                }
            ),
        ):
            ai_sum = asyncio.run(
                crawler._summarize_crawled_repo_with_ai(
                    repo_full_name="demo/pixel-story",
                    description="Pixel dialogue video template",
                    framework="hyperframes",
                    tech_stack=["HTML", "Canvas"],
                    creative_intent="Retro RPG dialogue",
                    readme_excerpt="# Pixel Story",
                )
            )
            assert ai_sum is not None
            assert ai_sum["title"] == "像素小剧场对话动效模板"
            assert ai_sum["categories"] == ["场景叙事"]

        # 5. 验证 HTTP 接口：GET /workbench/presets 返回 aiEnabled + POST /workbench/ai-script
        from app.main import app

        with TestClient(app) as client:
            presets = client.get("/api/v1/workbench/presets")
            assert presets.status_code == 200
            p_json = presets.json()
            assert p_json["aiEnabled"] is True
            assert p_json["aiModel"] == "mock-gpt-test"

            reg = client.post(
                "/api/v1/auth/register",
                json={
                    "username": "llm_tester",
                    "email": "llm_tester@test.local",
                    "password": "TestOnlyPassword123!",
                },
            )
            assert reg.status_code == 201, reg.text
            headers = {"Authorization": f"Bearer {reg.json()['access_token']}"}

            mock_script_resp = {
                "scriptText": "第一步：明确核心卖点；第二步：用 AI 自动拆镜；第三步：一键导出成片发布。",
                "recommendedTemplateId": "story-timeline",
                "recommendedAccent": "#6366F1",
                "reason": "步骤型讲解最适合演进时间轴",
            }
            with patch.object(
                workbench_engine,
                "chat_json",
                new=AsyncMock(return_value=mock_script_resp),
            ):
                ai_res = client.post(
                    "/api/v1/workbench/ai-script",
                    headers=headers,
                    json={
                        "topic": "三步上手 AI 动效工作台",
                        "template_id": "popup-quote",
                        "auto_recommend_template": True,
                    },
                )
                assert ai_res.status_code == 200, ai_res.text
                body = ai_res.json()
                assert body["generated_by"] == "llm"
                assert body["recommended_template_id"] == "story-timeline"
                assert body["recommended_accent"] == "#6366F1"
                assert "第一步" in body["script_text"]

        from app.database import engine

        engine.dispose()

    print("ALL_LLM_WORKBENCH_TESTS_PASSED=True")


if __name__ == "__main__":
    run_tests()
