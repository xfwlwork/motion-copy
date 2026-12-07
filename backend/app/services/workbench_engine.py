from __future__ import annotations

import asyncio
import json
import re
from datetime import datetime, timezone
from typing import Any

from sqlalchemy.orm import Session

from ..config import settings
from ..database import SessionLocal
from ..models import CreditLog, User, WorkbenchJob
from .ai_config_service import (
    DEFAULT_SCENE_STORYBOARD_PROMPT,
    DEFAULT_SCRIPT_WRITER_PROMPT,
    RuntimeLlmConfig,
    get_effective_prompt,
    resolve_runtime_llm_config,
)
from .credit_service import change_user_credits, normalize_tier
from .director_engine import (
    is_director_template_id,
    parse_director_style_id,
    run_director_job,
)
from .event_bus import job_event_bus
from .llm_client import chat_json, is_llm_configured

WORKBENCH_TEMPLATES: dict[str, dict[str, Any]] = {
    "popup-quote": {
        "id": "popup-quote",
        "name": "定格纸艺金句卡",
        "category": "场景叙事",
        "aspectRatio": "16:9",
        "width": 1280,
        "height": 720,
        "fps": 24,
        "defaultAccent": "#2563EB",
        "description": "手工立体书定格质感 + 纸纹微抖动 + 多幕翻转金句，适合观点口播插片与知识类视频。",
        "sampleScript": "约束越多，作品越不平均。在内容泛滥的今天，不要只丢一句笼统的提示词；把世界观、时间跨度、画面风格和声音节奏一层层立起来，你的作品才能从平平无奇的纸面里真正脱颖而出。",
    },
    "data-pulse": {
        "id": "data-pulse",
        "name": "科技风数据增长卡片",
        "category": "信息图解",
        "aspectRatio": "16:9",
        "width": 1280,
        "height": 720,
        "fps": 30,
        "defaultAccent": "#38BDF8",
        "description": "自动识别口播中的关键数字与核心结论，生成高质感动态进度条与指标卡片，适合复盘与产品发布。",
        "sampleScript": "今年我们把动效制作耗时从 180 分钟压缩到了 3 分钟，效率提升 60 倍；团队周产出提升 420%，同时保持 98% 的品牌视觉一致性。",
    },
    "tiktok-kinetic": {
        "id": "tiktok-kinetic",
        "name": "竖屏口播高亮字幕",
        "category": "文字排版",
        "aspectRatio": "9:16",
        "width": 720,
        "height": 1280,
        "fps": 30,
        "defaultAccent": "#F59E0B",
        "description": "适配抖音/小红书/视频号 9:16 竖屏节奏，大字动态入场 + 关键词高亮框，支持叠加参考图氛围底衬。",
        "sampleScript": "做短视频最怕前 3 秒留不住人！与其花 2 小时在剪辑软件里手动 K 关键帧，不如直接选好标准动效模板，贴入口播文本一键出片，改字还能秒级生效。",
    },
    "split-comparison": {
        "id": "split-comparison",
        "name": "双栏对比卡片",
        "category": "信息图解",
        "aspectRatio": "16:9",
        "width": 1280,
        "height": 720,
        "fps": 30,
        "defaultAccent": "#10B981",
        "description": "自动识别口播中的新旧方案与观点反差，生成左右双栏对撞卡片 + 中央 VS 脉冲徽章，适合评测与避坑口播。",
        "sampleScript": "传统剪辑需要逐帧手调 2 小时，而标准动效模板只需 30 秒直接出片；以前改一个错别字就得重新导出整条工程，现在在线改字毫秒级实时生效；过去非专业设计很难做出统一质感，如今选好配色一键锁定品牌视觉。",
    },
    "story-timeline": {
        "id": "story-timeline",
        "name": "演进节点时间轴",
        "category": "场景叙事",
        "aspectRatio": "16:9",
        "width": 1280,
        "height": 720,
        "fps": 30,
        "defaultAccent": "#6366F1",
        "description": "自动提取口播中的年份、步骤与阶段节点，生成横向光束推进的时间轴动效，适合产品路线图与教程拆解。",
        "sampleScript": "第一步：明确核心观点，将冗长脚本精简为 3 到 5 句高密度表达；第二步：挑选契合情绪的动效模板与主题色板；第三步：贴入口播文案并一键生成结构化分镜；第四步：在线微调文字并导出 MP4 或 GIF 直接发布。",
    },
    "audiogram-wave": {
        "id": "audiogram-wave",
        "name": "播客声波字幕卡",
        "category": "文字排版",
        "aspectRatio": "1:1",
        "width": 960,
        "height": 960,
        "fps": 30,
        "defaultAccent": "#EC4899",
        "description": "1:1 方形播客切片专属画幅，旋转唱片封面 + 32 柱对称动态声波 + 逐句高亮字幕，支持上传封面参考图。",
        "sampleScript": "好内容值得被更多人听见，一段 30 秒的精华音频配上律动声波，完播率能直接翻倍。无论是播客金句切片，还是每日知识早报，都能一键生成高质感方形视觉卡。",
    },
    "pixel-dialogue": {
        "id": "pixel-dialogue",
        "name": "像素角色对话框",
        "category": "场景叙事",
        "aspectRatio": "16:9",
        "width": 1280,
        "height": 720,
        "fps": 24,
        "defaultAccent": "#22D3EE",
        "description": "复古 16-bit 像素夜空舞台 + 眨眼张嘴的像素角色 + RPG 打字机对话框，适合段子、日记与科普小剧场。",
        "sampleScript": "小像素：听说你还在通宵给视频手动加动画？助手：早就不用啦，现在贴一段对话就能自动生成像素小剧场！小像素：而且角色会跟着文字节奏眨眼说话，导出 GIF 发群里超有意思。",
    },
}

SPEED_TIER_CONFIG: dict[str, dict[str, Any]] = {
    "fast": {
        "id": "fast",
        "label": "快速",
        "credits": 5,
        "priority": 3,
        "requiresSvip": False,
        "minMembershipTier": "free",
        "resolution": "支持 1080p",
        "stepDelay": 0.9,
        "badge": "标准通道",
        "desc": "普通排队通道，免费用户每日签到即可轻松体验",
    },
    "svip": {
        "id": "svip",
        "label": "会员高优",
        "credits": 10,
        "priority": 2,
        "requiresSvip": True,
        "minMembershipTier": "pro",
        "resolution": "1080p 无水印",
        "stepDelay": 0.5,
        "badge": "高优插队",
        "desc": "Pro / SVIP 专享高优通道，支持 2 并发与去水印",
    },
    "turbo": {
        "id": "turbo",
        "label": "极速",
        "credits": 20,
        "priority": 1,
        "requiresSvip": True,
        "minMembershipTier": "svip",
        "resolution": "1080p 极速快道",
        "stepDelay": 0.25,
        "badge": "最高优快道",
        "desc": "SVIP 最高优先级独立快道，支持 3 并发极速出片",
    },
}

RESOLUTION_OPTIONS: list[dict[str, str]] = [
    {"id": "480p", "label": "480p", "desc": "轻量快传"},
    {"id": "720p", "label": "720p", "desc": "标准高清"},
    {"id": "1080p", "label": "1080p", "desc": "全高清"},
]

DURATION_OPTIONS: list[dict[str, Any]] = [
    {"id": "auto", "label": "智能时长", "seconds": None},
    {"id": "10", "label": "10s", "seconds": 10},
    {"id": "15", "label": "15s", "seconds": 15},
    {"id": "30", "label": "30s", "seconds": 30},
]

_RESOLUTION_DIMENSIONS: dict[str, dict[str, tuple[int, int]]] = {
    "16:9": {
        "480p": (854, 480),
        "720p": (1280, 720),
        "1080p": (1920, 1080),
    },
    "9:16": {
        "480p": (480, 854),
        "720p": (720, 1280),
        "1080p": (1080, 1920),
    },
    "1:1": {
        "480p": (540, 540),
        "720p": (960, 960),
        "1080p": (1080, 1080),
    },
}


def resolve_output_dimensions(
    aspect_ratio: str, resolution: str, fallback_w: int, fallback_h: int
) -> tuple[int, int]:
    ratio_map = _RESOLUTION_DIMENSIONS.get(aspect_ratio)
    if ratio_map and resolution in ratio_map:
        return ratio_map[resolution]
    return fallback_w, fallback_h


def _apply_target_duration(
    scenes: list[dict[str, Any]], target_duration: int | None
) -> float:
    """将各幕时长按文案字数权重精确对齐到用户选择的目标总时长（秒）。"""
    if not scenes:
        return float(target_duration or 6)
    if target_duration is None or target_duration <= 0:
        cursor = 0.0
        for s in scenes:
            dur = round(max(1.5, float(s.get("durationSec") or 3.0)), 2)
            s["startSec"] = round(cursor, 2)
            s["durationSec"] = dur
            cursor += dur
        return round(cursor, 2)

    weights = [
        max(
            6,
            len(str(s.get("headline") or ""))
            + len(str(s.get("subtitle") or ""))
            + 6,
        )
        for s in scenes
    ]
    total_w = float(sum(weights)) or 1.0
    target = float(target_duration)
    allocated = [round(max(1.2, target * (w / total_w)), 1) for w in weights]

    # 尾差精确吸收到最长的一幕，保证总时长与用户所选一致
    diff = round(target - sum(allocated), 1)
    if abs(diff) >= 0.05:
        max_idx = max(range(len(allocated)), key=lambda i: allocated[i])
        allocated[max_idx] = round(max(1.2, allocated[max_idx] + diff), 1)

    cursor = 0.0
    for idx, s in enumerate(scenes):
        s["startSec"] = round(cursor, 2)
        s["durationSec"] = allocated[idx]
        cursor += allocated[idx]
    return round(cursor, 2)


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def max_concurrency_for_user(membership_tier: str, speed_tier: str) -> int:
    tier = normalize_tier(membership_tier)
    if tier == "svip":
        return 3 if speed_tier == "turbo" else 2
    if tier == "pro":
        return 2
    return 1


def adjust_user_credits(
    db: Session,
    user: User,
    *,
    delta: int,
    reason: str,
    job_id: int | None = None,
    operator: str = "system",
    biz_type: str = "admin_adjust",
    idempotency_key: str | None = None,
) -> CreditLog:
    return change_user_credits(
        db,
        user,
        delta=delta,
        biz_type=biz_type,
        reason=reason,
        job_id=job_id,
        operator=operator,
        idempotency_key=idempotency_key,
    )


def _smart_split_headline_subtitle(text: str) -> tuple[str, str]:
    """智能拆分主标题与副标题，避免截断连续英文/数字，也不生硬拼接占位文案"""
    clean = re.sub(r"\s+", " ", text).strip()
    if len(clean) <= 16:
        return clean, ""

    # 优先按中文逗号/顿号/冒号拆成自然的两段
    split_p = re.split(r"[，,：:、]+", clean, maxsplit=1)
    if len(split_p) > 1 and split_p[0].strip() and split_p[1].strip():
        head = split_p[0].strip()
        sub = split_p[1].strip()
        if len(head) <= 28:
            return head, sub[:56]

    # 无标点长句：在 12~18 字符区间寻找不切断英文词/数字的安全断点
    cut = 16
    for i in range(min(18, len(clean) - 1), 10, -1):
        if clean[i] == " " or not (clean[i - 1].isascii() and clean[i - 1].isalnum() and clean[i].isascii() and clean[i].isalnum()):
            cut = i
            break
    return clean[:cut].strip(), clean[cut:].strip()[:56]


def _split_comparison_pair(text: str) -> tuple[str, str]:
    """将单幕对比文案智能拆成左栏（旧方案/痛点）与右栏（新方案/结论）"""
    clean = re.sub(r"\s+", " ", text).strip()
    # 优先匹配显式对比连接词
    for pat in (
        r"\s*(?:vs\.?|VS\.?|对比|相比|而现在|但是现在|但现在|不如|而不是)\s*",
        r"[，,]\s*(?:而|但是|但|现在|如今|反而|结果|其实|相比之下)\s*",
        r"[，,、]+",
    ):
        parts = re.split(pat, clean, maxsplit=1)
        if len(parts) == 2 and parts[0].strip() and parts[1].strip():
            return parts[0].strip()[:44], parts[1].strip()[:44]
    head, sub = _smart_split_headline_subtitle(clean)
    if sub:
        return head[:44], sub[:44]
    mid = max(1, len(clean) // 2)
    return clean[:mid].strip()[:44], clean[mid:].strip()[:44] or clean[:44]


def _extract_timeline_tag(text: str, idx: int) -> tuple[str, str]:
    """提取时间轴节点标签（如 2024 / 第一步 / Step 1 / Q1）并返回去除前缀后的正文"""
    clean = re.sub(r"\s+", " ", text).strip()
    m = re.match(
        r"^(第[一二三四五六七八九十\d]+[步阶段幕章节]|(?:STEP|Step|Phase|DAY|Day|Q)\s*\d+|\d{4}\s*年?(?:\d{1,2}月)?|\d{1,2}\s*月)\s*[：:、，,\-\s]*(.+)$",
        clean,
    )
    if m and m.group(2).strip():
        return m.group(1).strip()[:12], m.group(2).strip()
    return f"STEP 0{idx + 1}" if idx < 9 else f"STEP {idx + 1}", clean


def _extract_speaker_and_line(text: str, idx: int) -> tuple[str, str]:
    """提取像素对话框角色名与台词，支持 '角色：台词' 语法"""
    clean = re.sub(r"\s+", " ", text).strip()
    m = re.match(r"^([^\s：:，,。！？!?]{1,8})\s*[：:]\s*(.+)$", clean)
    if m and m.group(2).strip():
        return m.group(1).strip(), m.group(2).strip()
    default_speaker = "小像素" if idx % 2 == 0 else "助手"
    return default_speaker, clean


def build_scene_spec_from_script(
    template_id: str,
    script_text: str,
    reference_image_url: str | None,
    accent_color: str | None,
    speed_tier: str,
    resolution: str = "720p",
    target_duration: int | None = None,
) -> dict[str, Any]:
    """将口播文本/SRT 智能拆分为结构化可编辑分镜 JSON（SceneSpec）"""
    tpl = WORKBENCH_TEMPLATES[template_id]
    cleaned = re.sub(
        r"\d+\r?\n\d{2}:\d{2}:\d{2}[,.]\d{3}\s*-->\s*\d{2}:\d{2}:\d{2}[,.]\d{3}",
        "",
        script_text,
    )
    raw_sentences = [
        s.strip()
        for s in re.split(r"[。！？!?；;\n]+", cleaned)
        if s.strip()
    ]
    if not raw_sentences:
        raw_sentences = [script_text.strip() or "MotionCopy 在线动效预览"]

    # 30s 深度视频允许最多 7 幕，常规默认 2~5 幕高节奏镜头
    max_scenes = 7 if (target_duration is not None and target_duration >= 25) else 5
    chunks = raw_sentences[:max_scenes]
    if len(chunks) == 1 and len(chunks[0]) > 22:
        parts = [p.strip() for p in re.split(r"[，,、]+", chunks[0]) if p.strip()]
        if len(parts) >= 2:
            chunks = parts[:4]

    # 第一遍提取全部幕原始数值，按最大值动态归一化柱高，避免 % 101 导致大数值柱子变矮
    extracted_metrics: list[tuple[str, float]] = []
    for idx, text in enumerate(chunks):
        num_match = re.search(
            r"(\d+(?:,\d{3})*(?:\.\d+)?)\s*(%|倍|分钟|秒|万|元|条|天|小时|\+)?",
            text,
        )
        if num_match:
            raw_str = num_match.group(1)
            unit = num_match.group(2) or ""
            num_val = float(raw_str.replace(",", ""))
            extracted_metrics.append((f"{raw_str}{unit}", max(1.0, num_val)))
        else:
            fallback_pct = min(98, 45 + idx * 16)
            extracted_metrics.append((f"{fallback_pct}%", float(fallback_pct)))

    max_metric = max((v for _, v in extracted_metrics), default=100.0) or 100.0

    scenes: list[dict[str, Any]] = []
    duration_map = {
        "popup-quote": 3.2,
        "split-comparison": 3.2,
        "story-timeline": 3.0,
        "audiogram-wave": 3.0,
        "pixel-dialogue": 3.4,
    }
    sec_per_scene = duration_map.get(template_id, 2.6)
    cursor = 0.0

    for idx, text in enumerate(chunks):
        metric_val, raw_num = extracted_metrics[idx]
        # 动态映射到 28% ~ 100%，保留真实大小比例且不贴底
        metric_pct = max(28, min(100, round(28 + (raw_num / max_metric) * 72)))
        kicker = f"0{idx + 1}" if idx < 9 else f"{idx + 1}"
        body_text = text
        extra_fields: dict[str, Any] = {}

        if template_id == "split-comparison":
            left_text, right_text = _split_comparison_pair(text)
            headline = right_text
            subtitle = left_text
            extra_fields = {
                "leftLabel": "BEFORE · 传统方式",
                "leftText": left_text,
                "rightLabel": "AFTER · 推荐方案",
                "rightText": right_text,
            }
            kicker = f"VS 0{idx + 1}" if idx < 9 else f"VS {idx + 1}"
        elif template_id == "story-timeline":
            tag, body_text = _extract_timeline_tag(text, idx)
            kicker = tag
            headline, subtitle = _smart_split_headline_subtitle(body_text)
        elif template_id == "audiogram-wave":
            kicker = f"EP.0{idx + 1}" if idx < 9 else f"EP.{idx + 1}"
            headline, subtitle = _smart_split_headline_subtitle(body_text)
        elif template_id == "pixel-dialogue":
            speaker, line = _extract_speaker_and_line(text, idx)
            kicker = speaker
            headline, subtitle = _smart_split_headline_subtitle(line)
        else:
            headline, subtitle = _smart_split_headline_subtitle(body_text)

        scene_item: dict[str, Any] = {
            "id": f"scene-{idx + 1}",
            "index": idx + 1,
            "startSec": round(cursor, 2),
            "durationSec": sec_per_scene,
            "kicker": kicker,
            "headline": headline,
            "subtitle": subtitle,
            "highlight": metric_val if template_id == "data-pulse" else headline[:6],
            "metricValue": metric_val,
            "metricPercent": metric_pct,
        }
        scene_item.update(extra_fields)
        scenes.append(scene_item)
        cursor += sec_per_scene

    out_w, out_h = resolve_output_dimensions(
        tpl["aspectRatio"], resolution, tpl["width"], tpl["height"]
    )
    total_dur = _apply_target_duration(scenes, target_duration)

    return {
        "version": 1,
        "templateId": template_id,
        "templateName": tpl["name"],
        "aspectRatio": tpl["aspectRatio"],
        "resolution": resolution,
        "targetDurationSec": target_duration,
        "designWidth": tpl["width"],
        "designHeight": tpl["height"],
        "width": out_w,
        "height": out_h,
        "fps": tpl["fps"],
        "totalDurationSec": max(2.0, total_dur),
        "accentColor": accent_color or tpl["defaultAccent"],
        "watermark": speed_tier == "fast",
        "referenceImageUrl": reference_image_url,
        "globalTitle": chunks[0][:22],
        "generatedBy": "rule",
        "scenes": scenes,
    }


TEMPLATE_AI_GUIDANCE: dict[str, str] = {
    "popup-quote": (
        "模板为「定格纸艺金句卡」(16:9)。请提炼 3~4 幕高传播力观点金句："
        "每幕 kicker 为简短序号或主题标签(2~8字)，headline 为核心金句主标题(6~18字，短促有力)，"
        "subtitle 为展开解释的副文案(10~42字)。"
    ),
    "data-pulse": (
        "模板为「科技风数据增长卡片」(16:9)。请提炼 3~4 幕数据成果："
        "每幕 kicker 为序号(如 01)，headline 为核心增长结论(6~18字)，subtitle 为补充说明(10~40字)，"
        "metricValue 为最具冲击力的核心指标字符串(如 60倍 / 420% / 98% / 3分钟)，"
        "metricPercent 为 28~100 的整数以体现各幕数值相对高低。"
    ),
    "tiktok-kinetic": (
        "模板为「竖屏口播高亮字幕」(9:16)。面向短视频前 3 秒留人节奏，拆成 3~5 幕："
        "每幕 kicker 为短标签(2~8字)，headline 为高冲击大字钩子(6~16字)，subtitle 为补充口播字幕(8~36字)。"
    ),
    "split-comparison": (
        "模板为「双栏对比卡片」(16:9)。每幕呈现鲜明的旧痛点 vs 新亮点对撞，共 3~4 幕："
        "kicker 为 VS 01 / VS 02 等，leftLabel 为简短左栏标签(如 BEFORE · 传统方式)，"
        "leftText 为旧方案痛点(8~34字)，rightLabel 为右栏标签(如 AFTER · 推荐方案)，"
        "rightText 为新方案亮点(8~34字)，headline 填 rightText，subtitle 填 leftText。"
    ),
    "story-timeline": (
        "模板为「演进节点时间轴」(16:9)。按步骤、阶段或年份拆成 3~5 幕："
        "kicker 为简短节点标签(2~10字，如 第一步 / STEP 01 / 2026)，"
        "headline 为该阶段核心动作或里程碑(6~18字)，subtitle 为具体说明(10~40字)。"
    ),
    "audiogram-wave": (
        "模板为「播客声波字幕卡」(1:1)。拆成 3~4 幕播客金句切片："
        "kicker 为期号标签(如 EP.01)，headline 为播客金句主标题(6~18字)，"
        "subtitle 为下方同步口播字幕(10~42字)。"
    ),
    "pixel-dialogue": (
        "模板为「像素角色对话框」(16:9)。拆成 3~5 幕生动有趣的双人对话小剧场："
        "kicker 为说话角色名(2~6字，如 小像素 / 助手，或沿用原文角色名)，"
        "headline 为对话前半句(6~22字)，subtitle 为对话后半句(0~28字，可留空)。"
    ),
}

HEX_COLOR_RE = re.compile(r"^#[0-9A-Fa-f]{6}$")


def _normalize_ai_scenes(
    raw_scenes: Any,
    template_id: str,
    *,
    max_scenes: int = 5,
) -> list[dict[str, Any]] | None:
    if not isinstance(raw_scenes, list) or len(raw_scenes) == 0:
        return None

    duration_map = {
        "popup-quote": 3.2,
        "split-comparison": 3.2,
        "story-timeline": 3.0,
        "audiogram-wave": 3.0,
        "pixel-dialogue": 3.4,
    }
    default_dur = duration_map.get(template_id, 2.8)
    scenes: list[dict[str, Any]] = []
    cursor = 0.0

    for idx, item in enumerate(raw_scenes[:max_scenes]):
        if not isinstance(item, dict):
            continue

        left_text = str(item.get("leftText") or "").strip()[:44]
        right_text = str(item.get("rightText") or "").strip()[:44]
        headline = str(item.get("headline") or "").strip()[:40]
        subtitle = str(item.get("subtitle") or "").strip()[:60]

        if template_id == "split-comparison":
            if not right_text:
                right_text = headline
            if not left_text:
                left_text = subtitle
            if not right_text and not left_text:
                continue
            headline = right_text or left_text
            subtitle = left_text or right_text
        elif not headline:
            if subtitle:
                headline, subtitle = subtitle[:24], subtitle[24:]
            else:
                continue

        default_kicker = (
            f"VS 0{idx + 1}"
            if template_id == "split-comparison"
            else f"STEP 0{idx + 1}"
            if template_id == "story-timeline"
            else f"EP.0{idx + 1}"
            if template_id == "audiogram-wave"
            else ("小像素" if idx % 2 == 0 else "助手")
            if template_id == "pixel-dialogue"
            else f"0{idx + 1}"
        )
        kicker = str(item.get("kicker") or default_kicker).strip()[:12] or default_kicker

        raw_dur = item.get("durationSec")
        try:
            dur = float(raw_dur) if raw_dur is not None else default_dur
        except (TypeError, ValueError):
            dur = default_dur
        dur = round(max(2.2, min(4.8, dur)), 1)

        metric_val = str(item.get("metricValue") or "").strip()[:16]
        if not metric_val:
            metric_val = f"{min(98, 52 + idx * 14)}%"
        try:
            metric_pct = int(item.get("metricPercent"))
        except (TypeError, ValueError):
            metric_pct = min(98, 52 + idx * 14)
        metric_pct = max(28, min(100, metric_pct))

        highlight = str(item.get("highlight") or "").strip()[:16] or (
            metric_val if template_id == "data-pulse" else headline[:6]
        )

        scene_item: dict[str, Any] = {
            "id": f"scene-{len(scenes) + 1}",
            "index": len(scenes) + 1,
            "startSec": round(cursor, 2),
            "durationSec": dur,
            "kicker": kicker,
            "headline": headline,
            "subtitle": subtitle,
            "highlight": highlight,
            "metricValue": metric_val,
            "metricPercent": metric_pct,
        }
        if template_id == "split-comparison":
            scene_item.update(
                {
                    "leftLabel": str(item.get("leftLabel") or "BEFORE · 传统方式").strip()[:22],
                    "leftText": left_text or subtitle,
                    "rightLabel": str(item.get("rightLabel") or "AFTER · 推荐方案").strip()[:22],
                    "rightText": right_text or headline,
                }
            )
        scenes.append(scene_item)
        cursor += dur

    return scenes if scenes else None


async def build_scene_spec_with_ai(
    template_id: str,
    script_text: str,
    reference_image_url: str | None,
    accent_color: str | None,
    speed_tier: str,
    resolution: str = "720p",
    target_duration: int | None = None,
    runtime_llm: RuntimeLlmConfig | None = None,
    system_prompt_override: str | None = None,
) -> dict[str, Any]:
    """优先调用 OpenAI 兼容 LLM 进行智能拆镜与文案提炼，未配置或异常时才懒计算规则兜底分镜。"""
    def _build_fallback() -> dict[str, Any]:
        return build_scene_spec_from_script(
            template_id=template_id,
            script_text=script_text,
            reference_image_url=reference_image_url,
            accent_color=accent_color,
            speed_tier=speed_tier,
            resolution=resolution,
            target_duration=target_duration,
        )

    if runtime_llm is None and not is_llm_configured():
        return _build_fallback()

    tpl = WORKBENCH_TEMPLATES[template_id]
    max_scenes = 7 if (target_duration is not None and target_duration >= 25) else 5
    duration_hint = (
        f"目标视频总时长约 {target_duration} 秒，建议拆分 "
        f"{'5~7' if target_duration >= 25 else '3~5'} 幕并合理分配每幕 durationSec。"
        if target_duration
        else "请根据文案节奏自然拆分 3~5 幕。"
    )
    guidance = TEMPLATE_AI_GUIDANCE.get(template_id, "拆成 3~4 幕高节奏动效分镜。")
    base_sys_prompt = (system_prompt_override or "").strip() or DEFAULT_SCENE_STORYBOARD_PROMPT
    system_prompt = f"{base_sys_prompt}\n\n当前模板要求：\n{guidance}\n{duration_hint}"
    user_prompt = json.dumps(
        {
            "templateId": template_id,
            "templateName": tpl["name"],
            "aspectRatio": tpl["aspectRatio"],
            "resolution": resolution,
            "targetDurationSec": target_duration,
            "script": script_text[:3000],
        },
        ensure_ascii=False,
    )

    chat_kwargs: dict[str, Any] = {
        "system_prompt": system_prompt,
        "user_prompt": user_prompt,
        "temperature": 0.35,
        "max_tokens": 1600,
    }
    if runtime_llm is not None:
        chat_kwargs.update(
            {
                "base_url": runtime_llm.base_url,
                "api_key": runtime_llm.api_key,
                "model": runtime_llm.model_id,
                "timeout": runtime_llm.timeout_seconds,
            }
        )

    ai_data = await chat_json(**chat_kwargs)
    if not ai_data:
        return _build_fallback()

    normalized_scenes = _normalize_ai_scenes(
        ai_data.get("scenes"), template_id, max_scenes=max_scenes
    )
    if not normalized_scenes:
        return _build_fallback()

    total_dur = _apply_target_duration(normalized_scenes, target_duration)
    out_w, out_h = resolve_output_dimensions(
        tpl["aspectRatio"], resolution, tpl["width"], tpl["height"]
    )
    global_title = (
        str(ai_data.get("globalTitle") or "").strip()[:24]
        or normalized_scenes[0]["headline"][:22]
    )

    model_label = runtime_llm.name if runtime_llm is not None else settings.LLM_MODEL
    return {
        "version": 1,
        "templateId": template_id,
        "templateName": tpl["name"],
        "aspectRatio": tpl["aspectRatio"],
        "resolution": resolution,
        "targetDurationSec": target_duration,
        "designWidth": tpl["width"],
        "designHeight": tpl["height"],
        "width": out_w,
        "height": out_h,
        "fps": tpl["fps"],
        "totalDurationSec": max(2.0, total_dur),
        "accentColor": accent_color or tpl["defaultAccent"],
        "watermark": speed_tier == "fast",
        "referenceImageUrl": reference_image_url,
        "globalTitle": global_title,
        "generatedBy": "llm",
        "llmModel": model_label,
        "llmConfigId": runtime_llm.config_id if runtime_llm is not None else None,
        "scenes": normalized_scenes,
    }


async def generate_ai_script(
    *,
    topic: str,
    template_id: str | None = None,
    auto_recommend_template: bool = True,
    runtime_llm: RuntimeLlmConfig | None = None,
    system_prompt_override: str | None = None,
) -> dict[str, Any]:
    """根据一句主题或草稿，生成适配工作台模板的高节奏口播脚本并推荐最佳模板。"""
    clean_topic = topic.strip()
    valid_tpl_id = (
        template_id if template_id in WORKBENCH_TEMPLATES else "popup-quote"
    )
    fallback_tpl = WORKBENCH_TEMPLATES[valid_tpl_id]

    if runtime_llm is not None or is_llm_configured():
        templates_brief = [
            {
                "id": t["id"],
                "name": t["name"],
                "category": t["category"],
                "aspectRatio": t["aspectRatio"],
                "description": t["description"],
            }
            for t in WORKBENCH_TEMPLATES.values()
        ]
        system_prompt = (
            (system_prompt_override or "").strip() or DEFAULT_SCRIPT_WRITER_PROMPT
        )
        user_prompt = json.dumps(
            {
                "topic": clean_topic[:1000],
                "currentTemplateId": valid_tpl_id,
                "autoRecommendTemplate": auto_recommend_template,
                "availableTemplates": templates_brief,
            },
            ensure_ascii=False,
        )
        chat_kwargs: dict[str, Any] = {
            "system_prompt": system_prompt,
            "user_prompt": user_prompt,
            "temperature": 0.65,
            "max_tokens": 900,
        }
        if runtime_llm is not None:
            chat_kwargs.update(
                {
                    "base_url": runtime_llm.base_url,
                    "api_key": runtime_llm.api_key,
                    "model": runtime_llm.model_id,
                    "timeout": runtime_llm.timeout_seconds,
                }
            )
        ai_data = await chat_json(**chat_kwargs)
        if ai_data and isinstance(ai_data.get("scriptText"), str) and ai_data["scriptText"].strip():
            rec_id = str(ai_data.get("recommendedTemplateId") or "").strip()
            if not auto_recommend_template or rec_id not in WORKBENCH_TEMPLATES:
                rec_id = valid_tpl_id
            rec_tpl = WORKBENCH_TEMPLATES[rec_id]
            raw_accent = str(ai_data.get("recommendedAccent") or "").strip()
            rec_accent = (
                raw_accent if HEX_COLOR_RE.match(raw_accent) else rec_tpl["defaultAccent"]
            )
            reason = str(ai_data.get("reason") or f"已按「{rec_tpl['name']}」节奏生成口播").strip()[:60]
            return {
                "script_text": ai_data["scriptText"].strip()[:1200],
                "recommended_template_id": rec_id,
                "recommended_accent": rec_accent,
                "reason": reason,
                "generated_by": "llm",
                "llm_model": runtime_llm.name if runtime_llm is not None else settings.LLM_MODEL,
            }

    # 未配置 LLM 或请求异常时的本地确定性兜底
    if valid_tpl_id == "split-comparison":
        draft = (
            f"传统方式做「{clean_topic[:24]}」往往耗时又零散，而结构化动效方案只需 1 分钟就能统一呈现；"
            f"以前改一个细节就得重做整条内容，现在直接在线微调就能即时生效。"
        )
    elif valid_tpl_id == "story-timeline":
        draft = (
            f"第一步：聚焦「{clean_topic[:22]}」的核心诉求，提炼 3 个关键观点；"
            f"第二步：挑选契合情绪的动效模板与主题色；"
            f"第三步：一键生成分镜并微调字幕，快速导出成片。"
        )
    elif valid_tpl_id == "pixel-dialogue":
        draft = (
            f"小像素：最近总在研究「{clean_topic[:20]}」，怎么表达才更有画面感？"
            f"助手：拆成三句轻快对话配上动态分镜，观众前 3 秒就能看懂重点！"
            f"小像素：太棒了，马上生成一条试试效果。"
        )
    else:
        draft = (
            f"关于「{clean_topic[:26]}」，最关键的不是堆砌信息，而是用 3 幕清晰节奏把核心观点立住。"
            f"先抛出最让人有共鸣的痛点，再给出可落地的核心方案，最后用一句有力结论收尾，让内容更容易被记住。"
        )

    return {
        "script_text": draft,
        "recommended_template_id": valid_tpl_id,
        "recommended_accent": fallback_tpl["defaultAccent"],
        "reason": "当前未检测到可用模型接口，已使用规则助手生成结构化草稿",
        "generated_by": "rule",
        "llm_model": None,
    }


class WorkbenchEngine:
    """带优先级队列（极速 P1 > SVIP P2 > 快速 P3）的异步在线动效生成引擎"""

    def __init__(self) -> None:
        self._queue: asyncio.PriorityQueue[tuple[int, int]] | None = None
        self._workers: list[asyncio.Task] = []
        self._stopping = False
        self._worker_concurrency = settings.WORKBENCH_WORKER_CONCURRENCY

    def start(self) -> None:
        self._stopping = False
        self._queue = asyncio.PriorityQueue()
        self._worker_concurrency = settings.WORKBENCH_WORKER_CONCURRENCY
        # 将上次重启前处于 queued 的任务重新入队，processing 标失败并退分
        self._recover_stale_jobs()
        self._workers = [
            asyncio.create_task(self._worker_loop(i))
            for i in range(self._worker_concurrency)
        ]

    async def stop(self) -> None:
        self._stopping = True
        for w in self._workers:
            w.cancel()
        if self._workers:
            await asyncio.gather(*self._workers, return_exceptions=True)
        self._workers = []

    def _recover_stale_jobs(self) -> None:
        db = SessionLocal()
        try:
            stale = (
                db.query(WorkbenchJob)
                .filter(WorkbenchJob.status.in_(["queued", "processing"]))
                .order_by(WorkbenchJob.priority.asc(), WorkbenchJob.id.asc())
                .all()
            )
            for job in stale:
                if job.status == "processing":
                    self._fail_and_refund(db, job, "服务端重启导致制作中断，积分已自动全额退还。")
                elif self._queue is not None:
                    self._queue.put_nowait((job.priority, job.id))
            if stale:
                db.commit()
        finally:
            db.close()

    def enqueue(
        self,
        job_id: int,
        priority: int,
        *,
        resolution: str = "720p",
        target_duration: int | None = None,
        model_id: int | None = None,
        membership_tier: str = "free",
    ) -> None:
        del resolution, target_duration, model_id, membership_tier
        if self._queue is None:
            self._queue = asyncio.PriorityQueue()
        self._queue.put_nowait((priority, job_id))
        job_event_bus.publish(f"wb:{job_id}")

    def _fail_and_refund(self, db: Session, job: WorkbenchJob, message: str) -> None:
        job.status = "failed"
        job.stage_label = "制作失败（积分已退还）"
        job.error_message = message
        job.finished_at = _utcnow()
        job.queue_position = 0
        if not job.credits_refunded and job.credits_cost > 0:
            user = db.query(User).filter(User.id == job.user_id).first()
            if user:
                adjust_user_credits(
                    db,
                    user,
                    delta=job.credits_cost,
                    reason=f"工作台任务 #{job.id} 失败自动退还积分",
                    job_id=job.id,
                    operator="system",
                    biz_type="workbench_refund",
                )
            job.credits_refunded = True

    def _mark_job_failed_sync(self, job_id: int, err_text: str) -> None:
        db = SessionLocal()
        try:
            job = db.query(WorkbenchJob).filter(WorkbenchJob.id == job_id).first()
            if job and job.status != "completed":
                self._fail_and_refund(db, job, f"制作异常：{err_text}")
                db.commit()
        finally:
            db.close()
        job_event_bus.publish(f"wb:{job_id}")

    async def _worker_loop(self, _worker_idx: int) -> None:
        assert self._queue is not None
        while not self._stopping:
            priority, job_id = await self._queue.get()
            try:
                await self._process_job(job_id)
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                await asyncio.to_thread(self._mark_job_failed_sync, job_id, str(exc))
            finally:
                self._queue.task_done()

    def _claim_job_sync(self, job_id: int) -> dict[str, Any] | None:
        db = SessionLocal()
        try:
            job = db.query(WorkbenchJob).filter(WorkbenchJob.id == job_id).first()
            if not job or job.status != "queued":
                return None

            tier_cfg = SPEED_TIER_CONFIG.get(job.speed_tier, SPEED_TIER_CONFIG["fast"])
            delay = float(tier_cfg["stepDelay"])
            resolution = job.resolution or "720p"
            target_duration = job.target_duration
            model_config_id = job.model_id
            membership_tier = job.membership_tier or "free"

            try:
                runtime_llm = resolve_runtime_llm_config(
                    db,
                    model_config_id=model_config_id,
                    membership_tier=membership_tier,
                    enforce_tier=True,
                )
            except Exception:
                runtime_llm = None
            storyboard_prompt = get_effective_prompt(db, "scene_storyboard")
            director_planner_prompt = get_effective_prompt(db, "director_planner")
            director_coder_prompt = get_effective_prompt(db, "director_shot_coder")

            # 读取导演任务预先写入的画幅配置（兼容零迁移 schema）
            aspect_ratio = "16:9"
            if job.scene_spec_json:
                try:
                    init_spec = json.loads(job.scene_spec_json)
                    if isinstance(init_spec, dict) and init_spec.get("aspectRatio") in ("16:9", "9:16", "1:1"):
                        aspect_ratio = str(init_spec["aspectRatio"])
                except Exception:
                    pass

            job.status = "processing"
            job.queue_position = 0
            job.started_at = _utcnow()
            is_director = is_director_template_id(job.template_id)
            job.stage_label = (
                "AI 总导演正在规划分镜蓝图与视觉 Token"
                if is_director
                else (
                    f"AI（{runtime_llm.name}）正在理解口播语义并提炼分镜"
                    if runtime_llm is not None
                    else "正在分析口播文案与语义断句"
                )
            )
            job.progress_percent = 12 if is_director else 20
            db.commit()
            return {
                "template_id": job.template_id,
                "script_text": job.script_text,
                "reference_image_url": job.reference_image_url,
                "accent_color": job.accent_color,
                "speed_tier": job.speed_tier,
                "delay": delay,
                "resolution": resolution,
                "aspect_ratio": aspect_ratio,
                "target_duration": target_duration,
                "membership_tier": membership_tier,
                "runtime_llm": runtime_llm,
                "storyboard_prompt": storyboard_prompt,
                "director_planner_prompt": director_planner_prompt,
                "director_coder_prompt": director_coder_prompt,
            }
        finally:
            db.close()

    def _update_stage_sync(
        self, job_id: int, stage_label: str, progress_percent: int
    ) -> None:
        db = SessionLocal()
        try:
            db.query(WorkbenchJob).filter(WorkbenchJob.id == job_id).update(
                {
                    WorkbenchJob.stage_label: stage_label,
                    WorkbenchJob.progress_percent: progress_percent,
                },
                synchronize_session=False,
            )
            db.commit()
        finally:
            db.close()
        job_event_bus.publish(f"wb:{job_id}")

    def _update_director_progress_sync(
        self,
        job_id: int,
        spec: dict[str, Any],
        stage_label: str,
        progress_percent: int,
    ) -> None:
        db = SessionLocal()
        try:
            db.query(WorkbenchJob).filter(WorkbenchJob.id == job_id).update(
                {
                    WorkbenchJob.scene_spec_json: json.dumps(spec, ensure_ascii=False),
                    WorkbenchJob.stage_label: stage_label,
                    WorkbenchJob.progress_percent: progress_percent,
                    WorkbenchJob.updated_at: _utcnow(),
                },
                synchronize_session=False,
            )
            db.commit()
        finally:
            db.close()
        job_event_bus.publish(f"wb:{job_id}")

    def _complete_job_sync(self, job_id: int, spec: dict[str, Any]) -> None:
        db = SessionLocal()
        try:
            job = db.query(WorkbenchJob).filter(WorkbenchJob.id == job_id).first()
            if not job:
                return
            job.scene_spec_json = json.dumps(spec, ensure_ascii=False)
            job.status = "completed"
            is_director = spec.get("engineMode") == "director"
            if is_director:
                shots = spec.get("shots") if isinstance(spec.get("shots"), list) else []
                ready_n = sum(1 for s in shots if isinstance(s, dict) and s.get("status") == "ready")
                job.stage_label = f"AI 导演制作完成（{ready_n}/{len(shots)} 镜就绪）· 可在线微调与局部重绘"
            else:
                job.stage_label = (
                    "AI 制作成功 · 可在线观看并局部修改文字"
                    if spec.get("generatedBy") == "llm"
                    else "制作成功 · 可在线观看并局部修改文字"
                )
            job.progress_percent = 100
            job.finished_at = _utcnow()
            db.commit()
        finally:
            db.close()
        job_event_bus.publish(f"wb:{job_id}")

    async def _process_job(self, job_id: int) -> None:
        ctx = await asyncio.to_thread(self._claim_job_sync, job_id)
        if ctx is None:
            return
        job_event_bus.publish(f"wb:{job_id}")

        # V2.0 AI 导演多线程模式分流
        if is_director_template_id(ctx["template_id"]):
            style_id = parse_director_style_id(ctx["template_id"])
            aspect_ratio = str(ctx.get("aspect_ratio") or "16:9")
            out_w, out_h = resolve_output_dimensions(
                aspect_ratio, ctx["resolution"], 1280, 720
            )

            async def _on_director_progress(
                partial_spec: dict[str, Any], stage_label: str, pct: int
            ) -> None:
                await asyncio.to_thread(
                    self._update_director_progress_sync,
                    job_id,
                    partial_spec,
                    stage_label,
                    pct,
                )

            director_spec = await run_director_job(
                style_id=style_id,
                script_text=ctx["script_text"],
                accent_color=ctx["accent_color"],
                aspect_ratio=aspect_ratio,
                resolution=ctx["resolution"],
                width=out_w,
                height=out_h,
                target_duration=ctx["target_duration"],
                speed_tier=ctx["speed_tier"],
                membership_tier=ctx["membership_tier"],
                runtime_llm=ctx["runtime_llm"],
                planner_prompt=ctx["director_planner_prompt"],
                coder_prompt=ctx["director_coder_prompt"],
                on_progress=_on_director_progress,
            )
            await asyncio.to_thread(self._complete_job_sync, job_id, director_spec)
            return

        delay = float(ctx["delay"])
        runtime_llm = ctx["runtime_llm"]
        use_ai = runtime_llm is not None

        if not use_ai:
            await asyncio.sleep(delay)

        spec = await build_scene_spec_with_ai(
            template_id=ctx["template_id"],
            script_text=ctx["script_text"],
            reference_image_url=ctx["reference_image_url"],
            accent_color=ctx["accent_color"],
            speed_tier=ctx["speed_tier"],
            resolution=ctx["resolution"],
            target_duration=ctx["target_duration"],
            runtime_llm=runtime_llm,
            system_prompt_override=ctx["storyboard_prompt"],
        )

        generated_by_llm = spec.get("generatedBy") == "llm"
        await asyncio.to_thread(
            self._update_stage_sync,
            job_id,
            "AI 拆镜完成 · 正在匹配模板动效节奏"
            if generated_by_llm
            else "正在匹配参考图色板与模板动效节奏",
            65,
        )
        if not generated_by_llm:
            await asyncio.sleep(delay)

        await asyncio.to_thread(
            self._update_stage_sync,
            job_id,
            "正在组装可编辑时间轴与实时预览画布",
            88,
        )
        if not generated_by_llm:
            await asyncio.sleep(delay * 0.8)

        await asyncio.to_thread(self._complete_job_sync, job_id, spec)


workbench_engine = WorkbenchEngine()
