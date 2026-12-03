from __future__ import annotations

import asyncio
import json
import math
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from fastapi.responses import StreamingResponse
from sqlalchemy import or_
from sqlalchemy.orm import Session

from ..auth import require_permissions, serialize_user
from ..database import SessionLocal, get_db
from ..models import (
    CrawlJob,
    CrawlJobItem,
    CrawlJobLog,
    CrawlerRule,
    CrawlerSchedule,
    Template,
    User,
    WorkbenchJob,
)
from ..schemas import (
    AdminCreditAdjustRequest,
    AdminTemplateUpdate,
    AdminUserUpdate,
    AdminWorkRefundRequest,
    AdminWorkUpdate,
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
    UserPublic,
)
from ..services.serializer import serialize_template
from ..services.task_manager import TERMINAL_STATUSES, task_manager
from ..services.workbench_engine import adjust_user_credits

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

    counts = {
        "all": db.query(Template).count(),
        "pending": db.query(Template).filter(Template.review_status == "pending").count(),
        "published": db.query(Template).filter(Template.review_status == "published").count(),
        "rejected": db.query(Template).filter(Template.review_status == "rejected").count(),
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
    if payload.membership_tier is not None:
        target.membership_tier = payload.membership_tier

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
    """SSE 实时推送任务状态、进度、过程日志与结果明细，到达终态或客户端断开时自动结束流"""

    async def event_generator():
        last_signature = ""
        try:
            for _ in range(600):  # 最长 10 分钟保护
                if await request.is_disconnected():
                    return
                db = SessionLocal()
                try:
                    job = db.query(CrawlJob).filter(CrawlJob.id == job_id).first()
                    if not job:
                        yield f"event: error\ndata: {json.dumps({'detail': '任务不存在'}, ensure_ascii=False)}\n\n"
                        return
                    detail = _serialize_job_detail(db, job)
                    payload = detail.model_dump(mode="json")
                    sig = f"{detail.status}:{detail.processed_count}:{detail.progress_percent}:{len(detail.logs)}:{len(detail.items)}:{detail.current_target}"
                    if sig != last_signature:
                        last_signature = sig
                        yield f"event: progress\ndata: {json.dumps(payload, ensure_ascii=False)}\n\n"
                    if detail.status in TERMINAL_STATUSES:
                        yield f"event: done\ndata: {json.dumps(payload, ensure_ascii=False)}\n\n"
                        return
                finally:
                    db.close()
                await asyncio.sleep(1.0)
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


def _serialize_admin_work(job: WorkbenchJob, author: User | None) -> dict:
    spec = None
    if job.scene_spec_json:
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
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=10, ge=1, le=100),
    _operator: User = Depends(require_permissions("works:manage")),
    db: Session = Depends(get_db),
):
    query = db.query(WorkbenchJob, User).outerjoin(User, WorkbenchJob.user_id == User.id)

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

    counts = {
        "all": db.query(WorkbenchJob).count(),
        "completed": db.query(WorkbenchJob)
        .filter(WorkbenchJob.status == "completed")
        .count(),
        "working": db.query(WorkbenchJob)
        .filter(WorkbenchJob.status.in_(["queued", "processing"]))
        .count(),
        "failed": db.query(WorkbenchJob)
        .filter(WorkbenchJob.status == "failed")
        .count(),
        "featured": db.query(WorkbenchJob)
        .filter(WorkbenchJob.moderation_status == "featured")
        .count(),
        "hidden": db.query(WorkbenchJob)
        .filter(WorkbenchJob.moderation_status == "hidden")
        .count(),
    }

    return {
        "counts": counts,
        "total": total,
        "page": safe_page,
        "page_size": safe_size,
        "total_pages": total_pages,
        "items": [_serialize_admin_work(job, author) for job, author in rows],
    }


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
