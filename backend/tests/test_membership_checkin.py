"""MotionCopy V1.8 会员体系（Free/Pro/SVIP）、积分账本、Redis Bitmap 签到/补签、卡密与订单状态机回归测试"""
from __future__ import annotations

import os
import tempfile
from datetime import date, timedelta
from pathlib import Path

from fastapi.testclient import TestClient


def run_tests() -> None:
    with tempfile.TemporaryDirectory() as tmp:
        db_path = Path(tmp) / "test_membership_checkin.db"
        os.environ["DATABASE_URL"] = f"sqlite:///{db_path.as_posix()}"
        os.environ["ALLOW_PUBLIC_ADMIN_BOOTSTRAP"] = "true"
        os.environ["SEED_ADMIN_PASSWORD"] = " "
        os.environ["REDIS_URL"] = ""
        os.environ["LLM_API_KEY"] = " "
        os.environ["OPENAI_API_KEY"] = " "

        from app import database
        from app.main import app
        from app.models import User
        from app.services.checkin_service import (
            compute_streak_days,
            perform_daily_checkin,
            perform_makeup_checkin,
        )
        from app.services.credit_service import utcnow
        from app.services.redis_client import redis_client

        redis_client.reset_for_tests()

        with TestClient(app) as client:
            # 0. 健康检查应透出 redis 状态
            health = client.get("/api/v1/health")
            assert health.status_code == 200, health.text
            assert "redis" in health.json()
            assert health.json()["redis"]["mode"] == "fallback_memory"

            # 1. 注册 admin(svip, 500) 与普通 free 用户(50)
            admin_reg = client.post(
                "/api/v1/auth/register",
                json={
                    "username": "vip_admin",
                    "email": "vip_admin@test.local",
                    "password": "TestOnlyPassword123!",
                },
            )
            assert admin_reg.status_code == 201, admin_reg.text
            admin_h = {"Authorization": f"Bearer {admin_reg.json()['access_token']}"}

            u_reg = client.post(
                "/api/v1/auth/register",
                json={
                    "username": "alice_free",
                    "email": "alice_free@test.local",
                    "password": "TestOnlyPassword123!",
                },
            )
            assert u_reg.status_code == 201, u_reg.text
            u_id = u_reg.json()["user"]["id"]
            u_h = {"Authorization": f"Bearer {u_reg.json()['access_token']}"}
            assert u_reg.json()["user"]["membership_tier"] == "free"
            assert u_reg.json()["user"]["credits"] == 50

            # 2. 每日签到 + 重复签到幂等 + Redis Bitmap 缓存清空后自愈
            cal0 = client.get("/api/v1/checkin/calendar", headers=u_h)
            assert cal0.status_code == 200, cal0.text
            assert cal0.json()["checked_today"] is False
            assert cal0.json()["expected_today_credits"] == 10

            ck1 = client.post("/api/v1/checkin", headers=u_h)
            assert ck1.status_code == 200, ck1.text
            d_ck1 = ck1.json()
            assert d_ck1["already_checked"] is False
            assert d_ck1["base_credits"] == 10
            assert d_ck1["balance_after"] == 60
            assert d_ck1["calendar"]["checked_today"] is True
            assert d_ck1["streak_days"] == 1

            # 重复签到：Bitmap SETBIT O(1) 拦截，积分不变
            ck_dup = client.post("/api/v1/checkin", headers=u_h)
            assert ck_dup.status_code == 200, ck_dup.text
            assert ck_dup.json()["already_checked"] is True
            assert ck_dup.json()["net_credits"] == 0
            assert ck_dup.json()["balance_after"] == 60

            # 模拟 Redis 宕机重启（清空内存位图），验证自动从 DB 回填自愈
            redis_client.reset_for_tests()
            cal_healed = client.get("/api/v1/checkin/calendar", headers=u_h)
            assert cal_healed.status_code == 200
            assert cal_healed.json()["checked_today"] is True
            assert cal_healed.json()["current_streak"] == 1

            # 3. 验证跨月连续签到 + 3 天里程碑奖励 + 本月补签
            db = database.SessionLocal()
            try:
                user_obj = db.query(User).filter(User.id == u_id).first()
                assert user_obj is not None
                # 模拟 2026-03-30, 2026-03-31, 2026-04-01 跨月连续 3 天签到
                r1 = perform_daily_checkin(db, user_obj, today_override=date(2026, 3, 30))
                assert r1["streak_days"] == 1 and r1["bonus_credits"] == 0
                r2 = perform_daily_checkin(db, user_obj, today_override=date(2026, 3, 31))
                assert r2["streak_days"] == 2 and r2["bonus_credits"] == 0
                r3 = perform_daily_checkin(db, user_obj, today_override=date(2026, 4, 1))
                assert r3["streak_days"] == 3, r3
                assert r3["bonus_credits"] == 10, r3  # 命中 3 天里程碑 +10
                assert r3["milestone_triggered"]["days"] == 3

                # 清空缓存后再验证跨月连签计算依然准确
                redis_client.reset_for_tests()
                assert compute_streak_days(db, user_obj.id, date(2026, 4, 1)) == 3

                # 模拟 4 月 3 日（漏签了 4 月 2 日），执行 4 月 2 日积分补签（Free 用户扣 15 分，补发 10 分）
                bal_before_makeup = user_obj.credits
                mk = perform_makeup_checkin(
                    db, user_obj, "2026-04-02", today_override=date(2026, 4, 3)
                )
                assert mk["is_makeup"] is True
                assert mk["makeup_cost"] == 15
                assert mk["base_credits"] == 10
                assert mk["balance_after"] == bal_before_makeup - 15 + 10
            finally:
                db.close()

            # 4. 管理员批量生成卡密（组合卡：Pro 30 天 + 100 积分），普通用户自助核销
            batch_res = client.post(
                "/api/v1/admin/membership/codes/batch",
                headers=admin_h,
                json={
                    "reward_type": "bundle",
                    "credits_amount": 100,
                    "membership_tier": "pro",
                    "membership_days": 30,
                    "count": 2,
                    "prefix": "PRO",
                    "expires_in_days": 30,
                    "note": "回归测试组合卡",
                },
            )
            assert batch_res.status_code == 201, batch_res.text
            codes = batch_res.json()["items"]
            assert len(codes) == 2
            code_1 = codes[0]["code"]
            code_2 = codes[1]

            # 作废第二张卡密并验证无法核销
            dis_res = client.patch(
                f"/api/v1/admin/membership/codes/{code_2['id']}/disable",
                headers=admin_h,
            )
            assert dis_res.status_code == 200 and dis_res.json()["status"] == "disabled"
            bad_redeem = client.post(
                "/api/v1/membership/redeem",
                headers=u_h,
                json={"code": code_2["code"]},
            )
            assert bad_redeem.status_code == 400

            # 核销第一张卡密 -> 升级 Pro + 到期时间非空 + 余额 +100
            before_me = client.get("/api/v1/auth/me", headers=u_h).json()
            redeem_ok = client.post(
                "/api/v1/membership/redeem",
                headers=u_h,
                json={"code": code_1},
            )
            assert redeem_ok.status_code == 200, redeem_ok.text
            assert redeem_ok.json()["membership_tier"] == "pro"
            assert redeem_ok.json()["membership_expires_at"] is not None
            assert redeem_ok.json()["credits_balance"] == before_me["credits"] + 100

            # 重复核销返回 409
            redeem_dup = client.post(
                "/api/v1/membership/redeem",
                headers=u_h,
                json={"code": code_1},
            )
            assert redeem_dup.status_code == 409

            # 5. 验证三档权限梯度：Pro 可用 svip 高优通道，但 turbo 极速通道仍被 403 拦截
            pro_ok = client.post(
                "/api/v1/workbench/jobs",
                headers=u_h,
                json={
                    "template_id": "popup-quote",
                    "speed_tier": "svip",
                    "script_text": "Pro 会员解锁高优会员通道，效率翻倍。",
                },
            )
            assert pro_ok.status_code == 202, pro_ok.text

            pro_blocked_turbo = client.post(
                "/api/v1/workbench/jobs",
                headers=u_h,
                json={
                    "template_id": "popup-quote",
                    "speed_tier": "turbo",
                    "script_text": "极速通道仍需 SVIP 旗舰会员。",
                },
            )
            assert pro_blocked_turbo.status_code == 403, pro_blocked_turbo.text
            assert pro_blocked_turbo.json()["detail"]["requiredTier"] == "svip"

            # Pro 会员免费补签验证（makeup_cost == 0）且享 1.5x 签到加成（10 * 1.5 = 15）
            db = database.SessionLocal()
            try:
                user_obj = db.query(User).filter(User.id == u_id).first()
                assert user_obj is not None
                pro_ck = perform_daily_checkin(db, user_obj, today_override=date(2026, 5, 2))
                assert pro_ck["base_credits"] == 15, pro_ck
                pro_mk = perform_makeup_checkin(
                    db, user_obj, "2026-05-01", today_override=date(2026, 5, 2)
                )
                assert pro_mk["makeup_cost"] == 0, pro_mk
                assert pro_mk["base_credits"] == 15, pro_mk
            finally:
                db.close()

            # 6. 验证预留支付订单状态机：用户下单(pending) -> 管理员履约(completed) -> 幂等重放
            ov = client.get("/api/v1/membership/overview", headers=u_h)
            assert ov.status_code == 200, ov.text
            svip_plan = next(
                p for p in ov.json()["plans"] if p["code"] == "svip-monthly"
            )
            ord_create = client.post(
                "/api/v1/membership/orders",
                headers=u_h,
                json={"plan_id": svip_plan["id"], "payment_provider": "reserved"},
            )
            assert ord_create.status_code == 201, ord_create.text
            order_no = ord_create.json()["order_no"]
            assert ord_create.json()["status"] == "pending"

            bal_before_fulfill = client.get("/api/v1/auth/me", headers=u_h).json()["credits"]
            fulfill1 = client.post(
                f"/api/v1/admin/membership/orders/{order_no}/fulfill",
                headers=admin_h,
                json={"external_trade_no": "MOCK-PAY-001"},
            )
            assert fulfill1.status_code == 200, fulfill1.text
            assert fulfill1.json()["status"] == "completed"

            # 重复履约保持幂等，不重复加分
            fulfill2 = client.post(
                f"/api/v1/admin/membership/orders/{order_no}/fulfill",
                headers=admin_h,
                json={},
            )
            assert fulfill2.status_code == 200
            me_after = client.get("/api/v1/auth/me", headers=u_h).json()
            assert me_after["membership_tier"] == "svip"
            assert me_after["credits"] == bal_before_fulfill + svip_plan["bonus_credits"]

            # 7. 验证会员到期自动惰性降级
            db = database.SessionLocal()
            try:
                user_obj = db.query(User).filter(User.id == u_id).first()
                assert user_obj is not None
                user_obj.membership_expires_at = utcnow() - timedelta(minutes=5)
                db.commit()
            finally:
                db.close()

            me_expired = client.get("/api/v1/auth/me", headers=u_h)
            assert me_expired.status_code == 200
            assert me_expired.json()["membership_tier"] == "free"
            assert me_expired.json()["membership_expires_at"] is None

            # 8. 验证后台规则修改、概览 DAU 与全站积分账本分页筛选
            rule_patch = client.patch(
                "/api/v1/admin/membership/rules",
                headers=admin_h,
                json={"daily_checkin_base_credits": 20, "svip_checkin_multiplier": 2.5},
            )
            assert rule_patch.status_code == 200, rule_patch.text
            assert rule_patch.json()["daily_checkin_base_credits"] == 20

            adm_ov = client.get("/api/v1/admin/membership/overview", headers=admin_h)
            assert adm_ov.status_code == 200, adm_ov.text
            assert adm_ov.json()["checkin"]["today_dau"] >= 1
            assert adm_ov.json()["orders"]["completed"] >= 2

            my_logs = client.get(
                "/api/v1/credits/logs?biz_type=daily_checkin&direction=in&page=1&page_size=5",
                headers=u_h,
            )
            assert my_logs.status_code == 200, my_logs.text
            assert my_logs.json()["total"] >= 1
            assert my_logs.json()["summary"]["total_earned"] > 0

            adm_logs = client.get(
                "/api/v1/admin/credits/logs?q=alice_free&page=1&page_size=10",
                headers=admin_h,
            )
            assert adm_logs.status_code == 200, adm_logs.text
            assert adm_logs.json()["total"] >= 5

        database.engine.dispose()


def test_redis_native_bitmap_protocol() -> None:
    """校验 Redis 连通路径下的 SETBIT / BITFIELD / BITCOUNT / 分布式锁协议调用。"""
    from app.services.redis_client import RedisAccelerationClient

    class FakeRedis:
        def __init__(self) -> None:
            self.bits: dict[str, set[int]] = {}
            self.kv: dict[str, str] = {}
            self.commands: list[tuple] = []

        def ping(self) -> bool:
            return True

        def exists(self, key: str) -> int:
            return 1 if (key in self.bits or key in self.kv) else 0

        def setbit(self, key: str, offset: int, value: int) -> int:
            self.commands.append(("SETBIT", key, offset, value))
            s = self.bits.setdefault(key, set())
            old = 1 if offset in s else 0
            if value:
                s.add(offset)
            else:
                s.discard(offset)
            return old

        def getbit(self, key: str, offset: int) -> int:
            return 1 if offset in self.bits.get(key, set()) else 0

        def bitcount(self, key: str) -> int:
            return len(self.bits.get(key, set()))

        def expire(self, _key: str, _ttl: int) -> bool:
            return True

        def execute_command(self, cmd: str, key: str, op: str, dtype: str, offset: int):
            self.commands.append((cmd, key, op, dtype, offset))
            assert cmd == "BITFIELD" and op == "GET" and offset == 0
            width = int(dtype[1:])
            val = 0
            for bit_off in self.bits.get(key, set()):
                if 0 <= bit_off < width:
                    val |= 1 << (width - 1 - bit_off)
            return [val]

        def set(self, key: str, val: str, nx: bool = False, px: int | None = None):
            if nx and key in self.kv:
                return False
            self.kv[key] = val
            return True

        def eval(self, _lua: str, _numkeys: int, key: str, token: str):
            if self.kv.get(key) == token:
                self.kv.pop(key, None)
                return 1
            return 0

    fake = FakeRedis()
    rc = RedisAccelerationClient()
    rc._get_redis = lambda: fake  # type: ignore[method-assign]

    # offset 0（1日）与 offset 2（3日）置位，校验 BITFIELD 大端解码一致
    assert rc.setbit("checkin:bm:7:202612", 0, 1, ttl_seconds=3600) == 0
    assert rc.setbit("checkin:bm:7:202612", 0, 1, ttl_seconds=3600) == 1
    assert rc.setbit("checkin:bm:7:202612", 2, 1, ttl_seconds=3600) == 0
    assert rc.bitcount("checkin:bm:7:202612") == 2

    bm_int = rc.get_bitmap_int("checkin:bm:7:202612", 31)
    assert bm_int is not None
    from app.services.checkin_service import decode_bitmap_days

    assert decode_bitmap_days(bm_int, 31) == [1, 3]

    # 分布式锁互斥与释放
    tok = rc.acquire_lock("lock:redeem:MC-TEST", ttl_ms=3000)
    assert tok is not None
    assert rc.acquire_lock("lock:redeem:MC-TEST", ttl_ms=3000) is None
    rc.release_lock("lock:redeem:MC-TEST", tok)
    assert rc.acquire_lock("lock:redeem:MC-TEST", ttl_ms=3000) is not None


if __name__ == "__main__":
    run_tests()
    test_redis_native_bitmap_protocol()
    print("V1.8_MEMBERSHIP_CHECKIN_TESTS_PASSED=True")
