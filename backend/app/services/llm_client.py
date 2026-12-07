from __future__ import annotations

import asyncio
import json
import re
import time
from typing import Any

import httpx

from ..config import settings
from .http_pool import http_pool

# 记忆不支持 response_format={"type":"json_object"} 的 (base_url, model) 组合（TTL 1 小时）
_NO_JSON_FORMAT_MODELS: dict[tuple[str, str], float] = {}
_NO_JSON_FORMAT_TTL = 3600.0


def mask_api_key(api_key: str | None) -> str:
    """对密钥执行严格脱敏（仅展示首尾极少字符）"""
    clean = (api_key or "").strip()
    if not clean:
        return ""
    if len(clean) <= 8:
        return "*" * len(clean)
    return f"{clean[:4]}****{clean[-4:]}"


def is_llm_configured() -> bool:
    """检查环境变量是否配置了 OpenAI 兼容模型密钥"""
    return bool((settings.LLM_API_KEY or "").strip())


def _build_chat_completions_url(base_url: str) -> str:
    clean = (base_url or "https://api.openai.com/v1").strip().rstrip("/")
    if clean.endswith("/chat/completions"):
        return clean
    return f"{clean}/chat/completions"


def _extract_json_object(raw_text: str) -> dict[str, Any] | None:
    """容错解析 LLM 输出的 JSON 对象（兼容 ```json 代码块与前后缀说明文字）"""
    text = (raw_text or "").strip()
    if not text:
        return None

    try:
        parsed = json.loads(text)
        if isinstance(parsed, dict):
            return parsed
    except Exception:
        pass

    fence_match = re.search(r"```(?:json)?\s*([\s\S]*?)\s*```", text, re.I)
    if fence_match:
        try:
            parsed = json.loads(fence_match.group(1).strip())
            if isinstance(parsed, dict):
                return parsed
        except Exception:
            pass

    start = text.find("{")
    end = text.rfind("}")
    if start != -1 and end > start:
        try:
            parsed = json.loads(text[start : end + 1])
            if isinstance(parsed, dict):
                return parsed
        except Exception:
            pass

    return None


def _extract_message_content(data: dict[str, Any]) -> str:
    choices = data.get("choices")
    if not isinstance(choices, list) or not choices:
        return ""
    msg = choices[0].get("message") if isinstance(choices[0], dict) else None
    if not isinstance(msg, dict):
        return ""
    content = msg.get("content")
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        parts: list[str] = []
        for item in content:
            if isinstance(item, dict) and isinstance(item.get("text"), str):
                parts.append(item["text"])
        return "\n".join(parts)
    return ""


async def chat_json(
    *,
    system_prompt: str,
    user_prompt: str,
    temperature: float = 0.4,
    max_tokens: int = 1600,
    timeout: float | None = None,
    base_url: str | None = None,
    api_key: str | None = None,
    model: str | None = None,
) -> dict[str, Any] | None:
    """调用 OpenAI 兼容 Chat Completions 接口并返回解析后的 JSON dict；支持按次覆盖端点、密钥与模型。"""
    resolved_key = (api_key if api_key is not None else settings.LLM_API_KEY or "").strip()
    if not resolved_key:
        return None

    resolved_base = (
        base_url if base_url is not None else settings.LLM_API_BASE_URL
    ) or "https://api.openai.com/v1"
    url = _build_chat_completions_url(resolved_base)
    resolved_model = (
        (model if model is not None else settings.LLM_MODEL) or "gpt-4o-mini"
    ).strip() or "gpt-4o-mini"
    req_timeout = (
        timeout
        if timeout is not None
        else max(5.0, float(settings.LLM_TIMEOUT_SECONDS or 25.0))
    )

    headers = {
        "Content-Type": "application/json",
        "Authorization": f"Bearer {resolved_key}",
    }
    base_payload: dict[str, Any] = {
        "model": resolved_model,
        "temperature": temperature,
        "max_tokens": max_tokens,
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt},
        ],
    }

    try:
        client = http_pool.get_client()
        model_key = (url, resolved_model)
        now = time.monotonic()
        skip_json_fmt = _NO_JSON_FORMAT_MODELS.get(model_key, 0.0) > now

        async def _post_once(payload_body: dict[str, Any]) -> httpx.Response:
            for attempt in range(2):
                try:
                    resp = await asyncio.wait_for(
                        client.post(url, headers=headers, json=payload_body),
                        timeout=req_timeout,
                    )
                    if resp.status_code in (429, 502, 503) and attempt == 0:
                        await asyncio.sleep(0.5)
                        continue
                    return resp
                except (httpx.ConnectError, httpx.ReadTimeout, asyncio.TimeoutError):
                    if attempt == 0:
                        await asyncio.sleep(0.5)
                        continue
                    raise
            raise RuntimeError("unreachable")

        if skip_json_fmt:
            res = await _post_once(base_payload)
        else:
            payload_with_fmt = {
                **base_payload,
                "response_format": {"type": "json_object"},
            }
            res = await _post_once(payload_with_fmt)
            if res.status_code in (400, 422):
                _NO_JSON_FORMAT_MODELS[model_key] = time.monotonic() + _NO_JSON_FORMAT_TTL
                res = await _post_once(base_payload)

        if res.status_code >= 400:
            print(
                f"[MotionCopy LLM] 调用失败 status={res.status_code} model={resolved_model}"
            )
            return None

        data = res.json()
        if not isinstance(data, dict):
            return None
        raw_content = _extract_message_content(data)
        parsed = _extract_json_object(raw_content)
        if parsed is None:
            print(
                f"[MotionCopy LLM] 响应未包含合法 JSON 对象 model={resolved_model}"
            )
        return parsed
    except Exception as exc:
        print(f"[MotionCopy LLM] 请求异常，已自动降级：{type(exc).__name__}")
        return None


async def test_llm_connection(
    *,
    base_url: str,
    api_key: str,
    model: str,
    timeout: float = 20.0,
) -> dict[str, Any]:
    """在线测试指定 OpenAI 兼容模型接口的连通性，返回详细结果与毫秒级延迟。"""
    clean_key = (api_key or "").strip()
    clean_model = (model or "").strip()
    clean_base = (base_url or "").strip()

    if not clean_base or not clean_model:
        return {
            "ok": False,
            "latency_ms": 0,
            "model_id": clean_model,
            "reply_preview": None,
            "error": "请先填写完整的接口地址（Base URL）与模型 ID",
        }
    if not clean_key:
        return {
            "ok": False,
            "latency_ms": 0,
            "model_id": clean_model,
            "reply_preview": None,
            "error": "缺少 API Key，无法发起鉴权请求",
        }

    url = _build_chat_completions_url(clean_base)
    headers = {
        "Content-Type": "application/json",
        "Authorization": f"Bearer {clean_key}",
    }
    payload: dict[str, Any] = {
        "model": clean_model,
        "temperature": 0.1,
        "max_tokens": 64,
        "messages": [
            {
                "role": "system",
                "content": '你是连通性测试助手，请仅回复合法 JSON：{"status":"ok","reply":"连接成功"}',
            },
            {"role": "user", "content": "ping"},
        ],
    }

    started = time.perf_counter()
    try:
        client = http_pool.get_client()
        res = await asyncio.wait_for(
            client.post(url, headers=headers, json=payload),
            timeout=max(5.0, float(timeout)),
        )
        latency_ms = int((time.perf_counter() - started) * 1000)

        if res.status_code >= 400:
            err_detail = ""
            try:
                err_json = res.json()
                if isinstance(err_json, dict):
                    err_obj = err_json.get("error")
                    if isinstance(err_obj, dict):
                        err_detail = str(err_obj.get("message") or "")
                    elif isinstance(err_obj, str):
                        err_detail = err_obj
                    else:
                        err_detail = str(err_json.get("detail") or err_json.get("message") or "")
            except Exception:
                err_detail = res.text[:160]
            hint = f"HTTP {res.status_code}"
            if err_detail:
                hint = f"{hint}：{err_detail[:180]}"
            return {
                "ok": False,
                "latency_ms": latency_ms,
                "model_id": clean_model,
                "reply_preview": None,
                "error": hint,
            }

        data = res.json()
        raw_text = _extract_message_content(data) if isinstance(data, dict) else ""
        if not raw_text.strip():
            return {
                "ok": False,
                "latency_ms": latency_ms,
                "model_id": clean_model,
                "reply_preview": None,
                "error": "接口返回 HTTP 200，但未解析到有效 choices[0].message.content",
            }
        return {
            "ok": True,
            "latency_ms": latency_ms,
            "model_id": clean_model,
            "reply_preview": raw_text.strip()[:160],
            "error": None,
        }
    except (httpx.TimeoutException, asyncio.TimeoutError):
        latency_ms = int((time.perf_counter() - started) * 1000)
        return {
            "ok": False,
            "latency_ms": latency_ms,
            "model_id": clean_model,
            "reply_preview": None,
            "error": f"请求超时（超过 {int(timeout)}s），请检查接口地址或网络连通性",
        }
    except Exception as exc:
        latency_ms = int((time.perf_counter() - started) * 1000)
        return {
            "ok": False,
            "latency_ms": latency_ms,
            "model_id": clean_model,
            "reply_preview": None,
            "error": f"连接异常（{type(exc).__name__}）：{str(exc)[:140]}",
        }
