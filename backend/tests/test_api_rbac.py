"""MotionCopy FastAPI 核心接口与 RBAC 权限回归测试"""
from __future__ import annotations

import os
from pathlib import Path
from fastapi.testclient import TestClient


def run_tests() -> None:
    test_db = Path(__file__).resolve().parent.parent / "data" / "test_smoke.db"
    if test_db.exists():
        test_db.unlink()
    os.environ["DATABASE_URL"] = f"sqlite:///{test_db.as_posix()}"

    from app.main import app

    try:
        with TestClient(app) as client:
            r = client.get("/api/v1/health")
            assert r.status_code == 200, r.text

            t = client.get("/api/v1/templates")
            assert t.status_code == 200 and t.json()["total"] == 6, t.text

            # 1. 首号注册自动获得 admin 角色
            a_res = client.post(
                "/api/v1/auth/register",
                json={
                    "username": "boss",
                    "email": "boss@test.local",
                    "password": "TestOnlyPassword123!",
                },
            )
            assert a_res.status_code == 201, a_res.text
            admin_data = a_res.json()
            assert admin_data["user"]["role"] == "admin"
            admin_headers = {"Authorization": f"Bearer {admin_data['access_token']}"}

            # 2. 次号注册获得普通 user 角色
            u_res = client.post(
                "/api/v1/auth/register",
                json={
                    "username": "creator",
                    "email": "creator@test.local",
                    "password": "TestOnlyPassword123!",
                },
            )
            assert u_res.status_code == 201, u_res.text
            user_data = u_res.json()
            assert user_data["user"]["role"] == "user"
            user_headers = {"Authorization": f"Bearer {user_data['access_token']}"}

            # 3. 普通用户访问后台全部 403
            for path in [
                "/api/v1/admin/templates",
                "/api/v1/admin/users",
                "/api/v1/admin/crawler/rules",
            ]:
                resp = client.get(path, headers=user_headers)
                assert resp.status_code == 403, f"{path} expected 403 got {resp.status_code}"

            # 4. 管理员审核编辑与提权为 editor
            assert client.get("/api/v1/admin/templates", headers=admin_headers).status_code == 200
            patch_tpl = client.patch(
                "/api/v1/admin/templates/nolangz--popup-book-constraints",
                json={"is_featured": True, "review_note": "精选推荐"},
                headers=admin_headers,
            )
            assert patch_tpl.status_code == 200 and patch_tpl.json()["isFeatured"] is True

            patch_usr = client.patch(
                f"/api/v1/admin/users/{user_data['user']['id']}",
                json={"role": "editor"},
                headers=admin_headers,
            )
            assert patch_usr.status_code == 200 and patch_usr.json()["role"] == "editor"

            # 5. editor 拥有审核和采集权限，但无用户管理权限
            assert client.get("/api/v1/admin/templates", headers=user_headers).status_code == 200
            assert client.get("/api/v1/admin/crawler/rules", headers=user_headers).status_code == 200
            assert client.get("/api/v1/admin/users", headers=user_headers).status_code == 403

            # 6. 收藏、Remix 草稿与主题偏好同步
            assert (
                client.post(
                    "/api/v1/me/favorites/nolangz--popup-book-constraints",
                    headers=user_headers,
                ).status_code
                == 201
            )
            draft_res = client.post(
                "/api/v1/me/drafts",
                json={
                    "template_slug": "nolangz--popup-book-constraints",
                    "template_title": "立体书",
                    "name": "AI 记忆架构版",
                    "config": {"fps": "8"},
                    "generated_prompt": "sample finished prompt",
                },
                headers=user_headers,
            )
            assert draft_res.status_code == 201

            pref_res = client.patch(
                "/api/v1/auth/preferences",
                json={"theme_preset": "obsidian-amber", "accent_color": "#F59E0B"},
                headers=user_headers,
            )
            assert pref_res.status_code == 200 and pref_res.json()["theme_preset"] == "obsidian-amber"

            print("ALL_FASTAPI_RBAC_TESTS_PASSED=True")
    finally:
        from app.database import engine

        engine.dispose()
        if test_db.exists():
            test_db.unlink()


if __name__ == "__main__":
    run_tests()
