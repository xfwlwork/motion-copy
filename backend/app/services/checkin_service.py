from __future__ import annotations

import calendar
from datetime import date, datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..config import settings
from ..models import User, UserCheckin
from .credit_service import (
    calc_checkin_base_credits,
    change_user_credits,
    get_points_rules,
    monthly_makeup_quota_for_tier,
    resolve_effective_membership,
)
from .redis_client import redis_client

# 月度 Bitmap 保留 120 天（覆盖跨月连签计算与季度回看）；DAU Bitmap 保留 45 天
MONTHLY_BITMAP_TTL_SECONDS = 120 * 86400
DAU_BITMAP_TTL_SECONDS = 45 * 86400


class CheckinError(Exception):
    def __init__(self, message: str, status_code: int = 400, code: str = "CHECKIN_ERROR") -> None:
        self.message = message
        self.status_code = status_code
        self.code = code
        super().__init__(message)


def get_app_tz() -> ZoneInfo:
    try:
        return ZoneInfo(settings.APP_TIMEZONE)
    except Exception:
        return ZoneInfo("UTC")


def local_today(now_override: date | None = None) -> date:
    if now_override is not None:
        return now_override
    return datetime.now(get_app_tz()).date()


def ym_str(year: int, month: int) -> str:
    return f"{year:04d}{month:02d}"


def month_bitmap_key(user_id: int, year: int, month: int) -> str:
    return f"checkin:bm:{user_id}:{ym_str(year, month)}"


def dau_bitmap_key(day: date) -> str:
    return f"checkin:dau:{day.strftime('%Y%m%d')}"


def decode_bitmap_days(bitmap_int: int, days_in_month: int) -> list[int]:
    """将 Redis BITFIELD GET u{days_in_month} 0 返回的大端整数解码为已签到日列表（1..days_in_month）。"""
    if bitmap_int <= 0:
        return []
    days: list[int] = []
    for d in range(1, days_in_month + 1):
        bit_pos = days_in_month - d
        if (bitmap_int >> bit_pos) & 1:
            days.append(d)
    return days


def ensure_month_bitmap(db: Session, user_id: int, year: int, month: int) -> int:
    """获取某用户某月完整 Bitmap 整数；若 Redis 缓存未命中则自动从 DB 回填自愈。"""
    days_in_month = calendar.monthrange(year, month)[1]
    key = month_bitmap_key(user_id, year, month)
    cached_int = redis_client.get_bitmap_int(key, days_in_month)
    if cached_int is not None:
        return cached_int

    ym = ym_str(year, month)
    rows = (
        db.query(UserCheckin.checkin_date)
        .filter(UserCheckin.user_id == user_id, UserCheckin.checkin_month == ym)
        .all()
    )
    offsets: list[int] = []
    bitmap_int = 0
    for (date_str,) in rows:
        try:
            d = int(date_str.split("-")[2])
            if 1 <= d <= days_in_month:
                offsets.append(d - 1)
                bitmap_int |= 1 << (days_in_month - d)
        except Exception:
            continue

    redis_client.set_bitmap_offsets(key, offsets, ttl_seconds=MONTHLY_BITMAP_TTL_SECONDS)
    return bitmap_int


def _is_day_checked_in_int(bitmap_int: int, days_in_month: int, day_num: int) -> bool:
    if day_num < 1 or day_num > days_in_month:
        return False
    return bool((bitmap_int >> (days_in_month - day_num)) & 1)


def compute_streak_days(
    db: Session,
    user_id: int,
    ref_day: date,
    *,
    fallback_to_yesterday: bool = True,
) -> int:
    """借助月度 Redis Bitmap 快速计算连续签到天数（支持无缝跨月）。"""
    month_cache: dict[tuple[int, int], tuple[int, int]] = {}

    def _checked(target: date) -> bool:
        ym = (target.year, target.month)
        if ym not in month_cache:
            dim = calendar.monthrange(target.year, target.month)[1]
            month_cache[ym] = (ensure_month_bitmap(db, user_id, target.year, target.month), dim)
        bm_int, dim = month_cache[ym]
        return _is_day_checked_in_int(bm_int, dim, target.day)

    cursor = ref_day
    if not _checked(cursor):
        if not fallback_to_yesterday:
            return 0
        cursor = ref_day - timedelta(days=1)
        if not _checked(cursor):
            return 0

    streak = 0
    # 最多回溯 366 天，保障 O(1) 次 Redis 读取（最多 12 个月 Key）
    for _ in range(366):
        if _checked(cursor):
            streak += 1
            cursor -= timedelta(days=1)
        else:
            break
    return streak


def _select_next_milestone(
    current_streak: int, milestones: list[dict[str, int]]
) -> dict[str, int] | None:
    for item in milestones:
        if item["days"] > current_streak:
            return item
    return None


def _match_milestone(
    streak_days: int, milestones: list[dict[str, int]]
) -> dict[str, int] | None:
    for item in milestones:
        if item["days"] == streak_days:
            return item
    return None


def get_checkin_calendar(
    db: Session,
    user: User,
    *,
    month_param: str | None = None,
    today_override: date | None = None,
) -> dict[str, Any]:
    """返回指定月份（默认本月）的签到月历、连签天数、里程碑进度与补签额度。"""
    today = local_today(today_override)
    if month_param:
        try:
            parts = month_param.strip().split("-")
            year = int(parts[0])
            month = int(parts[1])
            if not (2020 <= year <= 2100 and 1 <= month <= 12):
                raise ValueError
        except Exception:
            raise CheckinError("月份格式无效，请使用 YYYY-MM", status_code=400)
    else:
        year, month = today.year, today.month

    days_in_month = calendar.monthrange(year, month)[1]
    bm_int = ensure_month_bitmap(db, user.id, year, month)
    checked_days = decode_bitmap_days(bm_int, days_in_month)

    # 查询本月补签记录以标记补签日期及已用补签次数
    ym = ym_str(year, month)
    makeup_rows = (
        db.query(UserCheckin.checkin_date, UserCheckin.makeup_cost)
        .filter(
            UserCheckin.user_id == user.id,
            UserCheckin.checkin_month == ym,
            UserCheckin.is_makeup == True,  # noqa: E712
        )
        .all()
    )
    makeup_days: list[int] = []
    free_makeup_used = 0
    for date_str, cost in makeup_rows:
        try:
            makeup_days.append(int(date_str.split("-")[2]))
        except Exception:
            pass
        if int(cost or 0) == 0:
            free_makeup_used += 1
    makeup_days.sort()

    # 若查的是非当月，仍需返回今日真实签到状态与当前连签天数
    if year == today.year and month == today.month:
        checked_today = _is_day_checked_in_int(bm_int, days_in_month, today.day)
    else:
        today_dim = calendar.monthrange(today.year, today.month)[1]
        today_bm = ensure_month_bitmap(db, user.id, today.year, today.month)
        checked_today = _is_day_checked_in_int(today_bm, today_dim, today.day)

    current_streak = compute_streak_days(db, user.id, today, fallback_to_yesterday=True)
    tier, _ = resolve_effective_membership(db, user, auto_persist=True)
    rules = get_points_rules(db)
    expected_credits, mult = calc_checkin_base_credits(tier, rules)
    milestones = rules["streak_milestones"]
    free_quota = monthly_makeup_quota_for_tier(tier, rules)

    # 统计当前自然月免费补签已用次数（前端切月份时也能准确展示当前月剩余额度）
    if year == today.year and month == today.month:
        cur_month_free_used = free_makeup_used
    else:
        cur_ym = ym_str(today.year, today.month)
        cur_month_free_used = (
            db.query(UserCheckin)
            .filter(
                UserCheckin.user_id == user.id,
                UserCheckin.checkin_month == cur_ym,
                UserCheckin.is_makeup == True,  # noqa: E712
                UserCheckin.makeup_cost == 0,
            )
            .count()
        )

    return {
        "month": f"{year:04d}-{month:02d}",
        "today": today.isoformat(),
        "timezone": settings.APP_TIMEZONE,
        "days_in_month": days_in_month,
        "checked_days": checked_days,
        "makeup_days": makeup_days,
        "checked_today": checked_today,
        "current_streak": current_streak,
        "month_total_days": len(checked_days),
        "expected_today_credits": expected_credits,
        "base_credits": int(rules["daily_checkin_base_credits"]),
        "tier_multiplier": mult,
        "next_milestone": _select_next_milestone(current_streak, milestones),
        "milestones": milestones,
        "makeup_cost_credits": int(rules["makeup_cost_credits"]),
        "monthly_free_makeup_quota": free_quota,
        "monthly_free_makeup_used": cur_month_free_used,
        "monthly_free_makeup_remaining": max(0, free_quota - cur_month_free_used),
        "redis_mode": redis_client.backend_mode,
    }


def perform_daily_checkin(
    db: Session,
    user: User,
    *,
    today_override: date | None = None,
) -> dict[str, Any]:
    """执行今日签到：Redis Bitmap SETBIT O(1) 原子判重 → 计算连签与奖励 → DB 事务持久化。"""
    today = local_today(today_override)
    year, month, day_num = today.year, today.month, today.day
    today_str = today.isoformat()
    ym = ym_str(year, month)

    tier, _ = resolve_effective_membership(db, user, auto_persist=True)
    rules = get_points_rules(db)

    # 先确保本月 Bitmap 已从 DB 预热，避免缓存冷启动时只写入单 bit
    ensure_month_bitmap(db, user.id, year, month)
    bm_key = month_bitmap_key(user.id, year, month)
    old_bit = redis_client.setbit(
        bm_key, day_num - 1, 1, ttl_seconds=MONTHLY_BITMAP_TTL_SECONDS
    )

    if old_bit == 1:
        cal = get_checkin_calendar(db, user, today_override=today)
        return {
            "ok": True,
            "already_checked": True,
            "checkin_date": today_str,
            "is_makeup": False,
            "base_credits": 0,
            "bonus_credits": 0,
            "makeup_cost": 0,
            "net_credits": 0,
            "streak_days": cal["current_streak"],
            "milestone_triggered": None,
            "balance_after": int(user.credits or 0),
            "calendar": cal,
        }

    # 计算签到后的最新连签天数（今日位已置 1）
    streak_days = compute_streak_days(db, user.id, today, fallback_to_yesterday=False)
    base_credits, mult = calc_checkin_base_credits(tier, rules)
    milestone = _match_milestone(streak_days, rules["streak_milestones"])
    bonus_credits = int(milestone["bonus"]) if milestone else 0

    try:
        record = UserCheckin(
            user_id=user.id,
            checkin_date=today_str,
            checkin_month=ym,
            is_makeup=False,
            base_credits=base_credits,
            bonus_credits=bonus_credits,
            makeup_cost=0,
            streak_days=streak_days,
            membership_tier_snapshot=tier,
        )
        db.add(record)
        db.flush()

        tier_suffix = f"（{tier.upper()} {mult:g}x 加成）" if mult > 1.0 else ""
        base_log = change_user_credits(
            db,
            user,
            delta=base_credits,
            biz_type="daily_checkin",
            reason=f"每日签到 {today_str}{tier_suffix}",
            operator=user.username,
            idempotency_key=f"checkin:daily:{user.id}:{today_str}",
            meta={"date": today_str, "streak_days": streak_days, "multiplier": mult},
        )
        balance_after = base_log.balance_after

        if bonus_credits > 0 and milestone is not None:
            bonus_log = change_user_credits(
                db,
                user,
                delta=bonus_credits,
                biz_type="streak_bonus",
                reason=f"连续签到 {streak_days} 天里程碑奖励",
                operator="system",
                idempotency_key=f"checkin:streak:{user.id}:{today_str}:{streak_days}",
                meta={"date": today_str, "milestone_days": milestone["days"]},
            )
            balance_after = bonus_log.balance_after

        db.commit()
        db.refresh(user)
    except IntegrityError:
        db.rollback()
        cal = get_checkin_calendar(db, user, today_override=today)
        return {
            "ok": True,
            "already_checked": True,
            "checkin_date": today_str,
            "is_makeup": False,
            "base_credits": 0,
            "bonus_credits": 0,
            "makeup_cost": 0,
            "net_credits": 0,
            "streak_days": cal["current_streak"],
            "milestone_triggered": None,
            "balance_after": int(user.credits or 0),
            "calendar": cal,
        }
    except Exception:
        db.rollback()
        # DB 写入失败时回滚 Redis 位图，避免“已签未发分”脏状态
        redis_client.setbit(bm_key, day_num - 1, 0, ttl_seconds=MONTHLY_BITMAP_TTL_SECONDS)
        raise

    # 记录全站每日签到 DAU Bitmap
    redis_client.setbit(dau_bitmap_key(today), user.id, 1, ttl_seconds=DAU_BITMAP_TTL_SECONDS)
    cal = get_checkin_calendar(db, user, today_override=today)
    return {
        "ok": True,
        "already_checked": False,
        "checkin_date": today_str,
        "is_makeup": False,
        "base_credits": base_credits,
        "bonus_credits": bonus_credits,
        "makeup_cost": 0,
        "net_credits": base_credits + bonus_credits,
        "streak_days": streak_days,
        "milestone_triggered": milestone,
        "balance_after": balance_after,
        "calendar": cal,
    }


def perform_makeup_checkin(
    db: Session,
    user: User,
    target_date_str: str,
    *,
    today_override: date | None = None,
) -> dict[str, Any]:
    """本月指定漏签日期补签（会员享免费额度，超额后扣除设定积分，补签后自动重算连签并解锁里程碑）。"""
    today = local_today(today_override)
    try:
        target_date = date.fromisoformat(target_date_str)
    except ValueError:
        raise CheckinError("补签日期格式无效，请使用 YYYY-MM-DD", status_code=400)

    if target_date.year != today.year or target_date.month != today.month:
        raise CheckinError("仅支持补签当前自然月内的漏签日期", status_code=400)
    if target_date >= today:
        raise CheckinError("只能补签今天之前的漏签日期", status_code=400)

    tier, _ = resolve_effective_membership(db, user, auto_persist=True)
    rules = get_points_rules(db)
    ym = ym_str(target_date.year, target_date.month)

    # 确保月度位图已预热并原子判重
    ensure_month_bitmap(db, user.id, target_date.year, target_date.month)
    bm_key = month_bitmap_key(user.id, target_date.year, target_date.month)
    if redis_client.getbit(bm_key, target_date.day - 1) == 1:
        raise CheckinError("该日期已签到，无需补签", status_code=409, code="ALREADY_CHECKED")

    # 判断是否命中本月免费补签额度
    free_quota = monthly_makeup_quota_for_tier(tier, rules)
    free_used = (
        db.query(UserCheckin)
        .filter(
            UserCheckin.user_id == user.id,
            UserCheckin.checkin_month == ym,
            UserCheckin.is_makeup == True,  # noqa: E712
            UserCheckin.makeup_cost == 0,
        )
        .count()
    )
    makeup_cost = 0 if free_used < free_quota else int(rules["makeup_cost_credits"])
    if makeup_cost > 0 and int(user.credits or 0) < makeup_cost:
        raise CheckinError(
            f"积分不足：本次补签需消耗 {makeup_cost} 积分，当前剩余 {int(user.credits or 0)} 积分",
            status_code=402,
            code="INSUFFICIENT_CREDITS",
        )

    old_bit = redis_client.setbit(
        bm_key, target_date.day - 1, 1, ttl_seconds=MONTHLY_BITMAP_TTL_SECONDS
    )
    if old_bit == 1:
        raise CheckinError("该日期已签到，无需补签", status_code=409, code="ALREADY_CHECKED")

    # 补签完成后按今日（或截至补签日）重算连签
    new_streak = compute_streak_days(db, user.id, today, fallback_to_yesterday=True)
    base_credits, mult = calc_checkin_base_credits(tier, rules)

    # 若补签后打通连签并且恰好达到某个本月未领的里程碑，则补发里程碑奖励
    milestone_triggered: dict[str, int] | None = None
    bonus_credits = 0
    for ms in reversed(rules["streak_milestones"]):
        if new_streak >= ms["days"]:
            idem_ms = f"checkin:makeup_ms:{user.id}:{ym}:{ms['days']}"
            already_given = (
                db.query(UserCheckin.id)
                .filter(
                    UserCheckin.user_id == user.id,
                    UserCheckin.checkin_month == ym,
                    UserCheckin.streak_days >= ms["days"],
                    UserCheckin.bonus_credits > 0,
                )
                .first()
            )
            if already_given is None:
                milestone_triggered = ms
                bonus_credits = int(ms["bonus"])
                _ = idem_ms
            break

    try:
        if makeup_cost > 0:
            change_user_credits(
                db,
                user,
                delta=-makeup_cost,
                biz_type="makeup_checkin",
                reason=f"补签消耗（{target_date_str}）",
                operator=user.username,
                idempotency_key=f"checkin:makeup_cost:{user.id}:{target_date_str}",
                meta={"date": target_date_str},
                strict_balance=True,
            )

        record = UserCheckin(
            user_id=user.id,
            checkin_date=target_date_str,
            checkin_month=ym,
            is_makeup=True,
            base_credits=base_credits,
            bonus_credits=bonus_credits,
            makeup_cost=makeup_cost,
            streak_days=new_streak,
            membership_tier_snapshot=tier,
        )
        db.add(record)
        db.flush()

        base_log = change_user_credits(
            db,
            user,
            delta=base_credits,
            biz_type="makeup_checkin",
            reason=f"补签成功 {target_date_str}" + ("（会员免费补签）" if makeup_cost == 0 else ""),
            operator=user.username,
            idempotency_key=f"checkin:makeup_reward:{user.id}:{target_date_str}",
            meta={"date": target_date_str, "free_quota_used": makeup_cost == 0, "multiplier": mult},
        )
        balance_after = base_log.balance_after

        if bonus_credits > 0 and milestone_triggered is not None:
            bonus_log = change_user_credits(
                db,
                user,
                delta=bonus_credits,
                biz_type="streak_bonus",
                reason=f"补签达成连续 {milestone_triggered['days']} 天里程碑奖励",
                operator="system",
                idempotency_key=f"checkin:makeup_ms:{user.id}:{ym}:{milestone_triggered['days']}",
                meta={"date": target_date_str, "milestone_days": milestone_triggered["days"]},
            )
            balance_after = bonus_log.balance_after

        db.commit()
        db.refresh(user)
    except Exception:
        db.rollback()
        redis_client.setbit(
            bm_key, target_date.day - 1, 0, ttl_seconds=MONTHLY_BITMAP_TTL_SECONDS
        )
        raise

    cal = get_checkin_calendar(db, user, today_override=today)
    return {
        "ok": True,
        "already_checked": False,
        "checkin_date": target_date_str,
        "is_makeup": True,
        "base_credits": base_credits,
        "bonus_credits": bonus_credits,
        "makeup_cost": makeup_cost,
        "net_credits": base_credits + bonus_credits - makeup_cost,
        "streak_days": new_streak,
        "milestone_triggered": milestone_triggered,
        "balance_after": balance_after,
        "calendar": cal,
    }


def get_checkin_dau_stats(db: Session, *, today_override: date | None = None) -> dict[str, Any]:
    """基于全站 DAU Bitmap 统计今日与昨日签到人数（未命中时从 DB 回填）。"""
    today = local_today(today_override)
    yesterday = today - timedelta(days=1)

    def _count_for_day(d: date) -> int:
        key = dau_bitmap_key(d)
        if redis_client.exists(key):
            return redis_client.bitcount(key)
        rows = (
            db.query(UserCheckin.user_id)
            .filter(UserCheckin.checkin_date == d.isoformat(), UserCheckin.is_makeup == False)  # noqa: E712
            .distinct()
            .all()
        )
        offsets = [int(uid) for (uid,) in rows if uid is not None]
        redis_client.set_bitmap_offsets(key, offsets, ttl_seconds=DAU_BITMAP_TTL_SECONDS)
        return len(offsets)

    return {
        "today_date": today.isoformat(),
        "today_dau": _count_for_day(today),
        "yesterday_dau": _count_for_day(yesterday),
        "redis_mode": redis_client.backend_mode,
    }
