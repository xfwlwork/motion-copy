"""V1.5 回归测试：后台用户作品管理（分页筛选 / 精选与屏蔽管控 / 幂等退积分 / 删除 / RBAC）"""
from __future__ import annotations

import os
import tempfile
import time
from pathlib import Path

from fastapi.testclient import TestClient


def test_admin_works_management() -> None:
    with tempfile.TemporaryDirectory() as tmp:
        db_file = Path(tmp) / "test_v15_works.db"
        os.environ["DATABASE_URL"] = f"sqlite:///{db_file.as_posix()}"
        os.environ["MOTIONCOPY_JWT_SECRET"] = "test-v15-secret-key-at-least-32-chars"

        from app.main import app

        with TestClient(app) as client:
            # 1) 注册管理员（svip, 500分）和普通创作者（free, 50分）
            admin_res = client.post(
                "/api/v1/auth/register",
                json={
                    "username": "works_admin",
                    "email": "works_admin@test.local",
                    "password": "Password123!",
                },
            )
            assert admin_res.status_code == 201
            admin_h = {"Authorization": f"Bearer {admin_res.json()['access_token']}"}
            assert "works:manage" in admin_res.json()["user"]["permissions"]

            user_res = client.post(
                "/api/v1/auth/register",
                json={
                    "username": "alice_creator",
                    "email": "alice@test.local",
                    "password": "Password123!",
                },
            )
            assert user_res.status_code == 201
            user_h = {"Authorization": f"Bearer {user_res.json()['access_token']}"}

            # 普通用户访问 /admin/works 必须返回 403
            assert client.get("/api/v1/admin/works", headers=user_h).status_code == 403

            # 2) 创建 2 条用户作品（分别由 admin 与 alice 创建）
            j1 = client.post(
                "/api/v1/workbench/jobs",
                headers=user_h,
                json={
                    "template_id": "popup-quote",
                    "speed_tier": "fast",
                    "script_text": "极简设计的核心是删去所有多余元素。",
                },
            )
            assert j1.status_code == 202, j1.text
            job1_id = j1.json()["id"]

            j2 = client.post(
                "/api/v1/workbench/jobs",
                headers=admin_h,
                json={
                    "template_id": "data-pulse",
                    "speed_tier": "turbo",
                    "script_text": "效率提升 420%，团队周产出翻倍。",
                },
            )
            assert j2.status_code == 202, j2.text
            job2_id = j2.json()["id"]

            # 等待异步队列完成
            for _ in range(40):
                st = client.get(f"/api/v1/workbench/jobs/{job1_id}", headers=user_h).json()["status"]
                st2 = client.get(f"/api/v1/workbench/jobs/{job2_id}", headers=admin_h).json()["status"]
                if st == "completed" and st2 == "completed":
                    break
                time.sleep(0.15)

            # 3) 分页与筛选查询
            list_p1 = client.get("/api/v1/admin/works?page=1&page_size=1", headers=admin_h)
            assert list_p1.status_code == 200
            d1 = list_p1.json()
            assert d1["total"] == 2
            assert d1["total_pages"] == 2
            assert len(d1["items"]) == 1
            assert d1["counts"]["all"] == 2

            # 按作者用户名关键词检索
            search_res = client.get(
                "/api/v1/admin/works?q=alice_creator&template_id=popup-quote",
                headers=admin_h,
            )
            assert search_res.status_code == 200
            sd = search_res.json()
            assert sd["total"] == 1
            assert sd["items"][0]["id"] == job1_id
            assert sd["items"][0]["author_username"] == "alice_creator"
            assert sd["items"][0]["scene_spec"] is not None

            # 4) 修改管控状态（精选 -> 屏蔽）与备注
            patch_res = client.patch(
                f"/api/v1/admin/works/{job1_id}",
                headers=admin_h,
                json={"moderation_status": "featured", "admin_note": "优质案例"},
            )
            assert patch_res.status_code == 200
            assert patch_res.json()["moderation_status"] == "featured"
            assert patch_res.json()["admin_note"] == "优质案例"

            # 5) 管理员一键退积分（alice 原剩 45 分 -> 退 5 分恢复 50 分），并验证防重复退分
            refund1 = client.post(
                f"/api/v1/admin/works/{job1_id}/refund",
                headers=admin_h,
                json={"reason": "异常补偿退分"},
            )
            assert refund1.status_code == 200, refund1.text
            assert refund1.json()["refunded"] == 5
            assert refund1.json()["author_credits"] == 50
            assert refund1.json()["work"]["credits_refunded"] is True

            refund_dup = client.post(
                f"/api/v1/admin/works/{job1_id}/refund",
                headers=admin_h,
                json={"reason": "重复退分测试"},
            )
            assert refund_dup.status_code == 400

            # 6) 删除作品
            del_res = client.delete(f"/api/v1/admin/works/{job2_id}", headers=admin_h)
            assert del_res.status_code == 200
            after_del = client.get("/api/v1/admin/works", headers=admin_h).json()
            assert after_del["total"] == 1

        from app import database

        database.engine.dispose()


if __name__ == "__main__":
    test_admin_works_management()
    print("V1.5_ADMIN_WORKS_TESTS_PASSED=True")
