from __future__ import annotations

import asyncio
import base64
import json
import math
import re
import uuid
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from fastapi.responses import StreamingResponse
from sqlalchemy import or_
from sqlalchemy.orm import Session, defer

from ..auth import get_current_user
from ..config import settings
from ..database import SessionLocal, get_db
from ..models import CreditLog, User, WorkbenchJob
from ..schemas import (
    CreditLogOut,
    DirectorJobCreate,
    DirectorShotOverridesPatch,
    DirectorShotRegenerateRequest,
    WorkbenchAiScriptOut,
    WorkbenchAiScriptRequest,
    WorkbenchJobCreate,
    WorkbenchJobListOut,
    WorkbenchJobOut,
    WorkbenchSpecPatch,
    WorkbenchUploadRequest,
)
from ..services.ai_config_service import (
    ModelNotAvailableError,
    ModelPermissionError,
    get_effective_prompt,
    list_public_workbench_models,
    resolve_runtime_llm_config,
)
from ..services.credit_service import (
    invalidate_user_entitlement,
    tier_label,
    tier_satisfies,
)
from ..services.director_engine import (
    DIRECTOR_TEMPLATE_PREFIX,
    MOTION_STYLES,
    director_job_credits,
    director_max_shots,
    director_regen_credits,
    director_shot_concurrency,
    list_motion_styles,
    regenerate_director_shot,
    resolve_motion_style,
)
from ..services.event_bus import job_event_bus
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


def _serialize_job(
    job: WorkbenchJob,
    *,
    include_spec: bool = True,
    has_spec_override: bool | None = None,
) -> WorkbenchJobOut:
    has_spec = (
        bool(has_spec_override)
        if has_spec_override is not None
        else bool(job.scene_spec_json)
    )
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
def get_workbench_presets(response: Response, db: Session = Depends(get_db)):
    """返回标准可在线生成模板、三档通道、分辨率、时长以及已启用的 AI 模型列表"""
    response.headers["Cache-Control"] = "public, max-age=30, stale-while-revalidate=60"
    public_models = list_public_workbench_models(db)
    default_model = next((m for m in public_models if m["isDefault"]), None) or (
        public_models[0] if public_models else None
    )
    ai_enabled = len(public_models) > 0 or is_llm_configured()
    ai_model_name = (
        default_model["name"]
        if default_model is not None
        else (settings.LLM_MODEL if is_llm_configured() else None)
    )
    return {
        "templates": list(WORKBENCH_TEMPLATES.values()),
        "motionStyles": list_motion_styles(),
        "tiers": list(SPEED_TIER_CONFIG.values()),
        "resolutions": RESOLUTION_OPTIONS,
        "durations": DURATION_OPTIONS,
        "models": public_models,
        "aiEnabled": ai_enabled,
        "aiModel": ai_model_name,
    }


@router.get("/motion-styles")
def get_director_motion_styles(response: Response):
    """返回 V2.0 AI 导演模式内置 Motion.md 风格库与并发计费说明"""
    response.headers["Cache-Control"] = "public, max-age=60, stale-while-revalidate=120"
    return {
        "styles": list_motion_styles(),
        "pricing": {
            "fast": director_job_credits("fast"),
            "svip": director_job_credits("svip"),
            "turbo": director_job_credits("turbo"),
            "regen": {
                "free": director_regen_credits("free"),
                "pro": director_regen_credits("pro"),
                "svip": director_regen_credits("svip"),
            },
        },
        "limits": {
            "free": {"maxShots": director_max_shots("free"), "concurrency": director_shot_concurrency("free")},
            "pro": {"maxShots": director_max_shots("pro"), "concurrency": director_shot_concurrency("pro")},
            "svip": {"maxShots": director_max_shots("svip"), "concurrency": director_shot_concurrency("svip")},
        },
    }


@router.post("/ai-script", response_model=WorkbenchAiScriptOut)
async def create_workbench_ai_script(
    payload: WorkbenchAiScriptRequest,
    user: User = Depends(get_current_user),
):
    """AI 帮写口播文案并智能推荐适配模板与主题色（DB 查询下沉线程池，避免阻塞事件循环）"""
    membership = getattr(user, "membership_tier", "free") or "free"

    def _load_llm_and_prompt():
        db = SessionLocal()
        try:
            runtime_llm = resolve_runtime_llm_config(
                db,
                model_config_id=payload.model_id,
                membership_tier=membership,
                enforce_tier=True,
            )
            prompt_text = get_effective_prompt(db, "script_writer")
            return runtime_llm, prompt_text
        finally:
            db.close()

    try:
        runtime_llm, prompt_text = await asyncio.to_thread(_load_llm_and_prompt)
    except ModelPermissionError as exc:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "code": "MEMBERSHIP_REQUIRED",
                "message": str(exc),
                "requiredTier": exc.required_tier,
            },
        )
    except ModelNotAvailableError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        )

    result = await generate_ai_script(
        topic=payload.topic,
        template_id=payload.template_id,
        auto_recommend_template=payload.auto_recommend_template,
        runtime_llm=runtime_llm,
        system_prompt_override=prompt_text,
    )
    return WorkbenchAiScriptOut(**result)


@router.post("/upload")
async def upload_reference_image(
    payload: WorkbenchUploadRequest,
    _user: User = Depends(get_current_user),
):
    """上传参考图（Base64 Data URL，严格校验图片类型与 4MB 上限，异步存储避免阻塞）"""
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
        raw_bytes = await asyncio.to_thread(base64.b64decode, m.group(2), None, True)
    except Exception:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="图片数据解码失败")

    if len(raw_bytes) == 0 or len(raw_bytes) > MAX_UPLOAD_BYTES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="图片大小需在 4MB 以内",
        )

    fname = f"ref_{uuid.uuid4().hex[:12]}{ext}"
    try:
        stored = await storage_service.save_bytes_async(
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
):
    """提交在线异步动效制作任务：会员拦截 → 并发限流 → 原子积分扣减 → 优先级入队（DB 事务下沉线程池）"""
    tpl = WORKBENCH_TEMPLATES.get(payload.template_id)
    if not tpl:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="不支持的标准模板")

    tier = SPEED_TIER_CONFIG[payload.speed_tier]
    membership = getattr(user, "membership_tier", "free") or "free"
    required_tier = str(tier.get("minMembershipTier") or ("svip" if tier.get("requiresSvip") else "free"))

    # 1. 会员等级拦截（Free < Pro < SVIP 梯度校验）
    if not tier_satisfies(membership, required_tier):
        req_label = tier_label(required_tier)
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "code": "MEMBERSHIP_REQUIRED",
                "message": f"「{tier['label']}」通道为 {req_label} 及以上会员专享，升级后可解锁高优插队、去水印与多任务并发。",
                "requiredTier": required_tier,
                "speedTier": payload.speed_tier,
            },
        )

    cost = int(tier["credits"])
    allowed_concurrency = max_concurrency_for_user(membership, payload.speed_tier)
    user_id = user.id
    username = user.username

    def _create_job_tx() -> WorkbenchJobOut:
        db = SessionLocal()
        try:
            # 1.5 模型等级权限校验
            if payload.model_id is not None:
                resolve_runtime_llm_config(
                    db,
                    model_config_id=payload.model_id,
                    membership_tier=membership,
                    enforce_tier=True,
                )

            # 2. 单用户并发流量控制
            active_count = (
                db.query(WorkbenchJob)
                .filter(
                    WorkbenchJob.user_id == user_id,
                    WorkbenchJob.status.in_(["queued", "processing"]),
                )
                .count()
            )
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

            # 3. 原子扣减积分，防止并发 TOCTOU 透支或少扣
            updated = (
                db.query(User)
                .filter(User.id == user_id, User.credits >= cost)
                .update({User.credits: User.credits - cost}, synchronize_session=False)
            )
            if updated != 1:
                db.rollback()
                cur_row = db.query(User.credits).filter(User.id == user_id).first()
                current_credits = int(cur_row[0] or 0) if cur_row else 0
                raise HTTPException(
                    status_code=status.HTTP_402_PAYMENT_REQUIRED,
                    detail={
                        "code": "INSUFFICIENT_CREDITS",
                        "message": f"积分不足：本次「{tier['label']}」制作需消耗 {cost} 积分，当前剩余 {current_credits} 积分。",
                        "required": cost,
                        "current": current_credits,
                    },
                )

            balance_row = db.query(User.credits).filter(User.id == user_id).first()
            balance_after = int(balance_row[0] or 0) if balance_row else 0

            queued_ahead = (
                db.query(WorkbenchJob)
                .filter(
                    WorkbenchJob.status == "queued",
                    WorkbenchJob.priority <= int(tier["priority"]),
                )
                .count()
            )

            job = WorkbenchJob(
                user_id=user_id,
                template_id=tpl["id"],
                template_name=tpl["name"],
                speed_tier=payload.speed_tier,
                priority=int(tier["priority"]),
                credits_cost=cost,
                script_text=payload.script_text.strip(),
                reference_image_url=payload.reference_image_url,
                accent_color=payload.accent_color or tpl["defaultAccent"],
                resolution=payload.resolution,
                target_duration=payload.target_duration,
                model_id=payload.model_id,
                membership_tier=membership,
                status="queued",
                stage_label=f"等待中 · 已进入{tier['badge']}队列",
                progress_percent=5,
                queue_position=queued_ahead + 1,
            )
            db.add(job)
            db.flush()

            db.add(
                CreditLog(
                    user_id=user_id,
                    delta=-cost,
                    balance_after=balance_after,
                    biz_type="workbench_consume",
                    reason=f"工作台制作「{tpl['name']}」（{tier['label']}通道 · 任务 #{job.id}）",
                    job_id=job.id,
                    operator=username,
                )
            )
            db.commit()
            invalidate_user_entitlement(user_id)
            db.refresh(job)
            return _serialize_job(job)
        except (ModelPermissionError, ModelNotAvailableError):
            db.rollback()
            raise
        except HTTPException:
            db.rollback()
            raise
        except Exception:
            db.rollback()
            raise
        finally:
            db.close()

    try:
        out = await asyncio.to_thread(_create_job_tx)
    except ModelPermissionError as exc:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "code": "MEMBERSHIP_REQUIRED",
                "message": str(exc),
                "requiredTier": exc.required_tier,
            },
        )
    except ModelNotAvailableError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        )

    workbench_engine.enqueue(
        out.id,
        out.priority,
        resolution=payload.resolution,
        target_duration=payload.target_duration,
        model_id=payload.model_id,
        membership_tier=membership,
    )
    return out


@router.post("/director/jobs", response_model=WorkbenchJobOut, status_code=status.HTTP_202_ACCEPTED)
async def create_director_job(
    payload: DirectorJobCreate,
    user: User = Depends(get_current_user),
):
    """提交 V2.0 多线程 AI 导演制作任务：会员拦截 → 并发限流 → 原子积分扣减 → 入队多线程执行"""
    style = resolve_motion_style(payload.motion_style_id)
    if not style:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="不支持的 3D Motion.md 风格预设")

    tier = SPEED_TIER_CONFIG[payload.speed_tier]
    membership = getattr(user, "membership_tier", "free") or "free"
    required_tier = str(tier.get("minMembershipTier") or ("svip" if tier.get("requiresSvip") else "free"))

    if not tier_satisfies(membership, required_tier):
        req_label = tier_label(required_tier)
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "code": "MEMBERSHIP_REQUIRED",
                "message": f"「{tier['label']}」通道为 {req_label} 及以上会员专享，升级后可解锁更高并发与去水印。",
                "requiredTier": required_tier,
                "speedTier": payload.speed_tier,
            },
        )

    cost = director_job_credits(payload.speed_tier)
    allowed_concurrency = max_concurrency_for_user(membership, payload.speed_tier)
    user_id = user.id
    username = user.username
    shot_conc = director_shot_concurrency(membership)

    def _create_director_tx() -> WorkbenchJobOut:
        db = SessionLocal()
        try:
            if payload.model_id is not None:
                resolve_runtime_llm_config(
                    db,
                    model_config_id=payload.model_id,
                    membership_tier=membership,
                    enforce_tier=True,
                )

            active_count = (
                db.query(WorkbenchJob)
                .filter(
                    WorkbenchJob.user_id == user_id,
                    WorkbenchJob.status.in_(["queued", "processing"]),
                )
                .count()
            )
            if active_count >= allowed_concurrency:
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail={
                        "code": "CONCURRENCY_LIMIT",
                        "message": f"当前已有 {active_count} 个制作任务正在进行中（并发上限 {allowed_concurrency} 个），请等待完成后再试。",
                        "activeCount": active_count,
                        "limit": allowed_concurrency,
                    },
                )

            updated = (
                db.query(User)
                .filter(User.id == user_id, User.credits >= cost)
                .update({User.credits: User.credits - cost}, synchronize_session=False)
            )
            if updated != 1:
                db.rollback()
                cur_row = db.query(User.credits).filter(User.id == user_id).first()
                current_credits = int(cur_row[0] or 0) if cur_row else 0
                raise HTTPException(
                    status_code=status.HTTP_402_PAYMENT_REQUIRED,
                    detail={
                        "code": "INSUFFICIENT_CREDITS",
                        "message": f"积分不足：AI 导演多线程制作需消耗 {cost} 积分，当前剩余 {current_credits} 积分。",
                        "required": cost,
                        "current": current_credits,
                    },
                )

            balance_row = db.query(User.credits).filter(User.id == user_id).first()
            balance_after = int(balance_row[0] or 0) if balance_row else 0

            queued_ahead = (
                db.query(WorkbenchJob)
                .filter(
                    WorkbenchJob.status == "queued",
                    WorkbenchJob.priority <= int(tier["priority"]),
                )
                .count()
            )

            init_spec = {
                "version": 2,
                "engineMode": "director",
                "globalTitle": style["name"],
                "aspectRatio": payload.aspect_ratio,
                "resolution": payload.resolution,
                "width": 1280 if payload.aspect_ratio == "16:9" else (720 if payload.aspect_ratio == "9:16" else 960),
                "height": 720 if payload.aspect_ratio == "16:9" else (1280 if payload.aspect_ratio == "9:16" else 960),
                "fps": 30,
                "totalDurationSec": float(payload.target_duration or 12),
                "watermark": payload.speed_tier == "fast",
                "motionStyleId": style["id"],
                "motionStyleName": style["name"],
                "shots": [],
            }

            job = WorkbenchJob(
                user_id=user_id,
                template_id=f"{DIRECTOR_TEMPLATE_PREFIX}{style['id']}",
                template_name=f"AI 导演 · {style['name']}",
                speed_tier=payload.speed_tier,
                priority=int(tier["priority"]),
                credits_cost=cost,
                script_text=payload.script_text.strip(),
                reference_image_url=None,
                accent_color=payload.accent_color or style["defaultAccent"],
                resolution=payload.resolution,
                target_duration=payload.target_duration,
                model_id=payload.model_id,
                membership_tier=membership,
                status="queued",
                stage_label=f"等待中 · 已进入 AI 导演 {shot_conc} 线程队列",
                progress_percent=5,
                queue_position=queued_ahead + 1,
                scene_spec_json=json.dumps(init_spec, ensure_ascii=False),
            )
            db.add(job)
            db.flush()

            db.add(
                CreditLog(
                    user_id=user_id,
                    delta=-cost,
                    balance_after=balance_after,
                    biz_type="director_generate",
                    reason=f"AI 导演多线程制作「{style['name']}」（{tier['label']}通道 · 任务 #{job.id}）",
                    job_id=job.id,
                    idempotency_key=f"director:job:{job.id}:create",
                    operator=username,
                )
            )
            db.commit()
            invalidate_user_entitlement(user_id)
            db.refresh(job)
            return _serialize_job(job)
        except (ModelPermissionError, ModelNotAvailableError):
            db.rollback()
            raise
        except HTTPException:
            db.rollback()
            raise
        except Exception:
            db.rollback()
            raise
        finally:
            db.close()

    try:
        out = await asyncio.to_thread(_create_director_tx)
    except ModelPermissionError as exc:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "code": "MEMBERSHIP_REQUIRED",
                "message": str(exc),
                "requiredTier": exc.required_tier,
            },
        )
    except ModelNotAvailableError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        )

    workbench_engine.enqueue(
        out.id,
        out.priority,
        resolution=payload.resolution,
        target_duration=payload.target_duration,
        model_id=payload.model_id,
        membership_tier=membership,
    )
    return out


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
    """分页查询当前用户的工作台任务与历史作品（include_spec=False 时延迟加载 scene_spec_json 减轻 IO）"""
    active_count = (
        db.query(WorkbenchJob)
        .filter(
            WorkbenchJob.user_id == user.id,
            WorkbenchJob.status.in_(["queued", "processing"]),
        )
        .count()
    )

    if include_spec:
        base_query = db.query(WorkbenchJob).filter(WorkbenchJob.user_id == user.id)
    else:
        base_query = (
            db.query(WorkbenchJob, WorkbenchJob.scene_spec_json.isnot(None))
            .options(defer(WorkbenchJob.scene_spec_json))
            .filter(WorkbenchJob.user_id == user.id)
        )

    has_extra_filter = False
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
        has_extra_filter = True
        base_query = base_query.filter(WorkbenchJob.template_id == template_id)

    if q and q.strip():
        has_extra_filter = True
        kw = f"%{q.strip()}%"
        base_query = base_query.filter(
            or_(
                WorkbenchJob.script_text.ilike(kw),
                WorkbenchJob.template_name.ilike(kw),
            )
        )

    if status_filter == "active" and not has_extra_filter:
        total = active_count
    else:
        total = base_query.count()

    total_pages = max(1, math.ceil(total / page_size)) if total > 0 else 1
    safe_page = min(page, total_pages)

    rows = (
        base_query.order_by(WorkbenchJob.created_at.desc(), WorkbenchJob.id.desc())
        .offset((safe_page - 1) * page_size)
        .limit(page_size)
        .all()
    )

    if include_spec:
        items = [_serialize_job(j, include_spec=True) for j in rows]
    else:
        items = [
            _serialize_job(j, include_spec=False, has_spec_override=bool(has_spec))
            for j, has_spec in rows
        ]

    return WorkbenchJobListOut(
        total=total,
        page=safe_page,
        page_size=page_size,
        total_pages=total_pages,
        active_count=active_count,
        items=items,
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


@router.patch("/jobs/{job_id}/shots/{shot_id}/overrides", response_model=WorkbenchJobOut)
def update_director_shot_overrides(
    job_id: int,
    shot_id: str,
    payload: DirectorShotOverridesPatch,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """保存单镜人工微调隔离层（Overrides）：零积分消耗，不改写 AI 源码，局部重绘时不丢失"""
    job = (
        db.query(WorkbenchJob)
        .filter(WorkbenchJob.id == job_id, WorkbenchJob.user_id == user.id)
        .first()
    )
    if not job:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="制作任务不存在")
    if not job.scene_spec_json:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="该任务尚未生成分镜数据")

    try:
        spec = json.loads(job.scene_spec_json)
    except Exception:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="分镜工程数据格式异常")

    shots = spec.get("shots") if isinstance(spec, dict) else None
    if not isinstance(shots, list):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="仅 AI 导演模式作品支持单镜 Overrides 隔离层")

    target = next((s for s in shots if isinstance(s, dict) and s.get("id") == shot_id), None)
    if target is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"未找到目标镜头：{shot_id}")

    target["overrides"] = dict(payload.overrides)
    if payload.title is not None:
        target["title"] = payload.title.strip()
    if payload.duration_sec is not None:
        target["durationSec"] = round(float(payload.duration_sec), 2)
        cursor = 0.0
        for s in shots:
            dur = round(max(1.0, float(s.get("durationSec") or 3.0)), 2)
            s["startSec"] = round(cursor, 2)
            s["durationSec"] = dur
            cursor += dur
        spec["totalDurationSec"] = round(cursor, 2)

    job.scene_spec_json = json.dumps(spec, ensure_ascii=False)
    db.commit()
    db.refresh(job)
    return _serialize_job(job)


@router.post("/jobs/{job_id}/shots/{shot_id}/regenerate", response_model=WorkbenchJobOut)
async def regenerate_workbench_director_shot(
    job_id: int,
    shot_id: str,
    payload: DirectorShotRegenerateRequest,
    user: User = Depends(get_current_user),
):
    """单镜对话局部重绘（失败镜头重试免费，正常重绘按会员等级扣 1~3 积分，严格保留既有 overrides）"""
    user_id = user.id
    username = user.username
    membership = getattr(user, "membership_tier", "free") or "free"
    regen_cost = director_regen_credits(membership)

    def _prepare_regen_tx() -> dict[str, Any]:
        db = SessionLocal()
        try:
            job = (
                db.query(WorkbenchJob)
                .filter(WorkbenchJob.id == job_id, WorkbenchJob.user_id == user_id)
                .first()
            )
            if not job:
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="制作任务不存在")
            if job.status in ("queued", "processing"):
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="整片仍在并发生成中，请待生成完成后再发起单镜重绘",
                )
            if not job.scene_spec_json:
                raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="该任务缺少分镜工程数据")

            spec = json.loads(job.scene_spec_json)
            shots = spec.get("shots") if isinstance(spec, dict) else None
            if not isinstance(shots, list):
                raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="仅 AI 导演模式作品支持单镜局部重绘")

            shot = next((s for s in shots if isinstance(s, dict) and s.get("id") == shot_id), None)
            if shot is None:
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"未找到目标镜头：{shot_id}")

            is_failed_retry = shot.get("status") == "failed"
            effective_cost = 0 if is_failed_retry else regen_cost
            next_rev = int(shot.get("revision") or 1) + 1

            runtime_llm = resolve_runtime_llm_config(
                db,
                model_config_id=payload.model_id if payload.model_id is not None else job.model_id,
                membership_tier=membership,
                enforce_tier=True,
            )
            coder_prompt = get_effective_prompt(db, "director_shot_coder")

            if effective_cost > 0:
                updated = (
                    db.query(User)
                    .filter(User.id == user_id, User.credits >= effective_cost)
                    .update({User.credits: User.credits - effective_cost}, synchronize_session=False)
                )
                if updated != 1:
                    db.rollback()
                    cur_row = db.query(User.credits).filter(User.id == user_id).first()
                    current_credits = int(cur_row[0] or 0) if cur_row else 0
                    raise HTTPException(
                        status_code=status.HTTP_402_PAYMENT_REQUIRED,
                        detail={
                            "code": "INSUFFICIENT_CREDITS",
                            "message": f"积分不足：单镜对话重绘需消耗 {effective_cost} 积分，当前剩余 {current_credits} 积分。",
                            "required": effective_cost,
                            "current": current_credits,
                        },
                    )
                balance_row = db.query(User.credits).filter(User.id == user_id).first()
                balance_after = int(balance_row[0] or 0) if balance_row else 0
                db.add(
                    CreditLog(
                        user_id=user_id,
                        delta=-effective_cost,
                        balance_after=balance_after,
                        biz_type="director_shot_regen",
                        reason=f"AI 导演单镜重绘（任务 #{job_id} · {shot_id} · v{next_rev}）",
                        job_id=job_id,
                        idempotency_key=f"director:shot:{job_id}:{shot_id}:rev:{next_rev}",
                        operator=username,
                    )
                )
                db.commit()
                invalidate_user_entitlement(user_id)

            return {
                "spec": spec,
                "runtime_llm": runtime_llm,
                "coder_prompt": coder_prompt,
                "charged_cost": effective_cost,
                "next_rev": next_rev,
            }
        except (ModelPermissionError, ModelNotAvailableError):
            db.rollback()
            raise
        except HTTPException:
            db.rollback()
            raise
        except Exception:
            db.rollback()
            raise
        finally:
            db.close()

    try:
        prep = await asyncio.to_thread(_prepare_regen_tx)
    except ModelPermissionError as exc:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "code": "MEMBERSHIP_REQUIRED",
                "message": str(exc),
                "requiredTier": exc.required_tier,
            },
        )
    except ModelNotAvailableError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))

    try:
        updated_spec, _ = await regenerate_director_shot(
            spec=prep["spec"],
            shot_id=shot_id,
            instruction=payload.instruction.strip(),
            keep_slots=payload.keep_slots,
            runtime_llm=prep["runtime_llm"],
            coder_prompt=prep["coder_prompt"],
        )
    except Exception as exc:
        # 异常时退还本次单镜重绘积分
        if prep["charged_cost"] > 0:
            def _refund_regen_tx():
                db = SessionLocal()
                try:
                    u = db.query(User).filter(User.id == user_id).first()
                    if u:
                        adjust_user_credits(
                            db,
                            u,
                            delta=int(prep["charged_cost"]),
                            reason=f"AI 导演单镜重绘异常自动退还（任务 #{job_id} · {shot_id}）",
                            job_id=job_id,
                            operator="system",
                            biz_type="workbench_refund",
                            idempotency_key=f"director:shot:{job_id}:{shot_id}:rev:{prep['next_rev']}:refund",
                        )
                        db.commit()
                        invalidate_user_entitlement(user_id)
                finally:
                    db.close()
            await asyncio.to_thread(_refund_regen_tx)
        raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail=f"单镜重绘失败：{exc}")

    def _save_regen_tx() -> WorkbenchJobOut:
        db = SessionLocal()
        try:
            job = (
                db.query(WorkbenchJob)
                .filter(WorkbenchJob.id == job_id, WorkbenchJob.user_id == user_id)
                .first()
            )
            if not job:
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="制作任务不存在")
            job.scene_spec_json = json.dumps(updated_spec, ensure_ascii=False)
            db.commit()
            db.refresh(job)
            return _serialize_job(job)
        finally:
            db.close()

    return await asyncio.to_thread(_save_regen_tx)


@router.get("/jobs/{job_id}/stream")
async def stream_workbench_job(
    job_id: int,
    request: Request,
    user: User = Depends(get_current_user),
):
    """SSE 实时推送单个制作任务的状态（事件驱动推送，空闲期零 DB 轮询）"""
    user_id = user.id

    def _fetch_job_snapshot(last_sig: str) -> tuple[str, str, dict | None]:
        db = SessionLocal()
        try:
            job = (
                db.query(WorkbenchJob)
                .filter(WorkbenchJob.id == job_id, WorkbenchJob.user_id == user_id)
                .first()
            )
            if not job:
                return "missing", "", None
            spec_len = len(job.scene_spec_json) if job.scene_spec_json else 0
            sig = f"{job.status}:{job.progress_percent}:{job.queue_position}:{job.stage_label}:{spec_len}"
            if sig == last_sig and job.status not in ("completed", "failed"):
                return "unchanged", sig, None
            out = _serialize_job(job)
            return job.status, sig, out.model_dump(mode="json")
        finally:
            db.close()

    async def event_gen():
        last_sig = ""
        try:
            async with job_event_bus.subscribe(f"wb:{job_id}") as queue:
                deadline = asyncio.get_running_loop().time() + 180.0
                while asyncio.get_running_loop().time() < deadline:
                    if await request.is_disconnected():
                        return
                    st, sig, payload = await asyncio.to_thread(_fetch_job_snapshot, last_sig)
                    if st == "missing":
                        yield f"event: error\ndata: {json.dumps({'detail': '任务不存在'}, ensure_ascii=False)}\n\n"
                        return
                    if payload is not None:
                        last_sig = sig
                        yield f"event: progress\ndata: {json.dumps(payload, ensure_ascii=False)}\n\n"
                        if st in ("completed", "failed"):
                            yield f"event: done\ndata: {json.dumps(payload, ensure_ascii=False)}\n\n"
                            return
                    try:
                        await asyncio.wait_for(queue.get(), timeout=15.0)
                        while not queue.empty():
                            try:
                                queue.get_nowait()
                            except asyncio.QueueEmpty:
                                break
                    except asyncio.TimeoutError:
                        yield ": keep-alive\n\n"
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
        "membership_expires_at": user.membership_expires_at,
        "logs": [
            CreditLogOut(
                id=lg.id,
                user_id=lg.user_id,
                delta=lg.delta,
                balance_after=lg.balance_after,
                biz_type=getattr(lg, "biz_type", "system") or "system",
                reason=lg.reason,
                job_id=lg.job_id,
                operator=lg.operator,
                created_at=lg.created_at,
            )
            for lg in logs
        ],
    }
