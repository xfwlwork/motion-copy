from __future__ import annotations

import json
import math
from datetime import datetime, timezone
from typing import Any

from sqlalchemy.orm import Session

from ..models import CreditLog, PointsRuleConfig, User
from .redis_client import redis_client

TIER_RANK: dict[str, int] = {
    "free": 0,
    "pro": 1,
    "svip": 2,
}

TIER_LABELS: dict[str, str] = {
    "free": "Free",
    "pro": "Pro",
    "svip": "SVIP",
}

DEFAULT_MILESTONES: list[dict[str, int]] = [
    {"days": 3, "bonus": 10},
    {"days": 7, "bonus": 30},
    {"days": 15, "bonus": 60},
    {"days": 30, "bonus": 150},
]

POINTS_RULES_CACHE_KEY = "config:points_rules"
POINTS_RULES_CACHE_TTL = 300
USER_ENTITLEMENT_TTL = 60


class InsufficientCreditsError(Exception):
    def __init__(self, required: int, current: int) -> None:
        self.required = required
        self.current = current
        super().__init__(f"积分不足：需要 {required} 积分，当前剩余 {current} 积分")


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def ensure_utc(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def normalize_tier(tier: str | None) -> str:
    raw = (tier or "free").strip().lower()
    return raw if raw in TIER_RANK else "free"


def tier_satisfies(user_tier: str | None, required_tier: str | None) -> bool:
    return TIER_RANK[normalize_tier(user_tier)] >= TIER_RANK[normalize_tier(required_tier)]


def tier_label(tier: str | None) -> str:
    return TIER_LABELS[normalize_tier(tier)]


def entitlement_cache_key(user_id: int) -> str:
    return f"user:entitlement:{user_id}"


def invalidate_user_entitlement(user_id: int) -> None:
    redis_client.delete(entitlement_cache_key(user_id))


def invalidate_points_rules_cache() -> None:
    redis_client.delete(POINTS_RULES_CACHE_KEY)


def resolve_effective_membership(
    db: Session,
    user: User,
    *,
    auto_persist: bool = True,
) -> tuple[str, datetime | None]:
    """惰性检查用户会员有效期；若已过期则自动平滑降级为 free。"""
    tier = normalize_tier(getattr(user, "membership_tier", "free"))
    expires_at = ensure_utc(getattr(user, "membership_expires_at", None))
    if tier != "free" and expires_at is not None and expires_at <= utcnow():
        user.membership_tier = "free"
        user.membership_expires_at = None
        if auto_persist:
            try:
                db.commit()
                db.refresh(user)
            except Exception:
                db.rollback()
        invalidate_user_entitlement(user.id)
        return "free", None
    return tier, expires_at


def _parse_milestones(raw: str | None) -> list[dict[str, int]]:
    if not raw:
        return list(DEFAULT_MILESTONES)
    try:
        parsed = json.loads(raw)
        if not isinstance(parsed, list):
            return list(DEFAULT_MILESTONES)
        cleaned: list[dict[str, int]] = []
        seen: set[int] = set()
        for item in parsed:
            if not isinstance(item, dict):
                continue
            d = int(item.get("days", 0))
            b = int(item.get("bonus", 0))
            if 2 <= d <= 31 and b > 0 and d not in seen:
                seen.add(d)
                cleaned.append({"days": d, "bonus": b})
        cleaned.sort(key=lambda x: x["days"])
        return cleaned or list(DEFAULT_MILESTONES)
    except Exception:
        return list(DEFAULT_MILESTONES)


def _serialize_rules_row(row: PointsRuleConfig) -> dict[str, Any]:
    return {
        "register_bonus_credits": int(row.register_bonus_credits),
        "daily_checkin_base_credits": int(row.daily_checkin_base_credits),
        "pro_checkin_multiplier": float(row.pro_checkin_multiplier),
        "svip_checkin_multiplier": float(row.svip_checkin_multiplier),
        "streak_milestones": _parse_milestones(row.streak_milestones_json),
        "makeup_cost_credits": int(row.makeup_cost_credits),
        "free_monthly_makeup_quota": int(row.free_monthly_makeup_quota),
        "pro_monthly_makeup_quota": int(row.pro_monthly_makeup_quota),
        "svip_monthly_makeup_quota": int(row.svip_monthly_makeup_quota),
        "updated_by": row.updated_by,
        "updated_at": row.updated_at.isoformat() if row.updated_at else None,
    }


def get_points_rules(db: Session) -> dict[str, Any]:
    """读取积分与签到规则配置（优先命中 Redis 缓存）。"""
    cached = redis_client.get_json(POINTS_RULES_CACHE_KEY)
    if isinstance(cached, dict) and "daily_checkin_base_credits" in cached:
        return cached

    row = db.query(PointsRuleConfig).filter(PointsRuleConfig.key == "default").first()
    if row is None:
        row = PointsRuleConfig(key="default")
        db.add(row)
        db.commit()
        db.refresh(row)

    data = _serialize_rules_row(row)
    redis_client.set_json(POINTS_RULES_CACHE_KEY, data, POINTS_RULES_CACHE_TTL)
    return data


def update_points_rules(
    db: Session,
    patch: dict[str, Any],
    *,
    operator: str,
) -> dict[str, Any]:
    row = db.query(PointsRuleConfig).filter(PointsRuleConfig.key == "default").first()
    if row is None:
        row = PointsRuleConfig(key="default")
        db.add(row)

    scalar_fields = (
        "register_bonus_credits",
        "daily_checkin_base_credits",
        "pro_checkin_multiplier",
        "svip_checkin_multiplier",
        "makeup_cost_credits",
        "free_monthly_makeup_quota",
        "pro_monthly_makeup_quota",
        "svip_monthly_makeup_quota",
    )
    for field in scalar_fields:
        if field in patch and patch[field] is not None:
            setattr(row, field, patch[field])

    if "streak_milestones" in patch and patch["streak_milestones"] is not None:
        cleaned = sorted(
            [
                {"days": int(item["days"]), "bonus": int(item["bonus"])}
                for item in patch["streak_milestones"]
            ],
            key=lambda x: x["days"],
        )
        row.streak_milestones_json = json.dumps(cleaned, ensure_ascii=False)

    row.updated_by = operator
    row.updated_at = utcnow()
    db.commit()
    db.refresh(row)
    invalidate_points_rules_cache()
    data = _serialize_rules_row(row)
    redis_client.set_json(POINTS_RULES_CACHE_KEY, data, POINTS_RULES_CACHE_TTL)
    return data


def checkin_multiplier_for_tier(tier: str, rules: dict[str, Any]) -> float:
    norm = normalize_tier(tier)
    if norm == "svip":
        return float(rules.get("svip_checkin_multiplier", 2.0))
    if norm == "pro":
        return float(rules.get("pro_checkin_multiplier", 1.5))
    return 1.0


def monthly_makeup_quota_for_tier(tier: str, rules: dict[str, Any]) -> int:
    norm = normalize_tier(tier)
    if norm == "svip":
        return int(rules.get("svip_monthly_makeup_quota", 5))
    if norm == "pro":
        return int(rules.get("pro_monthly_makeup_quota", 2))
    return int(rules.get("free_monthly_makeup_quota", 0))


def calc_checkin_base_credits(tier: str, rules: dict[str, Any]) -> tuple[int, float]:
    base = int(rules.get("daily_checkin_base_credits", 10))
    mult = checkin_multiplier_for_tier(tier, rules)
    return max(1, int(math.ceil(base * mult))), mult


def change_user_credits(
    db: Session,
    user: User,
    *,
    delta: int,
    biz_type: str,
    reason: str,
    job_id: int | None = None,
    operator: str = "system",
    idempotency_key: str | None = None,
    meta: dict[str, Any] | None = None,
    strict_balance: bool = False,
) -> CreditLog:
    """统一积分记账入口：幂等校验 + 原子扣减/加分 + 流水入库 + 缓存失效。"""
    if idempotency_key:
        existing = (
            db.query(CreditLog)
            .filter(CreditLog.idempotency_key == idempotency_key)
            .first()
        )
        if existing is not None:
            return existing

    amount = int(delta)
    if amount < 0 and strict_balance:
        cost = abs(amount)
        updated = (
            db.query(User)
            .filter(User.id == user.id, User.credits >= cost)
            .update({User.credits: User.credits - cost}, synchronize_session=False)
        )
        if updated != 1:
            cur_row = db.query(User.credits).filter(User.id == user.id).first()
            current_credits = int(cur_row[0] or 0) if cur_row else 0
            raise InsufficientCreditsError(required=cost, current=current_credits)
        bal_row = db.query(User.credits).filter(User.id == user.id).first()
        new_balance = int(bal_row[0] or 0) if bal_row else 0
        user.credits = new_balance
    elif amount > 0:
        db.query(User).filter(User.id == user.id).update(
            {User.credits: User.credits + amount}, synchronize_session=False
        )
        bal_row = db.query(User.credits).filter(User.id == user.id).first()
        new_balance = int(bal_row[0] or 0) if bal_row else int(user.credits or 0) + amount
        user.credits = new_balance
    else:
        # 管理员手动扣分允许钳位至 0
        cur_row = db.query(User.credits).filter(User.id == user.id).first()
        current_credits = int(cur_row[0] or 0) if cur_row else int(user.credits or 0)
        new_balance = max(0, current_credits + amount)
        db.query(User).filter(User.id == user.id).update(
            {User.credits: new_balance}, synchronize_session=False
        )
        user.credits = new_balance

    log = CreditLog(
        user_id=user.id,
        delta=amount,
        balance_after=new_balance,
        biz_type=biz_type,
        reason=reason,
        job_id=job_id,
        idempotency_key=idempotency_key,
        meta_json=json.dumps(meta, ensure_ascii=False) if meta else None,
        operator=operator,
        created_at=utcnow(),
    )
    db.add(log)
    db.flush()
    invalidate_user_entitlement(user.id)
    return log


def get_user_entitlement_snapshot(db: Session, user: User) -> dict[str, Any]:
    """获取用户热点权益快照（优先命中 Redis，短 TTL 提速工作台与个人中心）。"""
    key = entitlement_cache_key(user.id)
    cached = redis_client.get_json(key)
    if isinstance(cached, dict) and cached.get("user_id") == user.id:
        exp_raw = cached.get("membership_expires_at")
        if exp_raw:
            try:
                exp_dt = ensure_utc(datetime.fromisoformat(exp_raw))
                if exp_dt is not None and exp_dt <= utcnow():
                    cached = None
            except Exception:
                cached = None
        if cached is not None:
            return cached

    tier, expires_at = resolve_effective_membership(db, user, auto_persist=True)
    snap = {
        "user_id": user.id,
        "membership_tier": tier,
        "membership_expires_at": expires_at.isoformat() if expires_at else None,
        "credits": int(user.credits or 0),
    }
    redis_client.set_json(key, snap, USER_ENTITLEMENT_TTL)
    return snap
