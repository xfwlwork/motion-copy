from __future__ import annotations

import asyncio
import base64
import json
import re
import uuid
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from ..auth import get_current_user
from ..config import settings
from ..database import SessionLocal, get_db
from ..models import CreditLog, User, WorkbenchJob
from ..schemas import (
    CreditLogOut,
    WorkbenchJobCreate,
    WorkbenchJobOut,
    WorkbenchSpecPatch,
    WorkbenchUploadRequest,
)
from ..services.workbench_engine import (
    SPEED_TIER_CONFIG,
    WORKBENCH_TEMPLATES,
    adjust_user_credits,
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


def _serialize_job(job: WorkbenchJob) -> WorkbenchJobOut:
    spec: dict[str, Any] | None = None
    if job.scene_spec_json:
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
        scene_spec=spec,
        error_message=job.error_message,
        created_at=job.created_at,
        started_at=job.started_at,
        finished_at=job.finished_at,
        updated_at=job.updated_at,
    )


@router.get("/presets")
def get_workbench_presets():
    """返回标准可在线生成模板与三档通道配置"""
    return {
        "templates": list(WORKBENCH_TEMPLATES.values()),
        "tiers": list(SPEED_TIER_CONFIG.values()),
    }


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

    uploads_dir = settings.PROJECT_ROOT / "public" / "uploads"
    uploads_dir.mkdir(parents=True, exist_ok=True)
    fname = f"ref_{uuid.uuid4().hex[:12]}{ext}"
    (uploads_dir / fname).write_bytes(raw_bytes)
    return {"url": f"/uploads/{fname}", "size": len(raw_bytes)}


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

    workbench_engine.enqueue(job.id, job.priority)
    return _serialize_job(job)


@router.get("/jobs", response_model=list[WorkbenchJobOut])
def list_my_workbench_jobs(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rows = (
        db.query(WorkbenchJob)
        .filter(WorkbenchJob.user_id == user.id)
        .order_by(WorkbenchJob.created_at.desc())
        .limit(30)
        .all()
    )
    return [_serialize_job(j) for j in rows]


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
    return _serialize_job(job)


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
    user: User = Depends(get_current_user),
):
    """SSE 实时推送单个制作任务的状态（等待中 → 制作中 → 制作成功）"""

    async def event_gen():
        last_sig = ""
        for _ in range(180):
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
