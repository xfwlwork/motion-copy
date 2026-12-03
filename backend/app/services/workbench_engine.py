from __future__ import annotations

import asyncio
import json
import re
from datetime import datetime, timezone
from typing import Any

from sqlalchemy.orm import Session

from ..database import SessionLocal
from ..models import CreditLog, User, WorkbenchJob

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
        "resolution": "720p",
        "stepDelay": 0.9,
        "badge": "标准通道",
        "desc": "普通排队通道，免费用户每日轻松体验",
    },
    "svip": {
        "id": "svip",
        "label": "SVIP",
        "credits": 10,
        "priority": 2,
        "requiresSvip": True,
        "resolution": "1080p 无水印",
        "stepDelay": 0.5,
        "badge": "高优插队",
        "desc": "SVIP 专享高优通道，支持 2 并发与去水印",
    },
    "turbo": {
        "id": "turbo",
        "label": "极速",
        "credits": 20,
        "priority": 1,
        "requiresSvip": True,
        "resolution": "1080p 极速快道",
        "stepDelay": 0.25,
        "badge": "最高优快道",
        "desc": "SVIP 最高优先级独立快道，支持 3 并发极速出片",
    },
}


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def max_concurrency_for_user(membership_tier: str, speed_tier: str) -> int:
    if membership_tier != "svip":
        return 1
    if speed_tier == "turbo":
        return 3
    return 2


def adjust_user_credits(
    db: Session,
    user: User,
    *,
    delta: int,
    reason: str,
    job_id: int | None = None,
    operator: str = "system",
) -> CreditLog:
    new_balance = max(0, int(user.credits or 0) + int(delta))
    user.credits = new_balance
    log = CreditLog(
        user_id=user.id,
        delta=int(delta),
        balance_after=new_balance,
        reason=reason,
        job_id=job_id,
        operator=operator,
        created_at=_utcnow(),
    )
    db.add(log)
    return log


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

    # 归一化为 2~5 幕高节奏镜头
    chunks = raw_sentences[:5]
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

    return {
        "version": 1,
        "templateId": template_id,
        "templateName": tpl["name"],
        "aspectRatio": tpl["aspectRatio"],
        "width": tpl["width"],
        "height": tpl["height"],
        "fps": tpl["fps"],
        "totalDurationSec": round(cursor, 2),
        "accentColor": accent_color or tpl["defaultAccent"],
        "watermark": speed_tier == "fast",
        "referenceImageUrl": reference_image_url,
        "globalTitle": chunks[0][:22],
        "scenes": scenes,
    }


class WorkbenchEngine:
    """带优先级队列（极速 P1 > SVIP P2 > 快速 P3）的异步在线动效生成引擎"""

    def __init__(self) -> None:
        self._queue: asyncio.PriorityQueue[tuple[int, int]] | None = None
        self._workers: list[asyncio.Task] = []
        self._stopping = False
        self._worker_concurrency = 2

    def start(self) -> None:
        self._stopping = False
        self._queue = asyncio.PriorityQueue()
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

    def enqueue(self, job_id: int, priority: int) -> None:
        if self._queue is None:
            self._queue = asyncio.PriorityQueue()
        self._queue.put_nowait((priority, job_id))
        self._refresh_queue_positions()

    def _refresh_queue_positions(self) -> None:
        db = SessionLocal()
        try:
            queued = (
                db.query(WorkbenchJob)
                .filter(WorkbenchJob.status == "queued")
                .order_by(WorkbenchJob.priority.asc(), WorkbenchJob.id.asc())
                .all()
            )
            for pos, job in enumerate(queued, start=1):
                job.queue_position = pos
            db.commit()
        finally:
            db.close()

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
                )
            job.credits_refunded = True

    async def _worker_loop(self, _worker_idx: int) -> None:
        assert self._queue is not None
        while not self._stopping:
            priority, job_id = await self._queue.get()
            try:
                await self._process_job(job_id)
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                db = SessionLocal()
                try:
                    job = db.query(WorkbenchJob).filter(WorkbenchJob.id == job_id).first()
                    if job and job.status != "completed":
                        self._fail_and_refund(db, job, f"制作异常：{exc}")
                        db.commit()
                finally:
                    db.close()
            finally:
                self._queue.task_done()
                self._refresh_queue_positions()

    async def _process_job(self, job_id: int) -> None:
        db = SessionLocal()
        try:
            job = db.query(WorkbenchJob).filter(WorkbenchJob.id == job_id).first()
            if not job or job.status != "queued":
                return

            tier_cfg = SPEED_TIER_CONFIG.get(job.speed_tier, SPEED_TIER_CONFIG["fast"])
            delay = float(tier_cfg["stepDelay"])

            job.status = "processing"
            job.queue_position = 0
            job.started_at = _utcnow()
            job.stage_label = "正在分析口播文案与语义断句"
            job.progress_percent = 20
            db.commit()
            await asyncio.sleep(delay)

            job.stage_label = "正在匹配参考图色板与模板动效节奏"
            job.progress_percent = 55
            db.commit()
            await asyncio.sleep(delay)

            spec = build_scene_spec_from_script(
                template_id=job.template_id,
                script_text=job.script_text,
                reference_image_url=job.reference_image_url,
                accent_color=job.accent_color,
                speed_tier=job.speed_tier,
            )

            job.stage_label = "正在组装可编辑时间轴与实时预览画布"
            job.progress_percent = 85
            db.commit()
            await asyncio.sleep(delay * 0.8)

            job.scene_spec_json = json.dumps(spec, ensure_ascii=False)
            job.status = "completed"
            job.stage_label = "制作成功 · 可在线观看并局部修改文字"
            job.progress_percent = 100
            job.finished_at = _utcnow()
            db.commit()
        finally:
            db.close()


workbench_engine = WorkbenchEngine()
