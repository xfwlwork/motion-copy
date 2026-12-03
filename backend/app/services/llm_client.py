from __future__ import annotations

import json
import re
from typing import Any

import httpx

from ..config import settings


def is_llm_configured() -> bool:
    """检查是否已配置可用的 OpenAI 兼容模型接口密钥"""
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

    # 1. 直接解析
    try:
        parsed = json.loads(text)
        if isinstance(parsed, dict):
            return parsed
    except Exception:
        pass

    # 2. 剥离 Markdown 代码围栏
    fence_match = re.search(r"```(?:json)?\s*([\s\S]*?)\s*```", text, re.I)
    if fence_match:
        try:
            parsed = json.loads(fence_match.group(1).strip())
            if isinstance(parsed, dict):
                return parsed
        except Exception:
            pass

    # 3. 提取首个完整 {...} 片段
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
    # 兼容部分 OpenAI 代理返回多段 content 数组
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
) -> dict[str, Any] | None:
    """调用 OpenAI 兼容 Chat Completions 接口并返回解析后的 JSON dict；未配置或异常时返回 None。"""
    api_key = (settings.LLM_API_KEY or "").strip()
    if not api_key:
        return None

    url = _build_chat_completions_url(settings.LLM_API_BASE_URL)
    model = (settings.LLM_MODEL or "gpt-4o-mini").strip() or "gpt-4o-mini"
    req_timeout = timeout if timeout is not None else max(5.0, float(settings.LLM_TIMEOUT_SECONDS or 25.0))

    headers = {
        "Content-Type": "application/json",
        "Authorization": f"Bearer {api_key}",
    }
    base_payload: dict[str, Any] = {
        "model": model,
        "temperature": temperature,
        "max_tokens": max_tokens,
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt},
        ],
    }

    try:
        async with httpx.AsyncClient(timeout=req_timeout) as client:
            # 优先尝试 JSON Mode；若自定义兼容网关不支持 response_format（返回 400/422），自动降级重试
            payload_with_fmt = {
                **base_payload,
                "response_format": {"type": "json_object"},
            }
            res = await client.post(url, headers=headers, json=payload_with_fmt)
            if res.status_code in (400, 422):
                res = await client.post(url, headers=headers, json=base_payload)

            if res.status_code >= 400:
                print(
                    f"[MotionCopy LLM] 调用失败 status={res.status_code} model={model}"
                )
                return None

            data = res.json()
            if not isinstance(data, dict):
                return None
            raw_content = _extract_message_content(data)
            parsed = _extract_json_object(raw_content)
            if parsed is None:
                print(f"[MotionCopy LLM] 响应未包含合法 JSON 对象 model={model}")
            return parsed
    except Exception as exc:
        print(f"[MotionCopy LLM] 请求异常，已自动降级：{type(exc).__name__}")
        return None
