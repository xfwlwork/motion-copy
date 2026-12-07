from __future__ import annotations

import math
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func
from sqlalchemy.orm import Session

from ..auth import get_current_user
from ..database import get_db
from ..models import CreditLog, MembershipOrder, MembershipPlan, User
from ..schemas import (
    CheckinActionOut,
    CheckinCalendarOut,
    CheckinMakeupRequest,
    CreditLogOut,
    MembershipOrderCreate,
    MembershipOrderOut,
    MembershipPlanOut,
    RedeemCodeRequest,
)
from ..services.checkin_service import (
    CheckinError,
    get_checkin_calendar,
    local_today,
    perform_daily_checkin,
    perform_makeup_checkin,
)
from ..services.credit_service import (
    InsufficientCreditsError,
    get_points_rules,
    resolve_effective_membership,
)
from ..services.membership_service import (
    MembershipServiceError,
    cancel_membership_order,
    create_membership_order,
    get_tier_benefits_matrix,
    redeem_code_for_user,
    serialize_order,
    serialize_plan,
)
from ..services.redis_client import redis_client

router = APIRouter(tags=["membership"])


# ============== 1. Redis Bitmap 签到接口 ============== #


@router.get("/checkin/calendar", response_model=CheckinCalendarOut)
def api_get_checkin_calendar(
    month: str | None = Query(default=None, description="月份，格式 YYYY-MM，默认当月"),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    try:
        data = get_checkin_calendar(db, user, month_param=month)
        return CheckinCalendarOut(**data)
    except CheckinError as exc:
        raise HTTPException(
            status_code=exc.status_code,
            detail={"code": exc.code, "message": exc.message},
        )


@router.post("/checkin", response_model=CheckinActionOut)
def api_perform_checkin(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    try:
        res = perform_daily_checkin(db, user)
        return CheckinActionOut(**res)
    except CheckinError as exc:
        raise HTTPException(
            status_code=exc.status_code,
            detail={"code": exc.code, "message": exc.message},
        )


@router.post("/checkin/makeup", response_model=CheckinActionOut)
def api_perform_makeup_checkin(
    payload: CheckinMakeupRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    try:
        res = perform_makeup_checkin(db, user, payload.date)
        return CheckinActionOut(**res)
    except CheckinError as exc:
        raise HTTPException(
            status_code=exc.status_code,
            detail={"code": exc.code, "message": exc.message},
        )
    except InsufficientCreditsError as exc:
        raise HTTPException(
            status_code=status.HTTP_402_PAYMENT_REQUIRED,
            detail={
                "code": "INSUFFICIENT_CREDITS",
                "message": str(exc),
                "required": exc.required,
                "current": exc.current,
            },
        )


# ============== 2. 会员中心、套餐、卡密核销与预留订单 ============== #


@router.get("/membership/overview")
def api_membership_overview(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    tier, expires_at = resolve_effective_membership(db, user, auto_persist=True)
    rules = get_points_rules(db)
    plans = (
        db.query(MembershipPlan)
        .filter(MembershipPlan.is_enabled == True)  # noqa: E712
        .order_by(MembershipPlan.sort_order.asc(), MembershipPlan.id.asc())
        .all()
    )
    calendar_summary = get_checkin_calendar(db, user)
    return {
        "membership_tier": tier,
        "membership_expires_at": expires_at,
        "credits": int(user.credits or 0),
        "benefits": get_tier_benefits_matrix(db),
        "plans": [MembershipPlanOut(**serialize_plan(p)) for p in plans],
        "rules": rules,
        "checkin": calendar_summary,
        "redis": redis_client.health_info(),
    }


@router.post("/membership/redeem")
def api_redeem_code(
    payload: RedeemCodeRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    try:
        return redeem_code_for_user(db, user, payload.code)
    except MembershipServiceError as exc:
        raise HTTPException(
            status_code=exc.status_code,
            detail={"code": exc.code, "message": exc.message},
        )


@router.get("/membership/orders")
def api_list_my_orders(
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=10, ge=1, le=50),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    query = db.query(MembershipOrder).filter(MembershipOrder.user_id == user.id)
    total = query.count()
    total_pages = max(1, math.ceil(total / page_size)) if total > 0 else 1
    safe_page = min(page, total_pages)
    rows = (
        query.order_by(MembershipOrder.created_at.desc(), MembershipOrder.id.desc())
        .offset((safe_page - 1) * page_size)
        .limit(page_size)
        .all()
    )
    return {
        "total": total,
        "page": safe_page,
        "page_size": page_size,
        "total_pages": total_pages,
        "items": [
            MembershipOrderOut(**serialize_order(r, username=user.username))
            for r in rows
        ],
    }


@router.post("/membership/orders", response_model=MembershipOrderOut, status_code=status.HTTP_201_CREATED)
def api_create_order(
    payload: MembershipOrderCreate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    try:
        order = create_membership_order(
            db,
            user,
            plan_id=payload.plan_id,
            payment_provider=payload.payment_provider,
            remark=payload.remark,
        )
        return MembershipOrderOut(**serialize_order(order, username=user.username))
    except MembershipServiceError as exc:
        raise HTTPException(
            status_code=exc.status_code,
            detail={"code": exc.code, "message": exc.message},
        )


@router.post("/membership/orders/{order_no}/cancel", response_model=MembershipOrderOut)
def api_cancel_my_order(
    order_no: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    order = (
        db.query(MembershipOrder)
        .filter(MembershipOrder.order_no == order_no, MembershipOrder.user_id == user.id)
        .first()
    )
    if not order:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="订单不存在")
    try:
        updated = cancel_membership_order(db, order, remark="用户主动取消待支付订单")
        return MembershipOrderOut(**serialize_order(updated, username=user.username))
    except MembershipServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message)


# ============== 3. 个人积分账本（分页 + 分类筛选 + 收支汇总） ============== #


@router.get("/credits/logs")
def api_list_my_credit_logs(
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=15, ge=1, le=100),
    biz_type: str = Query(default="all"),
    direction: Literal["all", "in", "out"] = Query(default="all"),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    base = db.query(CreditLog).filter(CreditLog.user_id == user.id)
    if biz_type and biz_type != "all":
        base = base.filter(CreditLog.biz_type == biz_type)
    if direction == "in":
        base = base.filter(CreditLog.delta > 0)
    elif direction == "out":
        base = base.filter(CreditLog.delta < 0)

    total = base.count()
    total_pages = max(1, math.ceil(total / page_size)) if total > 0 else 1
    safe_page = min(page, total_pages)
    rows = (
        base.order_by(CreditLog.created_at.desc(), CreditLog.id.desc())
        .offset((safe_page - 1) * page_size)
        .limit(page_size)
        .all()
    )

    total_earned = int(
        db.query(func.coalesce(func.sum(CreditLog.delta), 0))
        .filter(CreditLog.user_id == user.id, CreditLog.delta > 0)
        .scalar()
        or 0
    )
    total_spent = abs(
        int(
            db.query(func.coalesce(func.sum(CreditLog.delta), 0))
            .filter(CreditLog.user_id == user.id, CreditLog.delta < 0)
            .scalar()
            or 0
        )
    )
    today = local_today()
    month_start_prefix = today.strftime("%Y-%m-01")
    month_earned = int(
        db.query(func.coalesce(func.sum(CreditLog.delta), 0))
        .filter(
            CreditLog.user_id == user.id,
            CreditLog.delta > 0,
            CreditLog.created_at >= month_start_prefix,
        )
        .scalar()
        or 0
    )
    month_spent = abs(
        int(
            db.query(func.coalesce(func.sum(CreditLog.delta), 0))
            .filter(
                CreditLog.user_id == user.id,
                CreditLog.delta < 0,
                CreditLog.created_at >= month_start_prefix,
            )
            .scalar()
            or 0
        )
    )

    return {
        "credits": int(user.credits or 0),
        "membership_tier": user.membership_tier,
        "membership_expires_at": user.membership_expires_at,
        "summary": {
            "total_earned": total_earned,
            "total_spent": total_spent,
            "month_earned": month_earned,
            "month_spent": month_spent,
        },
        "total": total,
        "page": safe_page,
        "page_size": page_size,
        "total_pages": total_pages,
        "items": [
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
            for lg in rows
        ],
    }
