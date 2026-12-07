from __future__ import annotations

import json
import secrets
import string
from datetime import timedelta
from typing import Any

from sqlalchemy.orm import Session

from ..models import MembershipOrder, MembershipPlan, RedemptionCode, User
from .credit_service import (
    TIER_RANK,
    change_user_credits,
    ensure_utc,
    get_points_rules,
    invalidate_user_entitlement,
    normalize_tier,
    resolve_effective_membership,
    tier_label,
    utcnow,
)
from .redis_client import redis_client

_CODE_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"


class MembershipServiceError(Exception):
    def __init__(self, message: str, status_code: int = 400, code: str = "MEMBERSHIP_ERROR") -> None:
        self.message = message
        self.status_code = status_code
        self.code = code
        super().__init__(message)


DEFAULT_PLANS: list[dict[str, Any]] = [
    {
        "code": "pro-monthly",
        "name": "Pro 专业版 · 月卡",
        "plan_type": "membership",
        "target_tier": "pro",
        "duration_days": 30,
        "bonus_credits": 180,
        "price_cents": 1990,
        "badge": "入门优选",
        "description": "解锁高优插队通道、Pro 阶梯 AI 模型、1.5x 签到倍率与每月 2 次免费补签。",
        "features": [
            "解锁高优插队通道（2 并发）",
            "每月赠送 180 创作积分",
            "每日签到 1.5x 积分加成",
            "每月 2 次免费补签机会",
            "解锁 Pro 级 AI 分镜模型",
        ],
        "sort_order": 10,
    },
    {
        "code": "pro-yearly",
        "name": "Pro 专业版 · 年卡",
        "plan_type": "membership",
        "target_tier": "pro",
        "duration_days": 365,
        "bonus_credits": 2400,
        "price_cents": 18800,
        "badge": "省 21%",
        "description": "面向稳定创作者的年度 Pro 会员，一次性到账 2400 积分。",
        "features": [
            "365 天 Pro 全部权益",
            "一次性到账 2400 创作积分",
            "每日签到 1.5x 积分加成",
            "每月 2 次免费补签机会",
        ],
        "sort_order": 20,
    },
    {
        "code": "svip-monthly",
        "name": "SVIP 旗舰版 · 月卡",
        "plan_type": "membership",
        "target_tier": "svip",
        "duration_days": 30,
        "bonus_credits": 500,
        "price_cents": 4990,
        "badge": "最受欢迎",
        "description": "全功能无限制：最高优极速快道（3 并发）、全模型库、2.0x 签到翻倍与 5 次免费补签。",
        "features": [
            "解锁极速独立快道（3 并发无水印）",
            "每月赠送 500 创作积分",
            "每日签到 2.0x 双倍积分",
            "每月 5 次免费补签机会",
            "解锁全部旗舰 AI 模型",
        ],
        "sort_order": 30,
    },
    {
        "code": "svip-yearly",
        "name": "SVIP 旗舰版 · 年卡",
        "plan_type": "membership",
        "target_tier": "svip",
        "duration_days": 365,
        "bonus_credits": 6600,
        "price_cents": 46800,
        "badge": "超值年享",
        "description": "工作室与高频创作者首选，全年极速通道 + 6600 创作积分。",
        "features": [
            "365 天 SVIP 全部旗舰权益",
            "一次性到账 6600 创作积分",
            "每日签到 2.0x 双倍积分",
            "每月 5 次免费补签机会",
        ],
        "sort_order": 40,
    },
    {
        "code": "pack-200",
        "name": "200 积分加油包",
        "plan_type": "credit_pack",
        "target_tier": "free",
        "duration_days": 0,
        "bonus_credits": 200,
        "price_cents": 990,
        "badge": "按需补充",
        "description": "永久有效积分包，随时补充创作额度，不限会员等级。",
        "features": ["200 永久有效积分", "支持全部工作台通道消耗"],
        "sort_order": 50,
    },
    {
        "code": "pack-1000",
        "name": "1000 积分创作包",
        "plan_type": "credit_pack",
        "target_tier": "free",
        "duration_days": 0,
        "bonus_credits": 1000,
        "price_cents": 3990,
        "badge": "加量划算",
        "description": "批量出片高性价比积分包，单分成本低至 4 分钱。",
        "features": ["1000 永久有效积分", "支持全部工作台通道消耗"],
        "sort_order": 60,
    },
]


def seed_default_membership_plans(db: Session) -> None:
    """首次启动时幂等初始化默认三档会员套餐与积分包。"""
    if db.query(MembershipPlan.id).first() is not None:
        return
    for item in DEFAULT_PLANS:
        db.add(
            MembershipPlan(
                code=item["code"],
                name=item["name"],
                plan_type=item["plan_type"],
                target_tier=item["target_tier"],
                duration_days=item["duration_days"],
                bonus_credits=item["bonus_credits"],
                price_cents=item["price_cents"],
                badge=item["badge"],
                description=item["description"],
                features_json=json.dumps(item["features"], ensure_ascii=False),
                is_enabled=True,
                sort_order=item["sort_order"],
            )
        )
    db.commit()


def serialize_plan(row: MembershipPlan) -> dict[str, Any]:
    try:
        features = json.loads(row.features_json or "[]")
        if not isinstance(features, list):
            features = []
    except Exception:
        features = []
    return {
        "id": row.id,
        "code": row.code,
        "name": row.name,
        "plan_type": row.plan_type,
        "target_tier": normalize_tier(row.target_tier),
        "duration_days": int(row.duration_days),
        "bonus_credits": int(row.bonus_credits),
        "price_cents": int(row.price_cents),
        "badge": row.badge,
        "description": row.description,
        "features": [str(f) for f in features],
        "is_enabled": bool(row.is_enabled),
        "sort_order": int(row.sort_order),
        "created_at": row.created_at,
        "updated_at": row.updated_at,
    }


def serialize_redemption_code(row: RedemptionCode) -> dict[str, Any]:
    return {
        "id": row.id,
        "code": row.code,
        "batch_no": row.batch_no,
        "reward_type": row.reward_type,
        "credits_amount": int(row.credits_amount),
        "membership_tier": row.membership_tier,
        "membership_days": int(row.membership_days),
        "max_uses": int(row.max_uses),
        "used_count": int(row.used_count),
        "status": row.status,
        "expires_at": row.expires_at,
        "created_by": row.created_by,
        "used_by_user_id": row.used_by_user_id,
        "used_by_username": row.used_by_username,
        "used_at": row.used_at,
        "note": row.note,
        "created_at": row.created_at,
    }


def serialize_order(row: MembershipOrder, username: str | None = None) -> dict[str, Any]:
    return {
        "id": row.id,
        "order_no": row.order_no,
        "user_id": row.user_id,
        "username": username,
        "plan_id": row.plan_id,
        "plan_name": row.plan_name,
        "source": row.source,
        "payment_provider": row.payment_provider,
        "external_trade_no": row.external_trade_no,
        "status": row.status,
        "target_tier": row.target_tier,
        "duration_days": int(row.duration_days),
        "credits_delta": int(row.credits_delta),
        "amount_cents": int(row.amount_cents),
        "expires_after": row.expires_after,
        "redemption_code": row.redemption_code,
        "remark": row.remark,
        "paid_at": row.paid_at,
        "completed_at": row.completed_at,
        "created_at": row.created_at,
        "updated_at": row.updated_at,
    }


def get_tier_benefits_matrix(db: Session) -> list[dict[str, Any]]:
    rules = get_points_rules(db)
    base = int(rules["daily_checkin_base_credits"])
    pro_mult = float(rules["pro_checkin_multiplier"])
    svip_mult = float(rules["svip_checkin_multiplier"])
    return [
        {
            "tier": "free",
            "label": "Free 免费版",
            "concurrency": 1,
            "channels": ["快速通道 (5分)"],
            "models": "基础免费模型",
            "checkinMultiplier": 1.0,
            "dailyCheckinCredits": base,
            "monthlyFreeMakeup": int(rules["free_monthly_makeup_quota"]),
        },
        {
            "tier": "pro",
            "label": "Pro 专业版",
            "concurrency": 2,
            "channels": ["快速通道 (5分)", "高优会员通道 (10分)"],
            "models": "基础 + Pro 进阶模型",
            "checkinMultiplier": pro_mult,
            "dailyCheckinCredits": int(-(-base * pro_mult // 1)),
            "monthlyFreeMakeup": int(rules["pro_monthly_makeup_quota"]),
        },
        {
            "tier": "svip",
            "label": "SVIP 旗舰版",
            "concurrency": 3,
            "channels": ["快速通道 (5分)", "高优会员通道 (10分)", "极速独立快道 (20分)"],
            "models": "全模型库（含旗舰推理模型）",
            "checkinMultiplier": svip_mult,
            "dailyCheckinCredits": int(-(-base * svip_mult // 1)),
            "monthlyFreeMakeup": int(rules["svip_monthly_makeup_quota"]),
        },
    ]


def grant_membership_to_user(
    db: Session,
    user: User,
    *,
    target_tier: str,
    duration_days: int,
) -> tuple[str, Any]:
    """为用户开通或续期会员（支持永久 0 天、同级顺延、低升高等级覆盖）。"""
    now = utcnow()
    current_tier, current_exp = resolve_effective_membership(db, user, auto_persist=False)
    target = normalize_tier(target_tier)

    if target == "free":
        user.membership_tier = "free"
        user.membership_expires_at = None
        invalidate_user_entitlement(user.id)
        return "free", None

    # 永久会员（duration_days == 0）
    if duration_days == 0:
        if TIER_RANK[target] >= TIER_RANK[current_tier]:
            user.membership_tier = target
        user.membership_expires_at = None
        invalidate_user_entitlement(user.id)
        return user.membership_tier, None

    # 已有永久更高级会员，不降级覆盖
    if current_tier != "free" and current_exp is None and TIER_RANK[current_tier] >= TIER_RANK[target]:
        invalidate_user_entitlement(user.id)
        return current_tier, None

    # 若用户已是更高等级且未过期，顺延现有更高等级时长（避免买 Pro 卡把 SVIP 降级）
    if TIER_RANK[current_tier] > TIER_RANK[target] and current_exp is not None and current_exp > now:
        new_exp = current_exp + timedelta(days=duration_days)
        user.membership_expires_at = new_exp
        invalidate_user_entitlement(user.id)
        return current_tier, new_exp

    if current_tier == target and current_exp is not None and current_exp > now:
        base_time = current_exp
    else:
        base_time = now

    new_exp = base_time + timedelta(days=duration_days)
    user.membership_tier = target
    user.membership_expires_at = new_exp
    invalidate_user_entitlement(user.id)
    return target, new_exp


def _generate_order_no(prefix: str = "MCO") -> str:
    ts = utcnow().strftime("%Y%m%d%H%M%S")
    rand = "".join(secrets.choice(string.digits + "ABCDEFGHJKLMNPQRSTUVWXYZ") for _ in range(6))
    return f"{prefix}{ts}{rand}"


def _generate_single_code(prefix: str) -> str:
    clean_prefix = "".join(ch for ch in prefix.upper() if ch.isalnum())[:8] or "MC"
    segs = ["".join(secrets.choice(_CODE_ALPHABET) for _ in range(4)) for _ in range(3)]
    return f"{clean_prefix}-{'-'.join(segs)}"


def batch_create_redemption_codes(
    db: Session,
    *,
    reward_type: str,
    credits_amount: int,
    membership_tier: str | None,
    membership_days: int,
    count: int,
    prefix: str,
    expires_in_days: int | None,
    note: str | None,
    operator: str,
) -> tuple[str, list[RedemptionCode]]:
    if reward_type == "credits" and credits_amount <= 0:
        raise MembershipServiceError("积分卡的积分数量必须大于 0")
    if reward_type == "membership" and (not membership_tier or membership_days < 0):
        raise MembershipServiceError("会员卡必须指定目标等级（Pro 或 SVIP）")
    if reward_type == "bundle" and credits_amount <= 0 and not membership_tier:
        raise MembershipServiceError("组合卡至少需包含积分或会员权益之一")

    batch_no = f"B{utcnow().strftime('%Y%m%d%H%M%S')}{secrets.token_hex(2).upper()}"
    expires_at = (
        utcnow() + timedelta(days=expires_in_days) if expires_in_days is not None else None
    )
    created: list[RedemptionCode] = []
    seen: set[str] = set()
    for _ in range(count):
        code_str = _generate_single_code(prefix)
        while code_str in seen or (
            db.query(RedemptionCode.id).filter(RedemptionCode.code == code_str).first() is not None
        ):
            code_str = _generate_single_code(prefix)
        seen.add(code_str)
        row = RedemptionCode(
            code=code_str,
            batch_no=batch_no,
            reward_type=reward_type,
            credits_amount=int(credits_amount if reward_type in ("credits", "bundle") else 0),
            membership_tier=membership_tier if reward_type in ("membership", "bundle") else None,
            membership_days=int(membership_days if reward_type in ("membership", "bundle") else 0),
            max_uses=1,
            used_count=0,
            status="active",
            expires_at=expires_at,
            created_by=operator,
            note=note.strip() if note else None,
        )
        db.add(row)
        created.append(row)
    db.commit()
    for row in created:
        db.refresh(row)
    return batch_no, created


def redeem_code_for_user(
    db: Session,
    user: User,
    raw_code: str,
) -> dict[str, Any]:
    """用户核销兑换码：限流防爆破 + Redis 分布式锁防并发双花 + 原子入账并生成订单留痕。"""
    norm_code = raw_code.strip().upper()
    if not norm_code:
        raise MembershipServiceError("请输入有效的兑换码")

    # 1. 每用户每分钟最多尝试 12 次，防暴力猜测卡密
    rate_key = f"rate:redeem:{user.id}"
    attempts = redis_client.incr_with_ttl(rate_key, 60)
    if attempts > 12:
        raise MembershipServiceError(
            "尝试过于频繁，请 1 分钟后再试", status_code=429, code="RATE_LIMITED"
        )

    # 2. Redis 分布式锁防并发核销同一张卡密
    lock_key = f"lock:redeem:{norm_code}"
    lock_token = redis_client.acquire_lock(lock_key, ttl_ms=5000)
    if lock_token is None:
        raise MembershipServiceError("该兑换码正在处理中，请稍后重试", status_code=409)

    try:
        code_row = (
            db.query(RedemptionCode).filter(RedemptionCode.code == norm_code).first()
        )
        if not code_row:
            raise MembershipServiceError("兑换码不存在，请核对后重试", status_code=404)
        if code_row.status == "disabled":
            raise MembershipServiceError("该兑换码已被管理员作废", status_code=400)
        if code_row.status == "used" or code_row.used_count >= code_row.max_uses:
            raise MembershipServiceError("该兑换码已被使用", status_code=409)
        exp = ensure_utc(code_row.expires_at)
        if exp is not None and exp <= utcnow():
            raise MembershipServiceError("该兑换码已过期", status_code=400)

        # 原子更新卡密使用次数，SQLite / PostgreSQL 并发下双重兜底
        updated = (
            db.query(RedemptionCode)
            .filter(
                RedemptionCode.id == code_row.id,
                RedemptionCode.status == "active",
                RedemptionCode.used_count < RedemptionCode.max_uses,
            )
            .update(
                {
                    RedemptionCode.used_count: RedemptionCode.used_count + 1,
                    RedemptionCode.status: "used",
                    RedemptionCode.used_by_user_id: user.id,
                    RedemptionCode.used_by_username: user.username,
                    RedemptionCode.used_at: utcnow(),
                },
                synchronize_session=False,
            )
        )
        if updated != 1:
            db.rollback()
            raise MembershipServiceError("该兑换码已被抢先核销", status_code=409)

        granted_tier: str | None = None
        expires_after = ensure_utc(user.membership_expires_at)
        if code_row.membership_tier:
            granted_tier, expires_after = grant_membership_to_user(
                db,
                user,
                target_tier=code_row.membership_tier,
                duration_days=int(code_row.membership_days),
            )

        credits_added = int(code_row.credits_amount or 0)
        if credits_added > 0:
            change_user_credits(
                db,
                user,
                delta=credits_added,
                biz_type="redeem_code",
                reason=f"卡密兑换获得 {credits_added} 积分（{norm_code}）",
                operator=user.username,
                idempotency_key=f"redeem:{code_row.id}:{user.id}",
                meta={"code": norm_code, "batch_no": code_row.batch_no},
            )

        parts: list[str] = []
        if granted_tier:
            dur_text = f"{code_row.membership_days} 天" if code_row.membership_days > 0 else "永久"
            parts.append(f"{tier_label(granted_tier)} {dur_text}")
        if credits_added > 0:
            parts.append(f"+{credits_added} 积分")
        plan_name = "卡密兑换 · " + (" + ".join(parts) if parts else norm_code)

        now = utcnow()
        order = MembershipOrder(
            order_no=_generate_order_no("MCR"),
            user_id=user.id,
            plan_id=None,
            plan_name=plan_name,
            source="redeem_code",
            payment_provider="manual",
            status="completed",
            target_tier=granted_tier,
            duration_days=int(code_row.membership_days or 0),
            credits_delta=credits_added,
            amount_cents=0,
            expires_after=expires_after,
            redemption_code=norm_code,
            remark=code_row.note or "前台卡密自助核销",
            paid_at=now,
            completed_at=now,
        )
        db.add(order)
        db.commit()
        db.refresh(user)
        db.refresh(order)

        return {
            "ok": True,
            "code": norm_code,
            "reward_type": code_row.reward_type,
            "credits_added": credits_added,
            "membership_tier": user.membership_tier,
            "membership_expires_at": user.membership_expires_at,
            "credits_balance": int(user.credits or 0),
            "summary": " + ".join(parts),
            "order": serialize_order(order, username=user.username),
        }
    except MembershipServiceError:
        db.rollback()
        raise
    except Exception:
        db.rollback()
        raise
    finally:
        redis_client.release_lock(lock_key, lock_token)


def create_membership_order(
    db: Session,
    user: User,
    *,
    plan_id: int,
    payment_provider: str = "reserved",
    remark: str | None = None,
) -> MembershipOrder:
    """创建待支付订单（预留第三方支付网关对接入口，状态机 pending -> paid/completed/cancelled）。"""
    plan = (
        db.query(MembershipPlan)
        .filter(MembershipPlan.id == plan_id, MembershipPlan.is_enabled == True)  # noqa: E712
        .first()
    )
    if not plan:
        raise MembershipServiceError("所选套餐不存在或已下架", status_code=404)

    order = MembershipOrder(
        order_no=_generate_order_no("MCO"),
        user_id=user.id,
        plan_id=plan.id,
        plan_name=plan.name,
        source="payment",
        payment_provider=payment_provider,
        status="pending",
        target_tier=plan.target_tier if plan.plan_type == "membership" else None,
        duration_days=int(plan.duration_days if plan.plan_type == "membership" else 0),
        credits_delta=int(plan.bonus_credits or 0),
        amount_cents=int(plan.price_cents or 0),
        remark=remark.strip() if remark else "待支付（支付网关预留状态，可联系管理员确认或使用卡密开通）",
    )
    db.add(order)
    db.commit()
    db.refresh(order)
    return order


def fulfill_membership_order(
    db: Session,
    order: MembershipOrder,
    *,
    operator: str,
    external_trade_no: str | None = None,
    remark: str | None = None,
) -> MembershipOrder:
    """订单履约：将 pending/paid 订单原子置为 completed，并下发会员时长与赠送积分（严格幂等）。"""
    if order.status == "completed":
        return order
    if order.status not in ("pending", "paid"):
        raise MembershipServiceError(f"当前订单状态（{order.status}）不可执行履约", status_code=409)

    user = db.query(User).filter(User.id == order.user_id).first()
    if not user:
        raise MembershipServiceError("订单对应用户不存在", status_code=404)

    now = utcnow()
    expires_after = ensure_utc(user.membership_expires_at)
    if order.target_tier and normalize_tier(order.target_tier) != "free":
        _, expires_after = grant_membership_to_user(
            db,
            user,
            target_tier=order.target_tier,
            duration_days=int(order.duration_days or 0),
        )

    if int(order.credits_delta or 0) > 0:
        change_user_credits(
            db,
            user,
            delta=int(order.credits_delta),
            biz_type="plan_purchase",
            reason=f"套餐订单到账「{order.plan_name}」（{order.order_no}）",
            operator=operator,
            idempotency_key=f"order:fulfill:{order.order_no}",
            meta={"order_no": order.order_no, "plan_id": order.plan_id},
        )

    order.status = "completed"
    order.expires_after = expires_after
    if external_trade_no:
        order.external_trade_no = external_trade_no.strip()
    if remark:
        order.remark = remark.strip()
    order.paid_at = order.paid_at or now
    order.completed_at = now
    db.commit()
    db.refresh(order)
    return order


def cancel_membership_order(db: Session, order: MembershipOrder, *, remark: str | None = None) -> MembershipOrder:
    if order.status != "pending":
        raise MembershipServiceError("仅待支付订单可以取消", status_code=409)
    order.status = "cancelled"
    if remark:
        order.remark = remark.strip()
    db.commit()
    db.refresh(order)
    return order
