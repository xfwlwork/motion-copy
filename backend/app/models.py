from __future__ import annotations

from datetime import datetime, timezone
from sqlalchemy import (
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column

from .database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    username: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    email: Mapped[str] = mapped_column(String(128), unique=True, index=True)
    password_hash: Mapped[str] = mapped_column(String(256))
    role: Mapped[str] = mapped_column(String(24), default="user", index=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    membership_tier: Mapped[str] = mapped_column(String(24), default="free", index=True)  # free | svip
    credits: Mapped[int] = mapped_column(Integer, default=50)

    # 个性化偏好（主题、强调色、默认 AI 工具）
    theme_preset: Mapped[str] = mapped_column(String(32), default="studio-minimal")
    accent_color: Mapped[str | None] = mapped_column(String(24), nullable=True)
    default_ai_tool: Mapped[str] = mapped_column(String(32), default="claude-code")

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    last_login_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )


class Template(Base):
    __tablename__ = "templates"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    slug: Mapped[str] = mapped_column(String(180), unique=True, index=True)
    repo_full_name: Mapped[str] = mapped_column(String(180), index=True)
    repo_url: Mapped[str] = mapped_column(String(300))
    homepage: Mapped[str | None] = mapped_column(String(300), nullable=True)

    title: Mapped[str] = mapped_column(String(240))
    original_name: Mapped[str] = mapped_column(String(180))
    summary: Mapped[str] = mapped_column(Text, default="")
    creative_intent: Mapped[str | None] = mapped_column(Text, nullable=True)
    framework: Mapped[str] = mapped_column(String(32), index=True)

    aspect_ratio: Mapped[str | None] = mapped_column(String(24), nullable=True)
    width: Mapped[int | None] = mapped_column(Integer, nullable=True)
    height: Mapped[int | None] = mapped_column(Integer, nullable=True)
    duration_sec: Mapped[float | None] = mapped_column(Float, nullable=True)
    fps: Mapped[int | None] = mapped_column(Integer, nullable=True)
    language: Mapped[str | None] = mapped_column(String(32), nullable=True)
    license: Mapped[str | None] = mapped_column(String(64), nullable=True)
    stars: Mapped[int] = mapped_column(Integer, default=0)
    default_branch: Mapped[str] = mapped_column(String(64), default="main")

    # JSON 序列化字段，保持与前端 TemplateRecord 完整对齐
    author_json: Mapped[str] = mapped_column(Text, default="{}")
    tech_stack_json: Mapped[str] = mapped_column(Text, default="[]")
    categories_json: Mapped[str] = mapped_column(Text, default="[]")
    style_tags_json: Mapped[str] = mapped_column(Text, default="[]")
    entry_files_json: Mapped[str] = mapped_column(Text, default="[]")
    variables_json: Mapped[str] = mapped_column(Text, default="[]")
    compositions_json: Mapped[str] = mapped_column(Text, default="[]")
    tracks_json: Mapped[str] = mapped_column(Text, default="{}")
    media_json: Mapped[str] = mapped_column(Text, default="{}")
    commands_json: Mapped[str] = mapped_column(Text, default="{}")
    remix_prompt: Mapped[str] = mapped_column(Text, default="")
    summarized_by: Mapped[str] = mapped_column(String(16), default="rule")

    # 后台审核与精选状态
    review_status: Mapped[str] = mapped_column(
        String(24), default="pending", index=True
    )  # pending | published | rejected
    review_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    is_featured: Mapped[bool] = mapped_column(Boolean, default=False, index=True)
    reviewed_by: Mapped[str | None] = mapped_column(String(64), nullable=True)
    reviewed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )

    repo_updated_at: Mapped[str] = mapped_column(String(64), default="")
    ingested_at: Mapped[str] = mapped_column(String(64), default="")
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow
    )


class Favorite(Base):
    __tablename__ = "favorites"
    __table_args__ = (
        UniqueConstraint("user_id", "template_slug", name="uq_user_favorite_slug"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    template_slug: Mapped[str] = mapped_column(String(180), index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class RemixDraft(Base):
    __tablename__ = "remix_drafts"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    template_slug: Mapped[str] = mapped_column(String(180), index=True)
    template_title: Mapped[str] = mapped_column(String(240), default="")
    name: Mapped[str] = mapped_column(String(180))
    config_json: Mapped[str] = mapped_column(Text, default="{}")
    generated_prompt: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow
    )


class CrawlerRule(Base):
    __tablename__ = "crawler_rules"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    rule_type: Mapped[str] = mapped_column(String(24))  # seed_repo | search_query
    value: Mapped[str] = mapped_column(String(300), unique=True)
    enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    auto_publish: Mapped[bool] = mapped_column(Boolean, default=False)
    note: Mapped[str | None] = mapped_column(String(240), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class CrawlJob(Base):
    __tablename__ = "crawl_jobs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    trigger_type: Mapped[str] = mapped_column(String(24))  # single | batch | scheduled
    target: Mapped[str] = mapped_column(String(300))
    status: Mapped[str] = mapped_column(
        String(24), default="queued", index=True
    )  # queued | running | success | partial | failed | cancelled | interrupted
    current_stage: Mapped[str] = mapped_column(String(32), default="queued")
    current_target: Mapped[str | None] = mapped_column(String(300), nullable=True)

    total_found: Mapped[int] = mapped_column(Integer, default=0)
    processed_count: Mapped[int] = mapped_column(Integer, default=0)
    created_count: Mapped[int] = mapped_column(Integer, default=0)
    updated_count: Mapped[int] = mapped_column(Integer, default=0)
    skipped_count: Mapped[int] = mapped_column(Integer, default=0)
    failed_count: Mapped[int] = mapped_column(Integer, default=0)
    progress_percent: Mapped[int] = mapped_column(Integer, default=0)

    auto_publish: Mapped[bool] = mapped_column(Boolean, default=False)
    skip_existing: Mapped[bool] = mapped_column(Boolean, default=True)
    max_limit: Mapped[int] = mapped_column(Integer, default=18)
    schedule_id: Mapped[int | None] = mapped_column(Integer, nullable=True, index=True)

    log_text: Mapped[str] = mapped_column(Text, default="")
    triggered_by: Mapped[str] = mapped_column(String(64), default="system")
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    finished_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )


class CrawlJobLog(Base):
    __tablename__ = "crawl_job_logs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    job_id: Mapped[int] = mapped_column(
        ForeignKey("crawl_jobs.id", ondelete="CASCADE"), index=True
    )
    level: Mapped[str] = mapped_column(String(16), default="INFO")  # INFO | SUCCESS | WARN | ERROR
    stage: Mapped[str] = mapped_column(String(24), default="system")  # discover | fetch | filter | extract | media | save | system
    target: Mapped[str | None] = mapped_column(String(240), nullable=True)
    message: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class CrawlJobItem(Base):
    __tablename__ = "crawl_job_items"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    job_id: Mapped[int] = mapped_column(
        ForeignKey("crawl_jobs.id", ondelete="CASCADE"), index=True
    )
    repo_full_name: Mapped[str] = mapped_column(String(200))
    template_slug: Mapped[str | None] = mapped_column(String(200), nullable=True)
    template_title: Mapped[str | None] = mapped_column(String(240), nullable=True)
    framework: Mapped[str | None] = mapped_column(String(32), nullable=True)
    outcome: Mapped[str] = mapped_column(String(24))  # created | updated | skipped | failed
    review_status: Mapped[str | None] = mapped_column(String(24), nullable=True)
    media_status: Mapped[str | None] = mapped_column(String(32), nullable=True)
    duration_ms: Mapped[int] = mapped_column(Integer, default=0)
    message: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class CrawlerSchedule(Base):
    __tablename__ = "crawler_schedules"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    name: Mapped[str] = mapped_column(String(120))
    enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    interval_minutes: Mapped[int] = mapped_column(Integer, default=360)
    max_limit: Mapped[int] = mapped_column(Integer, default=20)
    auto_publish: Mapped[bool] = mapped_column(Boolean, default=False)
    skip_existing: Mapped[bool] = mapped_column(Boolean, default=True)
    next_run_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    last_run_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    last_job_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow
    )


class CreditLog(Base):
    __tablename__ = "credit_logs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    delta: Mapped[int] = mapped_column(Integer)  # 正数=充值/赠送/退还，负数=生成消耗
    balance_after: Mapped[int] = mapped_column(Integer)
    reason: Mapped[str] = mapped_column(String(200))
    job_id: Mapped[int | None] = mapped_column(Integer, nullable=True, index=True)
    operator: Mapped[str] = mapped_column(String(64), default="system")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class WorkbenchJob(Base):
    __tablename__ = "workbench_jobs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    template_id: Mapped[str] = mapped_column(String(64), index=True)  # popup-quote | data-pulse | tiktok-kinetic
    template_name: Mapped[str] = mapped_column(String(120))
    speed_tier: Mapped[str] = mapped_column(String(24), default="fast")  # fast | svip | turbo
    priority: Mapped[int] = mapped_column(Integer, default=3)  # 1=极速, 2=SVIP, 3=快速
    credits_cost: Mapped[int] = mapped_column(Integer, default=5)
    credits_refunded: Mapped[bool] = mapped_column(Boolean, default=False)

    script_text: Mapped[str] = mapped_column(Text)
    reference_image_url: Mapped[str | None] = mapped_column(String(300), nullable=True)
    accent_color: Mapped[str | None] = mapped_column(String(24), nullable=True)

    status: Mapped[str] = mapped_column(
        String(24), default="queued", index=True
    )  # queued | processing | completed | failed
    stage_label: Mapped[str] = mapped_column(String(120), default="等待分配渲染通道")
    progress_percent: Mapped[int] = mapped_column(Integer, default=0)
    queue_position: Mapped[int] = mapped_column(Integer, default=0)

    # 生成后的结构化可编辑分镜 JSON（在线播放与局部改字的数据源）
    scene_spec_json: Mapped[str | None] = mapped_column(Text, nullable=True)
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)

    # 后台内容管控：normal | featured | hidden
    moderation_status: Mapped[str] = mapped_column(
        String(24), default="normal", index=True
    )
    admin_note: Mapped[str | None] = mapped_column(Text, nullable=True)

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow
    )
