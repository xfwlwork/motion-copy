from __future__ import annotations

import asyncio
import json
import math
import time
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from fastapi.responses import StreamingResponse
from sqlalchemy import case, func, or_
from sqlalchemy.orm import Session, defer

from ..auth import require_permissions, serialize_user
from ..config import settings
from ..database import SessionLocal, get_db
from ..models import (
    AiPromptConfig,
    CrawlJob,
    CrawlJobItem,
    CrawlJobLog,
    CrawlerRule,
    CrawlerSchedule,
    CreditLog,
    LlmModelConfig,
    MembershipOrder,
    MembershipPlan,
    RedemptionCode,
    Template,
    User,
    WorkbenchJob,
)
from ..schemas import (
    AdminCreditAdjustRequest,
    AdminOrderFulfillRequest,
    AdminTemplateUpdate,
    AdminUserUpdate,
    AdminWorkRefundRequest,
    AdminWorkUpdate,
    AiPromptOut,
    AiPromptTestOut,
    AiPromptTestRequest,
    AiPromptUpdate,
    CrawlJobDetailOut,
    CrawlJobItemOut,
    CrawlJobLogOut,
    CrawlJobOut,
    CrawlRunRequest,
    CrawlerRuleCreate,
    CrawlerRuleOut,
    CrawlerRuleUpdate,
    CrawlerScheduleCreate,
    CrawlerScheduleOut,
    CrawlerScheduleUpdate,
    CreditLogOut,
    LlmModelCreate,
    LlmModelOut,
    LlmModelTestOut,
    LlmModelTestRequest,
    LlmModelUpdate,
    MembershipOrderOut,
    MembershipPlanCreate,
    MembershipPlanOut,
    MembershipPlanUpdate,
    PointsRuleConfigOut,
    PointsRuleConfigUpdate,
    RedemptionCodeBatchCreate,
    RedemptionCodeOut,
    UserPublic,
)
from ..services.ai_config_service import (
    ModelNotAvailableError,
    PROMPT_DEFINITIONS,
    invalidate_ai_config_cache,
    list_prompt_configs,
    resolve_runtime_llm_config,
)
from ..services.cache import app_cache
from ..services.checkin_service import get_checkin_dau_stats
from ..services.credit_service import (
    get_points_rules,
    invalidate_user_entitlement,
    resolve_effective_membership,
    tier_label,
    update_points_rules,
    utcnow,
)
from ..services.event_bus import job_event_bus
from ..services.llm_client import mask_api_key, test_llm_connection
from ..services.membership_service import (
    MembershipServiceError,
    batch_create_redemption_codes,
    cancel_membership_order,
    fulfill_membership_order,
    grant_membership_to_user,
    serialize_order,
    serialize_plan,
    serialize_redemption_code,
)
from ..services.redis_client import redis_client
from ..services.serializer import serialize_template
from ..services.task_manager import TERMINAL_STATUSES, task_manager
from ..services.workbench_engine import (
    adjust_user_credits,
    build_scene_spec_with_ai,
    generate_ai_script,
)

router = APIRouter(prefix="/admin", tags=["admin"])


def _serialize_job(j: CrawlJob) -> CrawlJobOut:
    return CrawlJobOut(
        id=j.id,
        trigger_type=j.trigger_type,
        target=j.target,
        status=j.status,
        current_stage=j.current_stage,
        current_target=j.current_target,
        total_found=j.total_found,
        processed_count=j.processed_count,
        created_count=j.created_count,
        updated_count=j.updated_count,
        skipped_count=j.skipped_count,
        failed_count=j.failed_count,
        progress_percent=j.progress_percent,
        auto_publish=j.auto_publish,
        skip_existing=j.skip_existing,
        max_limit=j.max_limit,
        schedule_id=j.schedule_id,
        log_text=j.log_text,
        triggered_by=j.triggered_by,
        started_at=j.started_at,
        finished_at=j.finished_at,
    )


def _serialize_job_detail(db: Session, j: CrawlJob) -> CrawlJobDetailOut:
    logs = (
        db.query(CrawlJobLog)
        .filter(CrawlJobLog.job_id == j.id)
        .order_by(CrawlJobLog.id.asc())
        .all()
    )
    items = (
        db.query(CrawlJobItem)
        .filter(CrawlJobItem.job_id == j.id)
        .order_by(CrawlJobItem.id.asc())
        .all()
    )
    base = _serialize_job(j).model_dump()
    return CrawlJobDetailOut(
        **base,
        logs=[
            CrawlJobLogOut(
                id=lg.id,
                job_id=lg.job_id,
                level=lg.level,
                stage=lg.stage,
                target=lg.target,
                message=lg.message,
                created_at=lg.created_at,
            )
            for lg in logs
        ],
        items=[
            CrawlJobItemOut(
                id=it.id,
                job_id=it.job_id,
                repo_full_name=it.repo_full_name,
                template_slug=it.template_slug,
                template_title=it.template_title,
                framework=it.framework,
                outcome=it.outcome,
                review_status=it.review_status,
                media_status=it.media_status,
                duration_ms=it.duration_ms,
                message=it.message,
                created_at=it.created_at,
            )
            for it in items
        ],
    )


def _serialize_schedule(s: CrawlerSchedule) -> CrawlerScheduleOut:
    return CrawlerScheduleOut(
        id=s.id,
        name=s.name,
        enabled=s.enabled,
        interval_minutes=s.interval_minutes,
        max_limit=s.max_limit,
        auto_publish=s.auto_publish,
        skip_existing=s.skip_existing,
        next_run_at=s.next_run_at,
        last_run_at=s.last_run_at,
        last_job_id=s.last_job_id,
        created_at=s.created_at,
        updated_at=s.updated_at,
    )


def _paginate_query(query, page: int, page_size: int):
    """通用数据库层分页查询，自动校正越界页码"""
    total = query.count()
    total_pages = max(1, math.ceil(total / page_size)) if total > 0 else 1
    safe_page = min(max(1, page), total_pages)
    offset = (safe_page - 1) * page_size
    rows = query.offset(offset).limit(page_size).all()
    return rows, total, safe_page, page_size, total_pages


# ============== 1. 广场内容审核与编辑 ============== #


@router.get("/templates")
def admin_list_templates(
    review_status: str = Query(default="all"),
    q: str = Query(default=""),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=10, ge=1, le=100),
    _admin: User = Depends(require_permissions("templates:review")),
    db: Session = Depends(get_db),
):
    query = db.query(Template)
    if review_status and review_status != "all":
        query = query.filter(Template.review_status == review_status)
    q_clean = q.strip()
    if q_clean:
        like_pat = f"%{q_clean}%"
        query = query.filter(
            or_(
                Template.title.ilike(like_pat),
                Template.repo_full_name.ilike(like_pat),
                Template.summary.ilike(like_pat),
                Template.framework.ilike(like_pat),
            )
        )

    ordered = query.order_by(Template.updated_at.desc())
    rows, total, safe_page, safe_size, total_pages = _paginate_query(
        ordered, page, page_size
    )
    items = [serialize_template(r) for r in rows]

    status_rows = (
        db.query(Template.review_status, func.count(Template.id))
        .group_by(Template.review_status)
        .all()
    )
    status_map = {str(st): int(cnt) for st, cnt in status_rows}
    counts = {
        "all": sum(status_map.values()),
        "pending": status_map.get("pending", 0),
        "published": status_map.get("published", 0),
        "rejected": status_map.get("rejected", 0),
    }
    return {
        "counts": counts,
        "total": total,
        "page": safe_page,
        "page_size": safe_size,
        "total_pages": total_pages,
        "items": items,
    }


@router.patch("/templates/{slug}")
def admin_update_template(
    slug: str,
    payload: AdminTemplateUpdate,
    operator: User = Depends(require_permissions("templates:edit")),
    db: Session = Depends(get_db),
):
    row = db.query(Template).filter(Template.slug == slug).first()
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="模板不存在")

    if payload.title is not None:
        row.title = payload.title.strip()
    if payload.summary is not None:
        row.summary = payload.summary.strip()
    if payload.creative_intent is not None:
        row.creative_intent = payload.creative_intent.strip() or None
    if payload.categories is not None:
        row.categories_json = json.dumps(payload.categories, ensure_ascii=False)
    if payload.style_tags is not None:
        row.style_tags_json = json.dumps(payload.style_tags, ensure_ascii=False)
    if payload.is_featured is not None:
        row.is_featured = payload.is_featured
    if payload.review_note is not None:
        row.review_note = payload.review_note.strip() or None
    if payload.review_status is not None:
        row.review_status = payload.review_status
        row.reviewed_by = operator.username
        row.reviewed_at = datetime.now(timezone.utc)

    db.commit()
    db.refresh(row)
    app_cache.invalidate("templates")
    return serialize_template(row)


@router.delete("/templates/{slug}")
def admin_delete_template(
    slug: str,
    _operator: User = Depends(require_permissions("templates:edit")),
    db: Session = Depends(get_db),
):
    deleted = db.query(Template).filter(Template.slug == slug).delete()
    if not deleted:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="模板不存在")
    db.commit()
    app_cache.invalidate("templates")
    return {"ok": True, "slug": slug}


# ============== 2. 用户与权限管理 ============== #


@router.get("/users")
def admin_list_users(
    q: str = Query(default=""),
    role: str = Query(default="all"),
    membership_tier: str = Query(default="all"),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=10, ge=1, le=100),
    _admin: User = Depends(require_permissions("users:manage")),
    db: Session = Depends(get_db),
):
    query = db.query(User)
    if role and role != "all":
        query = query.filter(User.role == role)
    if membership_tier and membership_tier != "all":
        query = query.filter(User.membership_tier == membership_tier)
    q_clean = q.strip()
    if q_clean:
        like_pat = f"%{q_clean}%"
        query = query.filter(
            or_(User.username.ilike(like_pat), User.email.ilike(like_pat))
        )

    ordered = query.order_by(User.created_at.desc())
    rows, total, safe_page, safe_size, total_pages = _paginate_query(
        ordered, page, page_size
    )
    return {
        "total": total,
        "page": safe_page,
        "page_size": safe_size,
        "total_pages": total_pages,
        "items": [serialize_user(u) for u in rows],
    }


@router.patch("/users/{user_id}", response_model=UserPublic)
def admin_update_user(
    user_id: int,
    payload: AdminUserUpdate,
    operator: User = Depends(require_permissions("users:manage")),
    db: Session = Depends(get_db),
):
    target = db.query(User).filter(User.id == user_id).first()
    if not target:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="用户不存在")

    admin_count = (
        db.query(User).filter(User.role == "admin", User.is_active == True).count()  # noqa: E712
    )
    if target.role == "admin" and admin_count <= 1:
        if payload.role is not None and payload.role != "admin":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="不能降权系统中最后一个活跃管理员",
            )
        if payload.is_active is False:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="不能停用系统中最后一个活跃管理员",
            )

    if target.id == operator.id and payload.is_active is False:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="不能停用当前登录的管理员账号",
        )

    if payload.role is not None:
        target.role = payload.role
    if payload.is_active is not None:
        target.is_active = payload.is_active
    if payload.membership_tier is not None or payload.membership_duration_days is not None:
        next_tier = payload.membership_tier or target.membership_tier or "free"
        if next_tier == "free":
            target.membership_tier = "free"
            target.membership_expires_at = None
        elif payload.membership_duration_days is not None:
            grant_membership_to_user(
                db,
                target,
                target_tier=next_tier,
                duration_days=int(payload.membership_duration_days),
            )
            now = utcnow()
            dur_text = (
                f"{payload.membership_duration_days} 天"
                if payload.membership_duration_days > 0
                else "永久"
            )
            db.add(
                MembershipOrder(
                    order_no=f"MCA{now.strftime('%Y%m%d%H%M%S')}{target.id}",
                    user_id=target.id,
                    plan_name=f"后台开通 · {tier_label(next_tier)} ({dur_text})",
                    source="admin_grant",
                    payment_provider="manual",
                    status="completed",
                    target_tier=next_tier,
                    duration_days=int(payload.membership_duration_days),
                    credits_delta=0,
                    amount_cents=0,
                    expires_after=target.membership_expires_at,
                    remark=f"管理员 {operator.username} 后台授权",
                    paid_at=now,
                    completed_at=now,
                )
            )
        else:
            target.membership_tier = next_tier
        invalidate_user_entitlement(target.id)

    db.commit()
    db.refresh(target)
    return serialize_user(target)


@router.post("/users/{user_id}/credits")
def admin_adjust_user_credits(
    user_id: int,
    payload: AdminCreditAdjustRequest,
    operator: User = Depends(require_permissions("users:manage")),
    db: Session = Depends(get_db),
):
    """管理员手动充值或扣减用户积分，写入可审计的 CreditLog"""
    target = db.query(User).filter(User.id == user_id).first()
    if not target:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="用户不存在")
    if payload.delta == 0:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="积分变动值不能为 0")

    log = adjust_user_credits(
        db,
        target,
        delta=payload.delta,
        reason=payload.reason.strip(),
        operator=operator.username,
    )
    db.commit()
    db.refresh(target)
    db.refresh(log)
    return {
        "user": serialize_user(target),
        "log": CreditLogOut(
            id=log.id,
            user_id=log.user_id,
            delta=log.delta,
            balance_after=log.balance_after,
            biz_type=getattr(log, "biz_type", "admin_adjust") or "admin_adjust",
            reason=log.reason,
            job_id=log.job_id,
            operator=log.operator,
            created_at=log.created_at,
        ),
    }


# ============== 3. 采集规则管理 ============== #


@router.get("/crawler/rules")
def admin_list_crawler_rules(
    rule_type: str = Query(default="all"),
    q: str = Query(default=""),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=10, ge=1, le=100),
    _operator: User = Depends(require_permissions("crawler:manage")),
    db: Session = Depends(get_db),
):
    query = db.query(CrawlerRule)
    if rule_type and rule_type != "all":
        query = query.filter(CrawlerRule.rule_type == rule_type)
    q_clean = q.strip()
    if q_clean:
        like_pat = f"%{q_clean}%"
        query = query.filter(
            or_(CrawlerRule.value.ilike(like_pat), CrawlerRule.note.ilike(like_pat))
        )
    ordered = query.order_by(CrawlerRule.created_at.desc())
    rows, total, safe_page, safe_size, total_pages = _paginate_query(
        ordered, page, page_size
    )
    return {
        "total": total,
        "page": safe_page,
        "page_size": safe_size,
        "total_pages": total_pages,
        "items": [
            CrawlerRuleOut(
                id=r.id,
                rule_type=r.rule_type,
                value=r.value,
                enabled=r.enabled,
                auto_publish=r.auto_publish,
                note=r.note,
                created_at=r.created_at,
            )
            for r in rows
        ],
    }


@router.post("/crawler/rules", response_model=CrawlerRuleOut, status_code=status.HTTP_201_CREATED)
def admin_create_crawler_rule(
    payload: CrawlerRuleCreate,
    _operator: User = Depends(require_permissions("crawler:manage")),
    db: Session = Depends(get_db),
):
    val = payload.value.strip()
    if db.query(CrawlerRule).filter(CrawlerRule.value == val).first():
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="该采集规则已存在")
    rule = CrawlerRule(
        rule_type=payload.rule_type,
        value=val,
        enabled=payload.enabled,
        auto_publish=payload.auto_publish,
        note=payload.note.strip() if payload.note else None,
    )
    db.add(rule)
    db.commit()
    db.refresh(rule)
    return CrawlerRuleOut(
        id=rule.id,
        rule_type=rule.rule_type,
        value=rule.value,
        enabled=rule.enabled,
        auto_publish=rule.auto_publish,
        note=rule.note,
        created_at=rule.created_at,
    )


@router.patch("/crawler/rules/{rule_id}", response_model=CrawlerRuleOut)
def admin_update_crawler_rule(
    rule_id: int,
    payload: CrawlerRuleUpdate,
    _operator: User = Depends(require_permissions("crawler:manage")),
    db: Session = Depends(get_db),
):
    rule = db.query(CrawlerRule).filter(CrawlerRule.id == rule_id).first()
    if not rule:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="规则不存在")
    if payload.enabled is not None:
        rule.enabled = payload.enabled
    if payload.auto_publish is not None:
        rule.auto_publish = payload.auto_publish
    if payload.note is not None:
        rule.note = payload.note.strip() or None
    db.commit()
    db.refresh(rule)
    return CrawlerRuleOut(
        id=rule.id,
        rule_type=rule.rule_type,
        value=rule.value,
        enabled=rule.enabled,
        auto_publish=rule.auto_publish,
        note=rule.note,
        created_at=rule.created_at,
    )


@router.delete("/crawler/rules/{rule_id}")
def admin_delete_crawler_rule(
    rule_id: int,
    _operator: User = Depends(require_permissions("crawler:manage")),
    db: Session = Depends(get_db),
):
    deleted = db.query(CrawlerRule).filter(CrawlerRule.id == rule_id).delete()
    if not deleted:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="规则不存在")
    db.commit()
    return {"ok": True, "id": rule_id}


# ============== 4. 异步采集任务、实时进度与取消 ============== #


@router.post("/crawler/run", response_model=CrawlJobOut, status_code=status.HTTP_202_ACCEPTED)
async def admin_run_crawl(
    payload: CrawlRunRequest,
    operator: User = Depends(require_permissions("crawler:manage")),
    db: Session = Depends(get_db),
):
    """创建异步采集任务并立即返回（非阻塞），后台实时推进进度与写日志"""
    if payload.mode == "single":
        if not payload.repo_url or not payload.repo_url.strip():
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="单仓采集必须填写 GitHub 仓库地址",
            )
        target_label = payload.repo_url.strip()
        skip_existing = False
    else:
        target_label = f"batch-rules (limit={payload.limit})"
        skip_existing = payload.skip_existing

    job = task_manager.enqueue_job(
        db,
        trigger_type=payload.mode,
        target=target_label,
        triggered_by=operator.username,
        auto_publish=payload.auto_publish,
        skip_existing=skip_existing,
        max_limit=payload.limit,
    )
    return _serialize_job(job)


@router.get("/crawler/jobs")
def admin_list_crawl_jobs(
    job_status: str = Query(default="all", alias="status"),
    trigger_type: str = Query(default="all"),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=10, ge=1, le=100),
    _operator: User = Depends(require_permissions("crawler:manage")),
    db: Session = Depends(get_db),
):
    query = db.query(CrawlJob)
    if job_status and job_status != "all":
        query = query.filter(CrawlJob.status == job_status)
    if trigger_type and trigger_type != "all":
        query = query.filter(CrawlJob.trigger_type == trigger_type)
    ordered = query.order_by(CrawlJob.started_at.desc())
    rows, total, safe_page, safe_size, total_pages = _paginate_query(
        ordered, page, page_size
    )
    return {
        "total": total,
        "page": safe_page,
        "page_size": safe_size,
        "total_pages": total_pages,
        "items": [_serialize_job(j) for j in rows],
    }


@router.get("/crawler/jobs/{job_id}", response_model=CrawlJobDetailOut)
def admin_get_crawl_job_detail(
    job_id: int,
    _operator: User = Depends(require_permissions("crawler:manage")),
    db: Session = Depends(get_db),
):
    job = db.query(CrawlJob).filter(CrawlJob.id == job_id).first()
    if not job:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="采集任务不存在")
    return _serialize_job_detail(db, job)


@router.post("/crawler/jobs/{job_id}/cancel", response_model=CrawlJobOut)
def admin_cancel_crawl_job(
    job_id: int,
    _operator: User = Depends(require_permissions("crawler:manage")),
    db: Session = Depends(get_db),
):
    job = db.query(CrawlJob).filter(CrawlJob.id == job_id).first()
    if not job:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="采集任务不存在")
    if job.status in TERMINAL_STATUSES:
        return _serialize_job(job)

    signalled = task_manager.request_cancel(job_id)
    if not signalled:
        job.status = "cancelled"
        job.current_stage = "cancelled"
        job.finished_at = datetime.now(timezone.utc)
        db.commit()
        db.refresh(job)
    return _serialize_job(job)


@router.get("/crawler/jobs/{job_id}/stream")
async def admin_stream_crawl_job(
    job_id: int,
    request: Request,
    _operator: User = Depends(require_permissions("crawler:manage")),
):
    """SSE 实时推送任务状态、进度、过程日志与结果明细（事件驱动 + 线程池查库，消除 1s 全表轮询）"""

    def _fetch_crawl_snapshot(last_signature: str) -> tuple[str, str, dict | None]:
        db = SessionLocal()
        try:
            job = db.query(CrawlJob).filter(CrawlJob.id == job_id).first()
            if not job:
                return "missing", "", None
            log_cnt = db.query(func.count(CrawlJobLog.id)).filter(CrawlJobLog.job_id == job_id).scalar() or 0
            item_cnt = db.query(func.count(CrawlJobItem.id)).filter(CrawlJobItem.job_id == job_id).scalar() or 0
            sig = f"{job.status}:{job.processed_count}:{job.progress_percent}:{log_cnt}:{item_cnt}:{job.current_target}"
            if sig == last_signature and job.status not in TERMINAL_STATUSES:
                return "unchanged", sig, None
            detail = _serialize_job_detail(db, job)
            return detail.status, sig, detail.model_dump(mode="json")
        finally:
            db.close()

    async def event_generator():
        last_signature = ""
        try:
            async with job_event_bus.subscribe(f"crawl:{job_id}") as queue:
                deadline = asyncio.get_running_loop().time() + 600.0
                while asyncio.get_running_loop().time() < deadline:
                    if await request.is_disconnected():
                        return
                    st, sig, payload = await asyncio.to_thread(
                        _fetch_crawl_snapshot, last_signature
                    )
                    if st == "missing":
                        yield f"event: error\ndata: {json.dumps({'detail': '任务不存在'}, ensure_ascii=False)}\n\n"
                        return
                    if payload is not None:
                        last_signature = sig
                        yield f"event: progress\ndata: {json.dumps(payload, ensure_ascii=False)}\n\n"
                        if st in TERMINAL_STATUSES:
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
        event_generator(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


# ============== 5. 定时采集计划管理 ============== #


@router.get("/crawler/schedules", response_model=list[CrawlerScheduleOut])
def admin_list_schedules(
    _operator: User = Depends(require_permissions("crawler:manage")),
    db: Session = Depends(get_db),
):
    rows = db.query(CrawlerSchedule).order_by(CrawlerSchedule.id.asc()).all()
    return [_serialize_schedule(s) for s in rows]


@router.post(
    "/crawler/schedules",
    response_model=CrawlerScheduleOut,
    status_code=status.HTTP_201_CREATED,
)
def admin_create_schedule(
    payload: CrawlerScheduleCreate,
    _operator: User = Depends(require_permissions("crawler:manage")),
    db: Session = Depends(get_db),
):
    now = datetime.now(timezone.utc)
    sched = CrawlerSchedule(
        name=payload.name.strip(),
        enabled=payload.enabled,
        interval_minutes=payload.interval_minutes,
        max_limit=payload.max_limit,
        auto_publish=payload.auto_publish,
        skip_existing=payload.skip_existing,
        next_run_at=now + timedelta(minutes=payload.interval_minutes) if payload.enabled else None,
    )
    db.add(sched)
    db.commit()
    db.refresh(sched)
    return _serialize_schedule(sched)


@router.patch("/crawler/schedules/{schedule_id}", response_model=CrawlerScheduleOut)
def admin_update_schedule(
    schedule_id: int,
    payload: CrawlerScheduleUpdate,
    _operator: User = Depends(require_permissions("crawler:manage")),
    db: Session = Depends(get_db),
):
    sched = db.query(CrawlerSchedule).filter(CrawlerSchedule.id == schedule_id).first()
    if not sched:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="定时计划不存在")
    now = datetime.now(timezone.utc)
    if payload.name is not None:
        sched.name = payload.name.strip()
    if payload.interval_minutes is not None:
        sched.interval_minutes = payload.interval_minutes
    if payload.max_limit is not None:
        sched.max_limit = payload.max_limit
    if payload.auto_publish is not None:
        sched.auto_publish = payload.auto_publish
    if payload.skip_existing is not None:
        sched.skip_existing = payload.skip_existing
    if payload.enabled is not None:
        sched.enabled = payload.enabled
    if sched.enabled:
        sched.next_run_at = now + timedelta(minutes=sched.interval_minutes)
    else:
        sched.next_run_at = None

    db.commit()
    db.refresh(sched)
    return _serialize_schedule(sched)


@router.delete("/crawler/schedules/{schedule_id}")
def admin_delete_schedule(
    schedule_id: int,
    _operator: User = Depends(require_permissions("crawler:manage")),
    db: Session = Depends(get_db),
):
    deleted = db.query(CrawlerSchedule).filter(CrawlerSchedule.id == schedule_id).delete()
    if not deleted:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="定时计划不存在")
    db.commit()
    return {"ok": True, "id": schedule_id}


@router.post(
    "/crawler/schedules/{schedule_id}/trigger",
    response_model=CrawlJobOut,
    status_code=status.HTTP_202_ACCEPTED,
)
async def admin_trigger_schedule_now(
    schedule_id: int,
    operator: User = Depends(require_permissions("crawler:manage")),
    db: Session = Depends(get_db),
):
    sched = db.query(CrawlerSchedule).filter(CrawlerSchedule.id == schedule_id).first()
    if not sched:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="定时计划不存在")

    now = datetime.now(timezone.utc)
    job = task_manager.enqueue_job(
        db,
        trigger_type="scheduled",
        target=f"schedule:{sched.name}",
        triggered_by=operator.username,
        auto_publish=sched.auto_publish,
        skip_existing=sched.skip_existing,
        max_limit=sched.max_limit,
        schedule_id=sched.id,
    )
    sched.last_run_at = now
    sched.last_job_id = job.id
    if sched.enabled:
        sched.next_run_at = now + timedelta(minutes=sched.interval_minutes)
    db.commit()
    return _serialize_job(job)


# ============== 6. 用户作品管理（工作台成片） ============== #


def _serialize_admin_work(
    job: WorkbenchJob,
    author: User | None,
    *,
    include_spec: bool = True,
    has_spec_override: bool | None = None,
) -> dict:
    has_spec = (
        bool(has_spec_override)
        if has_spec_override is not None
        else bool(job.scene_spec_json)
    )
    spec = None
    if include_spec and job.scene_spec_json:
        try:
            spec = json.loads(job.scene_spec_json)
        except Exception:
            spec = None
    return {
        "id": job.id,
        "user_id": job.user_id,
        "author_username": author.username if author else f"user#{job.user_id}",
        "author_email": author.email if author else "",
        "author_tier": (getattr(author, "membership_tier", "free") or "free")
        if author
        else "free",
        "template_id": job.template_id,
        "template_name": job.template_name,
        "speed_tier": job.speed_tier,
        "credits_cost": job.credits_cost,
        "credits_refunded": job.credits_refunded,
        "script_text": job.script_text,
        "reference_image_url": job.reference_image_url,
        "accent_color": job.accent_color,
        "status": job.status,
        "stage_label": job.stage_label,
        "progress_percent": job.progress_percent,
        "moderation_status": getattr(job, "moderation_status", "normal") or "normal",
        "admin_note": getattr(job, "admin_note", None),
        "has_spec": has_spec,
        "scene_spec": spec,
        "error_message": job.error_message,
        "created_at": job.created_at,
        "finished_at": job.finished_at,
        "updated_at": job.updated_at,
    }


@router.get("/works")
def admin_list_works(
    job_status: str = Query(default="all", alias="status"),
    moderation_status: str = Query(default="all"),
    template_id: str = Query(default="all"),
    speed_tier: str = Query(default="all"),
    q: str = Query(default=""),
    include_spec: bool = Query(default=True),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=10, ge=1, le=100),
    _operator: User = Depends(require_permissions("works:manage")),
    db: Session = Depends(get_db),
):
    if include_spec:
        query = db.query(WorkbenchJob, User).outerjoin(User, WorkbenchJob.user_id == User.id)
    else:
        query = (
            db.query(WorkbenchJob, User, WorkbenchJob.scene_spec_json.isnot(None))
            .options(defer(WorkbenchJob.scene_spec_json))
            .outerjoin(User, WorkbenchJob.user_id == User.id)
        )

    if job_status and job_status != "all":
        if job_status == "working":
            query = query.filter(WorkbenchJob.status.in_(["queued", "processing"]))
        else:
            query = query.filter(WorkbenchJob.status == job_status)

    if moderation_status and moderation_status != "all":
        query = query.filter(WorkbenchJob.moderation_status == moderation_status)

    if template_id and template_id != "all":
        query = query.filter(WorkbenchJob.template_id == template_id)

    if speed_tier and speed_tier != "all":
        query = query.filter(WorkbenchJob.speed_tier == speed_tier)

    q_clean = q.strip()
    if q_clean:
        like_pat = f"%{q_clean}%"
        conds = [
            WorkbenchJob.script_text.ilike(like_pat),
            WorkbenchJob.template_name.ilike(like_pat),
            User.username.ilike(like_pat),
            User.email.ilike(like_pat),
        ]
        clean_id = q_clean.lstrip("#")
        if clean_id.isdigit():
            conds.append(WorkbenchJob.id == int(clean_id))
        query = query.filter(or_(*conds))

    ordered = query.order_by(WorkbenchJob.created_at.desc(), WorkbenchJob.id.desc())
    rows, total, safe_page, safe_size, total_pages = _paginate_query(
        ordered, page, page_size
    )

    agg = (
        db.query(
            func.count(WorkbenchJob.id),
            func.sum(case((WorkbenchJob.status == "completed", 1), else_=0)),
            func.sum(
                case((WorkbenchJob.status.in_(["queued", "processing"]), 1), else_=0)
            ),
            func.sum(case((WorkbenchJob.status == "failed", 1), else_=0)),
            func.sum(case((WorkbenchJob.moderation_status == "featured", 1), else_=0)),
            func.sum(case((WorkbenchJob.moderation_status == "hidden", 1), else_=0)),
        )
        .one()
    )
    counts = {
        "all": int(agg[0] or 0),
        "completed": int(agg[1] or 0),
        "working": int(agg[2] or 0),
        "failed": int(agg[3] or 0),
        "featured": int(agg[4] or 0),
        "hidden": int(agg[5] or 0),
    }

    if include_spec:
        items = [_serialize_admin_work(job, author, include_spec=True) for job, author in rows]
    else:
        items = [
            _serialize_admin_work(
                job, author, include_spec=False, has_spec_override=bool(has_spec)
            )
            for job, author, has_spec in rows
        ]

    return {
        "counts": counts,
        "total": total,
        "page": safe_page,
        "page_size": safe_size,
        "total_pages": total_pages,
        "items": items,
    }


@router.get("/works/{job_id}")
def admin_get_work_detail(
    job_id: int,
    _operator: User = Depends(require_permissions("works:manage")),
    db: Session = Depends(get_db),
):
    row = (
        db.query(WorkbenchJob, User)
        .outerjoin(User, WorkbenchJob.user_id == User.id)
        .filter(WorkbenchJob.id == job_id)
        .first()
    )
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="作品不存在")
    job, author = row
    return _serialize_admin_work(job, author, include_spec=True)


@router.patch("/works/{job_id}")
def admin_update_work(
    job_id: int,
    payload: AdminWorkUpdate,
    _operator: User = Depends(require_permissions("works:manage")),
    db: Session = Depends(get_db),
):
    job = db.query(WorkbenchJob).filter(WorkbenchJob.id == job_id).first()
    if not job:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="作品不存在")

    if payload.moderation_status is not None:
        job.moderation_status = payload.moderation_status
    if payload.admin_note is not None:
        job.admin_note = payload.admin_note.strip() or None

    db.commit()
    db.refresh(job)
    author = db.query(User).filter(User.id == job.user_id).first()
    return _serialize_admin_work(job, author)


@router.post("/works/{job_id}/refund")
def admin_refund_work(
    job_id: int,
    payload: AdminWorkRefundRequest,
    operator: User = Depends(require_permissions("works:manage")),
    db: Session = Depends(get_db),
):
    """管理员对未退分的作品一键退还积分（防重复退分，写入审计日志）"""
    job = db.query(WorkbenchJob).filter(WorkbenchJob.id == job_id).first()
    if not job:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="作品不存在")
    if job.credits_refunded:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="该作品积分已退还，请勿重复操作"
        )
    if job.credits_cost <= 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="该作品未消耗积分"
        )

    author = db.query(User).filter(User.id == job.user_id).first()
    if not author:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="作品所属用户不存在")

    log = adjust_user_credits(
        db,
        author,
        delta=job.credits_cost,
        reason=f"{payload.reason.strip()}（作品 #{job.id}）",
        job_id=job.id,
        operator=operator.username,
        biz_type="workbench_refund",
    )
    job.credits_refunded = True
    db.commit()
    db.refresh(job)
    db.refresh(author)
    db.refresh(log)
    return {
        "work": _serialize_admin_work(job, author),
        "refunded": job.credits_cost,
        "author_credits": author.credits,
    }


@router.delete("/works/{job_id}")
def admin_delete_work(
    job_id: int,
    _operator: User = Depends(require_permissions("works:manage")),
    db: Session = Depends(get_db),
):
    deleted = db.query(WorkbenchJob).filter(WorkbenchJob.id == job_id).delete()
    if not deleted:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="作品不存在")
    db.commit()
    return {"ok": True, "id": job_id}


# ============== 7. AI 模型接入、等级权限与提示词配置 ============== #


def _serialize_llm_model(m: LlmModelConfig) -> LlmModelOut:
    raw_key = (m.api_key or "").strip()
    return LlmModelOut(
        id=m.id,
        name=m.name,
        provider_label=m.provider_label or "OpenAI 兼容",
        base_url=m.base_url,
        has_api_key=bool(raw_key),
        api_key_masked=mask_api_key(raw_key),
        model_id=m.model_id,
        min_membership_tier=m.min_membership_tier,  # type: ignore[arg-type]
        is_enabled=bool(m.is_enabled),
        is_default=bool(m.is_default),
        sort_order=int(m.sort_order or 100),
        timeout_seconds=int(m.timeout_seconds or 25),
        description=m.description or "",
        last_test_status=m.last_test_status or "untested",
        last_test_latency_ms=m.last_test_latency_ms,
        last_test_message=m.last_test_message,
        last_tested_at=m.last_tested_at,
        created_at=m.created_at,
        updated_at=m.updated_at,
    )


@router.get("/ai/models", response_model=list[LlmModelOut])
def admin_list_ai_models(
    _operator: User = Depends(require_permissions("ai:manage")),
    db: Session = Depends(get_db),
):
    rows = (
        db.query(LlmModelConfig)
        .order_by(
            LlmModelConfig.is_default.desc(),
            LlmModelConfig.sort_order.asc(),
            LlmModelConfig.id.asc(),
        )
        .all()
    )
    return [_serialize_llm_model(m) for m in rows]


@router.post("/ai/models", response_model=LlmModelOut, status_code=status.HTTP_201_CREATED)
def admin_create_ai_model(
    payload: LlmModelCreate,
    _operator: User = Depends(require_permissions("ai:manage")),
    db: Session = Depends(get_db),
):
    has_any = db.query(LlmModelConfig.id).first() is not None
    should_default = bool(payload.is_default or (not has_any and payload.is_enabled))
    if should_default:
        db.query(LlmModelConfig).update({LlmModelConfig.is_default: False})

    row = LlmModelConfig(
        name=payload.name.strip(),
        provider_label=payload.provider_label.strip() or "OpenAI 兼容",
        base_url=payload.base_url.strip().rstrip("/"),
        api_key=payload.api_key.strip(),
        model_id=payload.model_id.strip(),
        min_membership_tier=payload.min_membership_tier,
        is_enabled=payload.is_enabled,
        is_default=should_default,
        sort_order=payload.sort_order,
        timeout_seconds=payload.timeout_seconds,
        description=payload.description.strip(),
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    invalidate_ai_config_cache()
    return _serialize_llm_model(row)


@router.patch("/ai/models/{config_id}", response_model=LlmModelOut)
def admin_update_ai_model(
    config_id: int,
    payload: LlmModelUpdate,
    _operator: User = Depends(require_permissions("ai:manage")),
    db: Session = Depends(get_db),
):
    row = db.query(LlmModelConfig).filter(LlmModelConfig.id == config_id).first()
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="AI 模型配置不存在")

    if payload.name is not None:
        row.name = payload.name.strip()
    if payload.provider_label is not None:
        row.provider_label = payload.provider_label.strip() or "OpenAI 兼容"
    if payload.base_url is not None:
        row.base_url = payload.base_url.strip().rstrip("/")
    # 密钥留空不覆盖已有密钥，防止误清空
    if payload.api_key is not None and payload.api_key.strip():
        row.api_key = payload.api_key.strip()
    if payload.model_id is not None:
        row.model_id = payload.model_id.strip()
    if payload.min_membership_tier is not None:
        row.min_membership_tier = payload.min_membership_tier
    if payload.is_enabled is not None:
        row.is_enabled = payload.is_enabled
        if not payload.is_enabled:
            row.is_default = False
    if payload.sort_order is not None:
        row.sort_order = payload.sort_order
    if payload.timeout_seconds is not None:
        row.timeout_seconds = payload.timeout_seconds
    if payload.description is not None:
        row.description = payload.description.strip()
    if payload.is_default is True:
        db.query(LlmModelConfig).filter(LlmModelConfig.id != row.id).update(
            {LlmModelConfig.is_default: False}
        )
        row.is_default = True
        row.is_enabled = True
    elif payload.is_default is False:
        row.is_default = False

    db.commit()
    db.refresh(row)
    invalidate_ai_config_cache()
    return _serialize_llm_model(row)


@router.delete("/ai/models/{config_id}")
def admin_delete_ai_model(
    config_id: int,
    _operator: User = Depends(require_permissions("ai:manage")),
    db: Session = Depends(get_db),
):
    row = db.query(LlmModelConfig).filter(LlmModelConfig.id == config_id).first()
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="AI 模型配置不存在")
    was_default = bool(row.is_default)
    db.delete(row)
    db.flush()

    if was_default:
        replacement = (
            db.query(LlmModelConfig)
            .filter(LlmModelConfig.is_enabled == True)  # noqa: E712
            .order_by(LlmModelConfig.sort_order.asc(), LlmModelConfig.id.asc())
            .first()
        )
        if replacement:
            replacement.is_default = True

    db.commit()
    invalidate_ai_config_cache()
    return {"ok": True, "deleted_id": config_id}


@router.post("/ai/models/test", response_model=LlmModelTestOut)
async def admin_test_ai_model(
    payload: LlmModelTestRequest,
    _operator: User = Depends(require_permissions("ai:manage")),
    db: Session = Depends(get_db),
):
    """在线测试已保存模型或表单临时参数与 OpenAI 兼容网关的连通性"""
    saved_row: LlmModelConfig | None = None
    if payload.model_config_id is not None:
        saved_row = (
            db.query(LlmModelConfig)
            .filter(LlmModelConfig.id == payload.model_config_id)
            .first()
        )
        if not saved_row:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND, detail="指定的 AI 模型配置不存在"
            )

    base_url = (
        (payload.base_url or "").strip()
        or (saved_row.base_url if saved_row else "")
        or settings.LLM_API_BASE_URL
    )
    api_key = (
        (payload.api_key or "").strip()
        or (saved_row.api_key if saved_row else "")
        or settings.LLM_API_KEY
    )
    model_id = (
        (payload.model_id or "").strip()
        or (saved_row.model_id if saved_row else "")
        or settings.LLM_MODEL
    )
    timeout_sec = float(
        payload.timeout_seconds
        if payload.timeout_seconds
        else (saved_row.timeout_seconds if saved_row else 20)
    )

    result = await test_llm_connection(
        base_url=base_url,
        api_key=api_key,
        model=model_id,
        timeout=timeout_sec,
    )

    # 若直接测试已保存模型且未覆盖连接参数，回写最近测试状态便于后台观测
    if (
        saved_row is not None
        and not (payload.base_url and payload.base_url.strip())
        and not (payload.api_key and payload.api_key.strip())
        and not (payload.model_id and payload.model_id.strip())
    ):
        saved_row.last_test_status = "ok" if result["ok"] else "error"
        saved_row.last_test_latency_ms = int(result["latency_ms"])
        saved_row.last_test_message = (
            (result["reply_preview"] or "连接成功")[:220]
            if result["ok"]
            else (result["error"] or "连接失败")[:220]
        )
        saved_row.last_tested_at = datetime.now(timezone.utc)
        db.commit()

    return LlmModelTestOut(**result)


@router.get("/ai/prompts", response_model=list[AiPromptOut])
def admin_list_ai_prompts(
    _operator: User = Depends(require_permissions("ai:manage")),
    db: Session = Depends(get_db),
):
    return [AiPromptOut(**item) for item in list_prompt_configs(db)]


@router.put("/ai/prompts/{prompt_key}", response_model=AiPromptOut)
def admin_update_ai_prompt(
    prompt_key: str,
    payload: AiPromptUpdate,
    operator: User = Depends(require_permissions("ai:manage")),
    db: Session = Depends(get_db),
):
    meta = PROMPT_DEFINITIONS.get(prompt_key)
    if not meta:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=f"不支持的提示词键：{prompt_key}"
        )

    row = db.query(AiPromptConfig).filter(AiPromptConfig.key == prompt_key).first()
    if payload.reset_to_default:
        if row:
            db.delete(row)
            db.commit()
    else:
        prompt_text = (payload.system_prompt or "").strip()
        if len(prompt_text) < 10:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="提示词内容不能少于 10 个字符",
            )
        if not row:
            row = AiPromptConfig(
                key=prompt_key,
                name=meta["name"],
                description=meta["description"],
                system_prompt=prompt_text,
                updated_by=operator.username,
            )
            db.add(row)
        else:
            row.system_prompt = prompt_text
            row.updated_by = operator.username
            row.updated_at = datetime.now(timezone.utc)
        db.commit()

    invalidate_ai_config_cache()
    is_custom = bool(
        not payload.reset_to_default
        and row is not None
        and row.system_prompt
        and row.system_prompt.strip()
    )
    return AiPromptOut(
        key=prompt_key,
        name=row.name if is_custom and row and row.name else meta["name"],
        description=meta["description"],
        system_prompt=row.system_prompt if is_custom and row else meta["default_prompt"],
        default_prompt=meta["default_prompt"],
        is_customized=is_custom,
        updated_by=row.updated_by if is_custom and row else None,
        updated_at=row.updated_at if is_custom and row else None,
    )


@router.post("/ai/prompts/test", response_model=AiPromptTestOut)
async def admin_test_ai_prompt(
    payload: AiPromptTestRequest,
    _operator: User = Depends(require_permissions("ai:manage")),
    db: Session = Depends(get_db),
):
    """使用编辑中的提示词草稿与指定模型一键试跑，不修改线上已保存提示词"""
    try:
        runtime_llm = resolve_runtime_llm_config(
            db,
            model_config_id=payload.model_config_id,
            membership_tier="svip",
            enforce_tier=False,
        )
    except ModelNotAvailableError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))

    if runtime_llm is None:
        return AiPromptTestOut(
            ok=False,
            latency_ms=0,
            generated_by="rule",
            error="当前没有已启用且配置了密钥的 AI 模型，请先在上方添加并启用至少一个模型。",
        )

    started = time.perf_counter()
    if payload.key == "script_writer":
        res = await generate_ai_script(
            topic=payload.topic,
            template_id=payload.template_id,
            auto_recommend_template=payload.auto_recommend_template,
            runtime_llm=runtime_llm,
            system_prompt_override=payload.system_prompt,
        )
        latency_ms = int((time.perf_counter() - started) * 1000)
        ok = res["generated_by"] == "llm"
        return AiPromptTestOut(
            ok=ok,
            latency_ms=latency_ms,
            generated_by=res["generated_by"],
            model_name=runtime_llm.name,
            script_text=res["script_text"],
            recommended_template_id=res["recommended_template_id"],
            recommended_accent=res["recommended_accent"],
            reason=res["reason"],
            error=None if ok else "模型调用失败或未按约定 JSON 格式返回，已触发规则兜底。",
        )

    spec = await build_scene_spec_with_ai(
        template_id=payload.template_id,
        script_text=payload.topic,
        reference_image_url=None,
        accent_color=None,
        speed_tier="svip",
        resolution="720p",
        target_duration=None,
        runtime_llm=runtime_llm,
        system_prompt_override=payload.system_prompt,
    )
    latency_ms = int((time.perf_counter() - started) * 1000)
    ok = spec.get("generatedBy") == "llm"
    return AiPromptTestOut(
        ok=ok,
        latency_ms=latency_ms,
        generated_by="llm" if ok else "rule",
        model_name=runtime_llm.name,
        scenes=spec.get("scenes", []),
        total_duration_sec=float(spec.get("totalDurationSec") or 0),
        error=None if ok else "模型调用失败或未按分镜 JSON 格式返回，已触发规则兜底。",
    )


# ============== 7. 会员、签到规则、套餐、卡密、订单与全站积分审计 ============== #


@router.get("/membership/overview")
def admin_membership_overview(
    _operator: User = Depends(require_permissions("users:manage")),
    db: Session = Depends(get_db),
):
    tier_rows = (
        db.query(User.membership_tier, func.count(User.id))
        .group_by(User.membership_tier)
        .all()
    )
    tier_counts = {"free": 0, "pro": 0, "svip": 0}
    for t, cnt in tier_rows:
        key = (t or "free").lower()
        if key in tier_counts:
            tier_counts[key] = int(cnt)

    total_credits_balance = int(
        db.query(func.coalesce(func.sum(User.credits), 0)).scalar() or 0
    )
    total_issued = int(
        db.query(func.coalesce(func.sum(CreditLog.delta), 0))
        .filter(CreditLog.delta > 0)
        .scalar()
        or 0
    )
    total_consumed = abs(
        int(
            db.query(func.coalesce(func.sum(CreditLog.delta), 0))
            .filter(CreditLog.delta < 0)
            .scalar()
            or 0
        )
    )
    active_codes = (
        db.query(RedemptionCode).filter(RedemptionCode.status == "active").count()
    )
    used_codes = (
        db.query(RedemptionCode).filter(RedemptionCode.status == "used").count()
    )
    pending_orders = (
        db.query(MembershipOrder).filter(MembershipOrder.status == "pending").count()
    )
    completed_orders = (
        db.query(MembershipOrder).filter(MembershipOrder.status == "completed").count()
    )

    dau = get_checkin_dau_stats(db)
    return {
        "redis": redis_client.health_info(),
        "checkin": dau,
        "tiers": tier_counts,
        "credits": {
            "total_balance": total_credits_balance,
            "total_issued": total_issued,
            "total_consumed": total_consumed,
        },
        "codes": {"active": active_codes, "used": used_codes},
        "orders": {"pending": pending_orders, "completed": completed_orders},
    }


@router.get("/membership/rules", response_model=PointsRuleConfigOut)
def admin_get_points_rules(
    _operator: User = Depends(require_permissions("users:manage")),
    db: Session = Depends(get_db),
):
    return PointsRuleConfigOut(**get_points_rules(db))


@router.patch("/membership/rules", response_model=PointsRuleConfigOut)
def admin_update_points_rules(
    payload: PointsRuleConfigUpdate,
    operator: User = Depends(require_permissions("users:manage")),
    db: Session = Depends(get_db),
):
    updated = update_points_rules(
        db,
        payload.model_dump(exclude_none=True),
        operator=operator.username,
    )
    return PointsRuleConfigOut(**updated)


@router.get("/membership/plans")
def admin_list_membership_plans(
    _operator: User = Depends(require_permissions("users:manage")),
    db: Session = Depends(get_db),
):
    rows = (
        db.query(MembershipPlan)
        .order_by(MembershipPlan.sort_order.asc(), MembershipPlan.id.asc())
        .all()
    )
    return {"items": [MembershipPlanOut(**serialize_plan(r)) for r in rows]}


@router.post("/membership/plans", response_model=MembershipPlanOut, status_code=status.HTTP_201_CREATED)
def admin_create_membership_plan(
    payload: MembershipPlanCreate,
    _operator: User = Depends(require_permissions("users:manage")),
    db: Session = Depends(get_db),
):
    code = payload.code.strip().lower()
    if db.query(MembershipPlan).filter(MembershipPlan.code == code).first():
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="套餐编码已存在")
    row = MembershipPlan(
        code=code,
        name=payload.name.strip(),
        plan_type=payload.plan_type,
        target_tier=payload.target_tier,
        duration_days=payload.duration_days,
        bonus_credits=payload.bonus_credits,
        price_cents=payload.price_cents,
        badge=payload.badge.strip() if payload.badge else None,
        description=payload.description.strip(),
        features_json=json.dumps(payload.features, ensure_ascii=False),
        is_enabled=payload.is_enabled,
        sort_order=payload.sort_order,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return MembershipPlanOut(**serialize_plan(row))


@router.patch("/membership/plans/{plan_id}", response_model=MembershipPlanOut)
def admin_update_membership_plan(
    plan_id: int,
    payload: MembershipPlanUpdate,
    _operator: User = Depends(require_permissions("users:manage")),
    db: Session = Depends(get_db),
):
    row = db.query(MembershipPlan).filter(MembershipPlan.id == plan_id).first()
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="套餐不存在")
    if payload.name is not None:
        row.name = payload.name.strip()
    if payload.plan_type is not None:
        row.plan_type = payload.plan_type
    if payload.target_tier is not None:
        row.target_tier = payload.target_tier
    if payload.duration_days is not None:
        row.duration_days = payload.duration_days
    if payload.bonus_credits is not None:
        row.bonus_credits = payload.bonus_credits
    if payload.price_cents is not None:
        row.price_cents = payload.price_cents
    if payload.badge is not None:
        row.badge = payload.badge.strip() or None
    if payload.description is not None:
        row.description = payload.description.strip()
    if payload.features is not None:
        row.features_json = json.dumps(payload.features, ensure_ascii=False)
    if payload.is_enabled is not None:
        row.is_enabled = payload.is_enabled
    if payload.sort_order is not None:
        row.sort_order = payload.sort_order
    db.commit()
    db.refresh(row)
    return MembershipPlanOut(**serialize_plan(row))


@router.delete("/membership/plans/{plan_id}")
def admin_delete_membership_plan(
    plan_id: int,
    _operator: User = Depends(require_permissions("users:manage")),
    db: Session = Depends(get_db),
):
    row = db.query(MembershipPlan).filter(MembershipPlan.id == plan_id).first()
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="套餐不存在")
    db.delete(row)
    db.commit()
    return {"ok": True, "deleted_id": plan_id}


@router.get("/membership/codes")
def admin_list_redemption_codes(
    status_filter: str = Query(default="all", alias="status"),
    q: str = Query(default=""),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=15, ge=1, le=100),
    _operator: User = Depends(require_permissions("users:manage")),
    db: Session = Depends(get_db),
):
    query = db.query(RedemptionCode)
    if status_filter and status_filter != "all":
        query = query.filter(RedemptionCode.status == status_filter)
    q_clean = q.strip()
    if q_clean:
        pat = f"%{q_clean}%"
        query = query.filter(
            or_(
                RedemptionCode.code.ilike(pat),
                RedemptionCode.batch_no.ilike(pat),
                RedemptionCode.note.ilike(pat),
                RedemptionCode.used_by_username.ilike(pat),
            )
        )
    ordered = query.order_by(RedemptionCode.created_at.desc(), RedemptionCode.id.desc())
    rows, total, safe_page, safe_size, total_pages = _paginate_query(
        ordered, page, page_size
    )
    return {
        "total": total,
        "page": safe_page,
        "page_size": safe_size,
        "total_pages": total_pages,
        "items": [RedemptionCodeOut(**serialize_redemption_code(r)) for r in rows],
    }


@router.post("/membership/codes/batch", status_code=status.HTTP_201_CREATED)
def admin_batch_create_codes(
    payload: RedemptionCodeBatchCreate,
    operator: User = Depends(require_permissions("users:manage")),
    db: Session = Depends(get_db),
):
    try:
        batch_no, rows = batch_create_redemption_codes(
            db,
            reward_type=payload.reward_type,
            credits_amount=payload.credits_amount,
            membership_tier=payload.membership_tier,
            membership_days=payload.membership_days,
            count=payload.count,
            prefix=payload.prefix,
            expires_in_days=payload.expires_in_days,
            note=payload.note,
            operator=operator.username,
        )
    except MembershipServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message)

    return {
        "batch_no": batch_no,
        "count": len(rows),
        "items": [RedemptionCodeOut(**serialize_redemption_code(r)) for r in rows],
    }


@router.patch("/membership/codes/{code_id}/disable", response_model=RedemptionCodeOut)
def admin_disable_redemption_code(
    code_id: int,
    _operator: User = Depends(require_permissions("users:manage")),
    db: Session = Depends(get_db),
):
    row = db.query(RedemptionCode).filter(RedemptionCode.id == code_id).first()
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="兑换码不存在")
    if row.status == "used":
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="已核销的兑换码无法作废")
    row.status = "disabled"
    db.commit()
    db.refresh(row)
    return RedemptionCodeOut(**serialize_redemption_code(row))


@router.get("/membership/orders")
def admin_list_membership_orders(
    status_filter: str = Query(default="all", alias="status"),
    source: str = Query(default="all"),
    q: str = Query(default=""),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=15, ge=1, le=100),
    _operator: User = Depends(require_permissions("users:manage")),
    db: Session = Depends(get_db),
):
    query = db.query(MembershipOrder, User.username).outerjoin(
        User, MembershipOrder.user_id == User.id
    )
    if status_filter and status_filter != "all":
        query = query.filter(MembershipOrder.status == status_filter)
    if source and source != "all":
        query = query.filter(MembershipOrder.source == source)
    q_clean = q.strip()
    if q_clean:
        pat = f"%{q_clean}%"
        query = query.filter(
            or_(
                MembershipOrder.order_no.ilike(pat),
                MembershipOrder.plan_name.ilike(pat),
                MembershipOrder.redemption_code.ilike(pat),
                User.username.ilike(pat),
            )
        )
    ordered = query.order_by(MembershipOrder.created_at.desc(), MembershipOrder.id.desc())
    rows, total, safe_page, safe_size, total_pages = _paginate_query(
        ordered, page, page_size
    )
    return {
        "total": total,
        "page": safe_page,
        "page_size": safe_size,
        "total_pages": total_pages,
        "items": [
            MembershipOrderOut(**serialize_order(order, username=uname))
            for order, uname in rows
        ],
    }


@router.post("/membership/orders/{order_no}/fulfill", response_model=MembershipOrderOut)
def admin_fulfill_membership_order(
    order_no: str,
    payload: AdminOrderFulfillRequest,
    operator: User = Depends(require_permissions("users:manage")),
    db: Session = Depends(get_db),
):
    order = (
        db.query(MembershipOrder)
        .filter(MembershipOrder.order_no == order_no)
        .first()
    )
    if not order:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="订单不存在")
    try:
        updated = fulfill_membership_order(
            db,
            order,
            operator=operator.username,
            external_trade_no=payload.external_trade_no,
            remark=payload.remark or f"管理员 {operator.username} 确认履约",
        )
    except MembershipServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message)

    user = db.query(User).filter(User.id == updated.user_id).first()
    return MembershipOrderOut(
        **serialize_order(updated, username=user.username if user else None)
    )


@router.post("/membership/orders/{order_no}/cancel", response_model=MembershipOrderOut)
def admin_cancel_membership_order(
    order_no: str,
    operator: User = Depends(require_permissions("users:manage")),
    db: Session = Depends(get_db),
):
    order = (
        db.query(MembershipOrder)
        .filter(MembershipOrder.order_no == order_no)
        .first()
    )
    if not order:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="订单不存在")
    try:
        updated = cancel_membership_order(
            db, order, remark=f"管理员 {operator.username} 取消订单"
        )
    except MembershipServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message)
    user = db.query(User).filter(User.id == updated.user_id).first()
    return MembershipOrderOut(
        **serialize_order(updated, username=user.username if user else None)
    )


@router.get("/credits/logs")
def admin_list_credit_logs(
    biz_type: str = Query(default="all"),
    direction: str = Query(default="all"),
    q: str = Query(default=""),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    _operator: User = Depends(require_permissions("users:manage")),
    db: Session = Depends(get_db),
):
    query = db.query(CreditLog, User.username).outerjoin(
        User, CreditLog.user_id == User.id
    )
    if biz_type and biz_type != "all":
        query = query.filter(CreditLog.biz_type == biz_type)
    if direction == "in":
        query = query.filter(CreditLog.delta > 0)
    elif direction == "out":
        query = query.filter(CreditLog.delta < 0)
    q_clean = q.strip()
    if q_clean:
        pat = f"%{q_clean}%"
        query = query.filter(
            or_(
                CreditLog.reason.ilike(pat),
                CreditLog.operator.ilike(pat),
                User.username.ilike(pat),
            )
        )
    ordered = query.order_by(CreditLog.created_at.desc(), CreditLog.id.desc())
    rows, total, safe_page, safe_size, total_pages = _paginate_query(
        ordered, page, page_size
    )
    return {
        "total": total,
        "page": safe_page,
        "page_size": safe_size,
        "total_pages": total_pages,
        "items": [
            {
                "id": lg.id,
                "user_id": lg.user_id,
                "username": uname or f"#{lg.user_id}",
                "delta": lg.delta,
                "balance_after": lg.balance_after,
                "biz_type": getattr(lg, "biz_type", "system") or "system",
                "reason": lg.reason,
                "job_id": lg.job_id,
                "operator": lg.operator,
                "created_at": lg.created_at,
            }
            for lg, uname in rows
        ],
    }
