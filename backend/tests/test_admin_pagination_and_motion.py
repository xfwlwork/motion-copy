"""V1.4 回归测试：后台三大分页查询接口 + 在线动效拆镜归一化修复"""
from __future__ import annotations

import os
import tempfile
from pathlib import Path

from fastapi.testclient import TestClient


def test_scene_spec_normalization_and_split() -> None:
    from app.services.workbench_engine import build_scene_spec_from_script

    # 1) 验证 420% 柱高不再因为 % 101 变成 16，而是最高柱 100
    spec = build_scene_spec_from_script(
        template_id="data-pulse",
        script_text="耗时从 180 分钟压缩到 3 分钟；团队周产出提升 420%；视觉一致性保持 98%。",
        reference_image_url=None,
        accent_color="#2563EB",
        speed_tier="svip",
    )
    scenes = spec["scenes"]
    assert len(scenes) == 3
    assert scenes[1]["metricValue"] == "420%"
    assert scenes[1]["metricPercent"] == 100
    assert scenes[0]["metricPercent"] > scenes[2]["metricPercent"]

    # 2) 短句不再生成生硬的 "第 1 幕 · 模板名" 占位副标题
    short_spec = build_scene_spec_from_script(
        template_id="popup-quote",
        script_text="极简就是克制。",
        reference_image_url=None,
        accent_color=None,
        speed_tier="fast",
    )
    assert short_spec["scenes"][0]["subtitle"] == ""
    assert short_spec["accentColor"] == "#2563EB"


def test_admin_pagination_endpoints() -> None:
    with tempfile.TemporaryDirectory() as tmp:
        db_file = Path(tmp) / "test_v14.db"
        os.environ["DATABASE_URL"] = f"sqlite:///{db_file.as_posix()}"
        os.environ["MOTIONCOPY_JWT_SECRET"] = "test-v14-secret-key-at-least-32-chars"

        from app.main import app

        with TestClient(app) as client:
            # 1) 创建管理员与额外 4 个用户测试分页与筛选
            admin_res = client.post(
                "/api/v1/auth/register",
                json={
                    "username": "root_admin",
                    "email": "root@test.local",
                    "password": "Password123!",
                },
            )
            assert admin_res.status_code == 201
            headers = {"Authorization": f"Bearer {admin_res.json()['access_token']}"}

            for i in range(4):
                r = client.post(
                    "/api/v1/auth/register",
                    json={
                        "username": f"creator_{i}",
                        "email": f"creator_{i}@test.local",
                        "password": "Password123!",
                    },
                )
                assert r.status_code == 201

            # 2) 用户管理分页 + 关键词/角色筛选
            u_p1 = client.get(
                "/api/v1/admin/users?page=1&page_size=2", headers=headers
            )
            assert u_p1.status_code == 200
            d1 = u_p1.json()
            assert d1["total"] == 5
            assert d1["page"] == 1
            assert d1["page_size"] == 2
            assert d1["total_pages"] == 3
            assert len(d1["items"]) == 2

            # 超出最大页码自动钳位到末页
            u_over = client.get(
                "/api/v1/admin/users?page=99&page_size=2", headers=headers
            )
            assert u_over.json()["page"] == 3
            assert len(u_over.json()["items"]) == 1

            # 搜索与筛选
            u_search = client.get(
                "/api/v1/admin/users?q=creator_2&role=user&membership_tier=free",
                headers=headers,
            )
            assert u_search.json()["total"] == 1
            assert u_search.json()["items"][0]["username"] == "creator_2"

            # 3) 内容审核模板分页
            t_p1 = client.get(
                "/api/v1/admin/templates?page=1&page_size=2", headers=headers
            )
            assert t_p1.status_code == 200
            td = t_p1.json()
            assert "counts" in td and "total_pages" in td
            assert td["page"] == 1 and td["page_size"] == 2
            assert len(td["items"]) <= 2

            # 4) 采集规则与任务分页
            r_p1 = client.get(
                "/api/v1/admin/crawler/rules?page=1&page_size=3", headers=headers
            )
            assert r_p1.status_code == 200
            rd = r_p1.json()
            assert rd["page"] == 1 and rd["page_size"] == 3
            assert len(rd["items"]) <= 3

            j_p1 = client.get(
                "/api/v1/admin/crawler/jobs?page=1&page_size=5", headers=headers
            )
            assert j_p1.status_code == 200
            jd = j_p1.json()
            assert jd["page"] == 1 and jd["page_size"] == 5 and "total_pages" in jd

        from app import database

        database.engine.dispose()


if __name__ == "__main__":
    test_admin_pagination_endpoints()
    test_scene_spec_normalization_and_split()
    print("V1.4_ADMIN_PAGINATION_AND_MOTION_PASSED=True")
