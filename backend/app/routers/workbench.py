from __future__ import annotations

import asyncio
import base64
import json
import math
import re
import uuid
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from fastapi.responses import StreamingResponse
from sqlalchemy import or_
from sqlalchemy.orm import Session

from ..auth import get_current_user
from ..config import settings
from ..database import SessionLocal, get_db
from ..models import CreditLog, User, WorkbenchJob
from ..schemas import (
    CreditLogOut,
    WorkbenchAiScriptOut,
    WorkbenchAiScriptRequest,
    WorkbenchJobCreate,
    WorkbenchJobListOut,
    WorkbenchJobOut,
    WorkbenchSpecPatch,
    WorkbenchUploadRequest,
)
from ..services.llm_client import is_llm_configured
from ..services.storage import storage_service
from ..services.workbench_engine import (
    DURATION_OPTIONS,
    RESOLUTION_OPTIONS,
    SPEED_TIER_CONFIG,
    WORKBENCH_TEMPLATES,
    adjust_user_credits,
    generate_ai_script,
    max_concurrency_for_user,
    workbench_engine,
)

router = APIRouter(prefix="/workbench", tags=["workbench"])

MAX_UPLOAD_BYTES = 4 * 1024 * 1024
ALLOWED_MIME_EXT = {
    "image/png": ".png",
    "image/jpeg": ".jpg",
    "image/jpg": ".jpg",
    "image/webp": ".webp",
    "image/gif": ".gif",
}


def _serialize_job(job: WorkbenchJob, *, include_spec: bool = True) -> WorkbenchJobOut:
    has_spec = bool(job.scene_spec_json)
    spec: dict[str, Any] | None = None
    if include_spec and job.scene_spec_json:
        try:
            spec = json.loads(job.scene_spec_json)
        except Exception:
            spec = None
    return WorkbenchJobOut(
        id=job.id,
        user_id=job.user_id,
        template_id=job.template_id,
        template_name=job.template_name,
        speed_tier=job.speed_tier,  # type: ignore[arg-type]
        priority=job.priority,
        credits_cost=job.credits_cost,
        credits_refunded=job.credits_refunded,
        script_text=job.script_text,
        reference_image_url=job.reference_image_url,
        accent_color=job.accent_color,
        status=job.status,
        stage_label=job.stage_label,
        progress_percent=job.progress_percent,
        queue_position=job.queue_position,
        has_spec=has_spec,
        scene_spec=spec,
        error_message=job.error_message,
        created_at=job.created_at,
        started_at=job.started_at,
        finished_at=job.finished_at,
        updated_at=job.updated_at,
    )


@router.get("/presets")
def get_workbench_presets():
    """返回标准可在线生成模板、三档通道、分辨率与时长配置以及当前 AI 引擎启用状态"""
    ai_enabled = is_llm_configured()
    return {
        "templates": list(WORKBENCH_TEMPLATES.values()),
        "tiers": list(SPEED_TIER_CONFIG.values()),
        "resolutions": RESOLUTION_OPTIONS,
        "durations": DURATION_OPTIONS,
        "aiEnabled": ai_enabled,
        "aiModel": settings.LLM_MODEL if ai_enabled else None,
    }


@router.post("/ai-script", response_model=WorkbenchAiScriptOut)
async def create_workbench_ai_script(
    payload: WorkbenchAiScriptRequest,
    _user: User = Depends(get_current_user),
):
    """AI 帮写口播文案并智能推荐适配模板与主题色（不消耗积分，未配模型时自动规则兜底）"""
    result = await generate_ai_script(
        topic=payload.topic,
        template_id=payload.template_id,
        auto_recommend_template=payload.auto_recommend_template,
    )
    return WorkbenchAiScriptOut(**result)


@router.post("/upload")
def upload_reference_image(
    payload: WorkbenchUploadRequest,
    _user: User = Depends(get_current_user),
):
    """上传参考图（Base64 Data URL，严格校验图片类型与 4MB 上限）"""
    m = re.match(r"^data:(image/[a-zA-Z0-9.+-]+);base64,(.+)$", payload.data_url.strip(), re.S)
    if not m:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="图片格式无效，请上传 PNG/JPG/WebP/GIF 图片",
        )
    mime = m.group(1).lower()
    ext = ALLOWED_MIME_EXT.get(mime)
    if not ext:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"不支持的图片格式：{mime}",
        )
    try:
        raw_bytes = base64.b64decode(m.group(2), validate=True)
    except Exception:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="图片数据解码失败")

    if len(raw_bytes) == 0 or len(raw_bytes) > MAX_UPLOAD_BYTES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="图片大小需在 4MB 以内",
        )

    fname = f"ref_{uuid.uuid4().hex[:12]}{ext}"
    try:
        stored = storage_service.save_bytes_sync(
            "uploads", fname, raw_bytes, content_type=mime
        )
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"参考图存储失败：{exc}",
        )
    return {"url": stored.url, "size": stored.size, "storage": stored.backend}


@router.post("/jobs", response_model=WorkbenchJobOut, status_code=status.HTTP_202_ACCEPTED)
async def create_workbench_job(
    payload: WorkbenchJobCreate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """提交在线异步动效制作任务：依次执行 会员拦截 → 并发限流 → 积分校验与预扣 → 优先级入队"""
    tpl = WORKBENCH_TEMPLATES.get(payload.template_id)
    if not tpl:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="不支持的标准模板")

    tier = SPEED_TIER_CONFIG[payload.speed_tier]
    membership = getattr(user, "membership_tier", "free") or "free"

    # 1. 会员等级拦截（SVIP / 极速通道仅 SVIP 可用）
    if tier["requiresSvip"] and membership != "svip":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "code": "MEMBERSHIP_REQUIRED",
                "message": f"「{tier['label']}」通道为 SVIP 会员专享，升级 SVIP 后可解锁高优插队、去水印与多任务并发。",
                "requiredTier": "svip",
                "speedTier": payload.speed_tier,
            },
        )

    # 2. 单用户并发流量控制
    active_count = (
        db.query(WorkbenchJob)
        .filter(
            WorkbenchJob.user_id == user.id,
            WorkbenchJob.status.in_(["queued", "processing"]),
        )
        .count()
    )
    allowed_concurrency = max_concurrency_for_user(membership, payload.speed_tier)
    if active_count >= allowed_concurrency:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail={
                "code": "CONCURRENCY_LIMIT",
                "message": f"当前已有 {active_count} 个制作任务正在进行中（当前等级并发上限 {allowed_concurrency} 个），请等待完成后再试或升级 SVIP。",
                "activeCount": active_count,
                "limit": allowed_concurrency,
            },
        )

    # 3. 积分余额校验与预扣
    cost = int(tier["credits"])
    current_credits = int(user.credits or 0)
    if current_credits < cost:
        raise HTTPException(
            status_code=status.HTTP_402_PAYMENT_REQUIRED,
            detail={
                "code": "INSUFFICIENT_CREDITS",
                "message": f"积分不足：本次「{tier['label']}」制作需消耗 {cost} 积分，当前剩余 {current_credits} 积分。",
                "required": cost,
                "current": current_credits,
            },
        )

    job = WorkbenchJob(
        user_id=user.id,
        template_id=tpl["id"],
        template_name=tpl["name"],
        speed_tier=payload.speed_tier,
        priority=int(tier["priority"]),
        credits_cost=cost,
        script_text=payload.script_text.strip(),
        reference_image_url=payload.reference_image_url,
        accent_color=payload.accent_color or tpl["defaultAccent"],
        status="queued",
        stage_label=f"等待中 · 已进入{tier['badge']}队列",
        progress_percent=5,
        queue_position=1,
    )
    db.add(job)
    db.flush()

    adjust_user_credits(
        db,
        user,
        delta=-cost,
        reason=f"工作台制作「{tpl['name']}」（{tier['label']}通道 · 任务 #{job.id}）",
        job_id=job.id,
        operator=user.username,
    )
    db.commit()
    db.refresh(job)

    workbench_engine.enqueue(
        job.id,
        job.priority,
        resolution=payload.resolution,
        target_duration=payload.target_duration,
    )
    return _serialize_job(job)


@router.get("/jobs", response_model=WorkbenchJobListOut)
def list_my_workbench_jobs(
    page: int = Query(1, ge=1),
    page_size: int = Query(12, ge=1, le=50),
    status_filter: Literal["all", "active", "history", "completed", "failed"] = Query(
        "all", alias="status"
    ),
    template_id: str | None = Query(None),
    q: str | None = Query(None),
    include_spec: bool = Query(False),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """分页查询当前用户的工作台任务与历史作品（默认不返回 scene_spec 以减轻列表载荷）"""
    base_query = db.query(WorkbenchJob).filter(WorkbenchJob.user_id == user.id)

    active_count = (
        db.query(WorkbenchJob)
        .filter(
            WorkbenchJob.user_id == user.id,
            WorkbenchJob.status.in_(["queued", "processing"]),
        )
        .count()
    )

    if status_filter == "active":
        base_query = base_query.filter(
            WorkbenchJob.status.in_(["queued", "processing"])
        )
    elif status_filter == "history":
        base_query = base_query.filter(
            WorkbenchJob.status.in_(["completed", "failed"])
        )
    elif status_filter in ("completed", "failed"):
        base_query = base_query.filter(WorkbenchJob.status == status_filter)

    if template_id and template_id != "all":
        base_query = base_query.filter(WorkbenchJob.template_id == template_id)

    if q and q.strip():
        kw = f"%{q.strip()}%"
        base_query = base_query.filter(
            or_(
                WorkbenchJob.script_text.ilike(kw),
                WorkbenchJob.template_name.ilike(kw),
            )
        )

    total = base_query.count()
    total_pages = max(1, math.ceil(total / page_size)) if total > 0 else 1
    safe_page = min(page, total_pages)

    rows = (
        base_query.order_by(WorkbenchJob.created_at.desc(), WorkbenchJob.id.desc())
        .offset((safe_page - 1) * page_size)
        .limit(page_size)
        .all()
    )

    return WorkbenchJobListOut(
        total=total,
        page=safe_page,
        page_size=page_size,
        total_pages=total_pages,
        active_count=active_count,
        items=[_serialize_job(j, include_spec=include_spec) for j in rows],
    )


@router.get("/jobs/{job_id}", response_model=WorkbenchJobOut)
def get_workbench_job(
    job_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    job = (
        db.query(WorkbenchJob)
        .filter(WorkbenchJob.id == job_id, WorkbenchJob.user_id == user.id)
        .first()
    )
    if not job:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="制作任务不存在")
    return _serialize_job(job, include_spec=True)


@router.delete("/jobs/{job_id}")
def delete_workbench_job(
    job_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """删除当前用户已结束的历史作品（制作中任务不可删除）"""
    job = (
        db.query(WorkbenchJob)
        .filter(WorkbenchJob.id == job_id, WorkbenchJob.user_id == user.id)
        .first()
    )
    if not job:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="制作任务不存在")
    if job.status in ("queued", "processing"):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="制作中的任务暂不支持删除，请等待完成后再操作",
        )
    db.delete(job)
    db.commit()
    return {"ok": True, "deleted_id": job_id}


@router.patch("/jobs/{job_id}/spec", response_model=WorkbenchJobOut)
def update_workbench_job_spec(
    job_id: int,
    payload: WorkbenchSpecPatch,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """制作成功后局部修改分镜文字/配色并保存（零重扣积分、毫秒级生效）"""
    job = (
        db.query(WorkbenchJob)
        .filter(WorkbenchJob.id == job_id, WorkbenchJob.user_id == user.id)
        .first()
    )
    if not job:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="制作任务不存在")
    if job.status != "completed":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="仅制作成功的任务支持局部修改文字内容",
        )
    job.scene_spec_json = json.dumps(payload.scene_spec, ensure_ascii=False)
    db.commit()
    db.refresh(job)
    return _serialize_job(job)


@router.get("/jobs/{job_id}/stream")
async def stream_workbench_job(
    job_id: int,
    request: Request,
    user: User = Depends(get_current_user),
):
    """SSE 实时推送单个制作任务的状态（等待中 → 制作中 → 制作成功）"""

    async def event_gen():
        last_sig = ""
        try:
            for _ in range(180):
                if await request.is_disconnected():
                    return
                db = SessionLocal()
                try:
                    job = (
                        db.query(WorkbenchJob)
                        .filter(WorkbenchJob.id == job_id, WorkbenchJob.user_id == user.id)
                        .first()
                    )
                    if not job:
                        yield f"event: error\ndata: {json.dumps({'detail': '任务不存在'}, ensure_ascii=False)}\n\n"
                        return
                    out = _serialize_job(job)
                    sig = f"{out.status}:{out.progress_percent}:{out.queue_position}:{out.stage_label}"
                    if sig != last_sig:
                        last_sig = sig
                        yield f"event: progress\ndata: {json.dumps(out.model_dump(mode='json'), ensure_ascii=False)}\n\n"
                    if out.status in ("completed", "failed"):
                        yield f"event: done\ndata: {json.dumps(out.model_dump(mode='json'), ensure_ascii=False)}\n\n"
                        return
                finally:
                    db.close()
                await asyncio.sleep(0.4)
        except asyncio.CancelledError:
            return

    return StreamingResponse(
        event_gen(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@router.get("/credits")
def get_my_credits(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    logs = (
        db.query(CreditLog)
        .filter(CreditLog.user_id == user.id)
        .order_by(CreditLog.created_at.desc())
        .limit(40)
        .all()
    )
    return {
        "credits": int(user.credits or 0),
        "membership_tier": user.membership_tier,
        "logs": [
            CreditLogOut(
                id=lg.id,
                user_id=lg.user_id,
                delta=lg.delta,
                balance_after=lg.balance_after,
                reason=lg.reason,
                job_id=lg.job_id,
                operator=lg.operator,
                created_at=lg.created_at,
            )
            for lg in logs
        ],
    }
