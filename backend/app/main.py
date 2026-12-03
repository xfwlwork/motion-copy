from __future__ import annotations

import json
import os
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text
from sqlalchemy.orm import Session

from .auth import hash_password
from .config import settings
from .database import Base, SessionLocal, engine
from .models import CrawlerRule, CrawlerSchedule, Template, User
from .routers import admin, auth, templates, workbench
from .services.serializer import apply_dict_to_template
from .services.storage import storage_service
from .services.task_manager import task_manager
from .services.workbench_engine import workbench_engine


def _ensure_sqlite_migrations() -> None:
    """无损为既有 SQLite 表补齐 V1.1 / V1.2 新增列"""
    if not settings.DATABASE_URL.startswith("sqlite"):
        return
    migrations = {
        "crawl_jobs": [
            ("current_stage", "VARCHAR(32) NOT NULL DEFAULT 'done'"),
            ("current_target", "VARCHAR(300)"),
            ("processed_count", "INTEGER NOT NULL DEFAULT 0"),
            ("skipped_count", "INTEGER NOT NULL DEFAULT 0"),
            ("progress_percent", "INTEGER NOT NULL DEFAULT 100"),
            ("auto_publish", "BOOLEAN NOT NULL DEFAULT 0"),
            ("skip_existing", "BOOLEAN NOT NULL DEFAULT 1"),
            ("max_limit", "INTEGER NOT NULL DEFAULT 18"),
            ("schedule_id", "INTEGER"),
        ],
        "users": [
            ("membership_tier", "VARCHAR(24) NOT NULL DEFAULT 'free'"),
            ("credits", "INTEGER NOT NULL DEFAULT 50"),
        ],
        "workbench_jobs": [
            ("moderation_status", "VARCHAR(24) NOT NULL DEFAULT 'normal'"),
            ("admin_note", "TEXT"),
        ],
    }
    with engine.begin() as conn:
        for table_name, cols in migrations.items():
            rows = conn.execute(text(f"PRAGMA table_info({table_name})")).fetchall()
            existing = {row[1] for row in rows}
            if not existing:
                continue
            for col_name, col_ddl in cols:
                if col_name not in existing:
                    conn.execute(
                        text(f"ALTER TABLE {table_name} ADD COLUMN {col_name} {col_ddl}")
                    )
        # 已有管理员账号若还是默认 free/50，平滑赋予 svip 与 500 积分方便测试全档位
        conn.execute(
            text(
                "UPDATE users SET membership_tier = 'svip', credits = CASE WHEN credits < 500 THEN 500 ELSE credits END WHERE role = 'admin' AND membership_tier = 'free'"
            )
        )


def _seed_initial_data(db: Session) -> None:
    """首次启动时幂等迁移已有模板库、默认采集规则与默认定时计划"""
    # 1. 从 data/templates.json 迁移已有开源模板（设为 published）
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

    # 2. 幂等补齐经实测验证的高质量采集规则
    curated_rules = [
        ("seed_repo", "nolangz/popup-book-constraints", True, True, "HyperFrames 立体书定格动效（6 项可调定格参数）"),
        ("seed_repo", "heygen-com/hyperframes-launch-video", True, False, "HyperFrames 官方发布宣传片作品"),
        ("seed_repo", "heygen-com/website-to-hyperframes-demo", True, False, "网站内容自动转 HyperFrames 动效 Demo"),
        ("seed_repo", "garycaogan/gary-pixel-diary", True, False, "像素角色 + 对话框爆款视频 HyperFrames 复刻"),
        ("seed_repo", "doublesq97-ui/su-card-to-video", True, False, "HTML/CSS 卡片转视频（HyperFrames + GSAP）"),
        ("seed_repo", "vibe-motion/hoverslam", True, False, "物理软体仿真 + 着陆实验动效（Vibe Motion）"),
        ("seed_repo", "vibe-motion/remotion-code-motion-explainer", True, False, "连续镜头代码解说动效（Remotion）"),
        ("seed_repo", "Remocn/remocn", True, False, "Remotion 生产级动画/转场/背景组件库"),
        ("seed_repo", "remotion-dev/template-tiktok", True, True, "Remotion 官方竖屏逐字高亮字幕模板"),
        ("seed_repo", "remotion-dev/template-three", True, False, "Remotion + React Three Fiber 3D 动效模板"),
        ("seed_repo", "remotion-dev/template-prompt-to-motion-graphics-saas", True, False, "Prompt 生成 SaaS MG 动效模板"),
        ("seed_repo", "BretHudson/animation-practice", True, False, "Motion Canvas 开源动效作品集"),
        ("seed_repo", "danferns/motion-canvas-typewriter", True, False, "Motion Canvas 打字机动态排版组件"),
        ("search_query", '"hyperframes.heygen.com" in:readme -repo:heygen-com/hyperframes', True, False, "发现社区 HyperFrames 开源作品（360+ 候选）"),
        ("search_query", "org:vibe-motion", True, False, "同步 Vibe Motion 社区官方动效与工作流仓库"),
        ("search_query", "org:remotion-dev template", True, False, "同步 Remotion 官方全系列动效模板"),
        ("search_query", "topic:remotion stars:>15", True, False, "发现高星 Remotion 动效与宣传片项目"),
        ("search_query", "topic:motion-canvas stars:>5", True, False, "发现开源 Motion Canvas 动效与图表组件"),
    ]
    existing_values = {r.value for r in db.query(CrawlerRule).all()}
    added_any = False
    for rtype, val, enabled, auto_pub, note in curated_rules:
        if val not in existing_values:
            db.add(
                CrawlerRule(
                    rule_type=rtype,
                    value=val,
                    enabled=enabled,
                    auto_publish=auto_pub,
                    note=note,
                )
            )
            added_any = True
    legacy_old = db.query(CrawlerRule).filter(
        CrawlerRule.value == "topic:remotion template OR animation stars:>20"
    ).first()
    if legacy_old:
        legacy_old.enabled = False
        added_any = True
    if added_any:
        db.commit()

    # 3. 首次初始化默认定时采集计划（每 6 小时自动增量发现新模板，默认先审后发）
    if db.query(CrawlerSchedule).count() == 0:
        now = datetime.now(timezone.utc)
        db.add(
            CrawlerSchedule(
                name="每日增量发现（HyperFrames / Remotion / Motion Canvas）",
                enabled=True,
                interval_minutes=360,
                max_limit=20,
                auto_publish=False,
                skip_existing=True,
                next_run_at=now + timedelta(minutes=360),
            )
        )
        db.commit()

    # 4. 若显式配置了环境变量 SEED_ADMIN_PASSWORD，且尚无管理员，则初始化管理员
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
    _ensure_sqlite_migrations()
    task_manager.mark_interrupted_jobs()
    db = SessionLocal()
    try:
        _seed_initial_data(db)
    finally:
        db.close()
    task_manager.start_scheduler()
    workbench_engine.start()
    try:
        yield
    finally:
        await workbench_engine.stop()
        await task_manager.stop_scheduler()


app = FastAPI(
    title="MotionCopy API",
    version=settings.APP_VERSION,
    description="MotionCopy Python FastAPI 后端：开源 Vibe Motion 模板库、RBAC 权限、异步采集与工作台在线生成（含 7 套标准模板、积分账本与会员拦截）。",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

settings.PUBLIC_UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
app.mount(
    "/uploads",
    StaticFiles(directory=str(settings.PUBLIC_UPLOADS_DIR)),
    name="uploads",
)


@app.get("/api/v1/health")
def health_check():
    return {
        "status": "ok",
        "service": "motioncopy-fastapi",
        "version": settings.APP_VERSION,
        "storage": storage_service.backend_name,
    }


app.include_router(auth.router, prefix="/api/v1")
app.include_router(templates.router, prefix="/api/v1")
app.include_router(workbench.router, prefix="/api/v1")
app.include_router(admin.router, prefix="/api/v1")
