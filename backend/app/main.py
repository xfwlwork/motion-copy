from __future__ import annotations

import json
import os
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy.orm import Session

from .auth import hash_password
from .config import settings
from .database import Base, SessionLocal, engine
from .models import CrawlerRule, Template, User
from .routers import admin, auth, templates
from .services.serializer import apply_dict_to_template


def _seed_initial_data(db: Session) -> None:
    """首次启动时幂等迁移已有模板库与默认采集规则"""
    # 1. 从 data/templates.json 迁移已有 6 条真实开源模板（设为 published）
    if db.query(Template).count() == 0 and settings.LEGACY_JSON_PATH.exists():
        try:
            raw = json.loads(settings.LEGACY_JSON_PATH.read_text(encoding="utf-8"))
            items = raw.get("items", [])
            for idx, item in enumerate(items):
                tpl = apply_dict_to_template(Template(), item, review_status="published")
                if idx < 3 or item.get("slug") == "nolangz--popup-book-constraints":
                    tpl.is_featured = True
                db.add(tpl)
            db.commit()
        except Exception as exc:
            db.rollback()
            print(f"[MotionCopy] 迁移 templates.json 失败：{exc}")

    # 2. 初始化默认采集规则（幂等）
    if db.query(CrawlerRule).count() == 0:
        default_rules = [
            CrawlerRule(
                rule_type="seed_repo",
                value="nolangz/popup-book-constraints",
                enabled=True,
                auto_publish=True,
                note="核心示例：HyperFrames 立体书定格动效",
            ),
            CrawlerRule(
                rule_type="seed_repo",
                value="remotion-dev/template-tiktok",
                enabled=True,
                auto_publish=False,
                note="Remotion 官方竖屏字幕模板",
            ),
            CrawlerRule(
                rule_type="search_query",
                value='"hyperframes.heygen.com" in:readme',
                enabled=True,
                auto_publish=False,
                note="自动发现社区 HyperFrames 开源作品（默认进入待审核）",
            ),
            CrawlerRule(
                rule_type="search_query",
                value="topic:remotion template OR animation stars:>20",
                enabled=True,
                auto_publish=False,
                note="自动发现高星 Remotion 开源模板",
            ),
        ]
        db.add_all(default_rules)
        db.commit()

    # 3. 若显式配置了环境变量 SEED_ADMIN_PASSWORD，且尚无管理员，则初始化管理员
    seed_pw = os.getenv("SEED_ADMIN_PASSWORD", "").strip()
    if seed_pw and db.query(User).filter(User.role == "admin").first() is None:
        admin_username = os.getenv("SEED_ADMIN_USERNAME", "admin").strip()
        admin_email = os.getenv("SEED_ADMIN_EMAIL", "admin@motioncopy.local").strip().lower()
        db.add(
            User(
                username=admin_username,
                email=admin_email,
                password_hash=hash_password(seed_pw),
                role="admin",
                is_active=True,
            )
        )
        db.commit()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        _seed_initial_data(db)
    finally:
        db.close()
    yield


app = FastAPI(
    title="MotionCopy API",
    version="1.0.0",
    description="MotionCopy Python FastAPI 后端：开源 Vibe Motion 模板库、RBAC 权限认证与采集审核管理。",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000", "http://127.0.0.1:3000"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/v1/health")
def health_check():
    return {"status": "ok", "service": "motioncopy-fastapi", "version": "1.0.0"}


app.include_router(auth.router, prefix="/api/v1")
app.include_router(templates.router, prefix="/api/v1")
app.include_router(admin.router, prefix="/api/v1")
