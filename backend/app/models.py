from __future__ import annotations

from datetime import datetime, timezone
from sqlalchemy import (
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Index,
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
    __table_args__ = (
        Index("ix_users_role_active", "role", "is_active"),
        Index("ix_users_created_at", "created_at"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    username: Mapped[str] = mapped_column(String(64), unique=True)
    email: Mapped[str] = mapped_column(String(128), unique=True)
    password_hash: Mapped[str] = mapped_column(String(256))
    role: Mapped[str] = mapped_column(String(24), default="user", index=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    membership_tier: Mapped[str] = mapped_column(String(24), default="free", index=True)  # free | pro | svip
    membership_expires_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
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
    __table_args__ = (
        Index("ix_tpl_status_fw", "review_status", "framework"),
        Index("ix_tpl_status_featured_stars", "review_status", "is_featured", "stars"),
        Index("ix_tpl_status_updated", "review_status", "updated_at"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    slug: Mapped[str] = mapped_column(String(180), unique=True)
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
        Index("ix_fav_user_created", "user_id", "created_at"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    template_slug: Mapped[str] = mapped_column(String(180), index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class RemixDraft(Base):
    __tablename__ = "remix_drafts"
    __table_args__ = (
        Index("ix_draft_user_updated", "user_id", "updated_at"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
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

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    rule_type: Mapped[str] = mapped_column(String(24))  # seed_repo | search_query
    value: Mapped[str] = mapped_column(String(300), unique=True)
    enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    auto_publish: Mapped[bool] = mapped_column(Boolean, default=False)
    note: Mapped[str | None] = mapped_column(String(240), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class CrawlJob(Base):
    __tablename__ = "crawl_jobs"
    __table_args__ = (
        Index("ix_cjob_status_started", "status", "started_at"),
        Index("ix_cjob_started", "started_at"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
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
    __table_args__ = (
        Index("ix_cjlog_job_id_id", "job_id", "id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    job_id: Mapped[int] = mapped_column(
        ForeignKey("crawl_jobs.id", ondelete="CASCADE")
    )
    level: Mapped[str] = mapped_column(String(16), default="INFO")  # INFO | SUCCESS | WARN | ERROR
    stage: Mapped[str] = mapped_column(String(24), default="system")  # discover | fetch | filter | extract | media | save | system
    target: Mapped[str | None] = mapped_column(String(240), nullable=True)
    message: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class CrawlJobItem(Base):
    __tablename__ = "crawl_job_items"
    __table_args__ = (
        Index("ix_cjitem_job_id_id", "job_id", "id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    job_id: Mapped[int] = mapped_column(
        ForeignKey("crawl_jobs.id", ondelete="CASCADE")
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

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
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
    __table_args__ = (
        Index("ix_credit_user_created", "user_id", "created_at"),
        Index("ix_credit_biz_created", "biz_type", "created_at"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    delta: Mapped[int] = mapped_column(Integer)  # 正数=签到/充值/兑换/退还，负数=生成消耗/补签消耗
    balance_after: Mapped[int] = mapped_column(Integer)
    biz_type: Mapped[str] = mapped_column(String(32), default="system", index=True)
    reason: Mapped[str] = mapped_column(String(200))
    job_id: Mapped[int | None] = mapped_column(Integer, nullable=True, index=True)
    idempotency_key: Mapped[str | None] = mapped_column(
        String(120), unique=True, nullable=True
    )
    meta_json: Mapped[str | None] = mapped_column(Text, nullable=True)
    operator: Mapped[str] = mapped_column(String(64), default="system")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class UserCheckin(Base):
    """每日签到与补签事实表（配合 Redis Bitmap 提速与断电自愈）"""

    __tablename__ = "user_checkins"
    __table_args__ = (
        UniqueConstraint("user_id", "checkin_date", name="uq_user_checkin_date"),
        Index("ix_checkin_user_month", "user_id", "checkin_month"),
        Index("ix_checkin_date", "checkin_date"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    checkin_date: Mapped[str] = mapped_column(String(10))  # YYYY-MM-DD（业务时区）
    checkin_month: Mapped[str] = mapped_column(String(6))  # YYYYMM
    is_makeup: Mapped[bool] = mapped_column(Boolean, default=False)
    base_credits: Mapped[int] = mapped_column(Integer, default=0)
    bonus_credits: Mapped[int] = mapped_column(Integer, default=0)
    makeup_cost: Mapped[int] = mapped_column(Integer, default=0)
    streak_days: Mapped[int] = mapped_column(Integer, default=1)
    membership_tier_snapshot: Mapped[str] = mapped_column(String(24), default="free")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class PointsRuleConfig(Base):
    """会员与积分签到运营规则配置（单行 key='default'）"""

    __tablename__ = "points_rule_configs"

    key: Mapped[str] = mapped_column(String(32), primary_key=True, default="default")
    register_bonus_credits: Mapped[int] = mapped_column(Integer, default=50)
    daily_checkin_base_credits: Mapped[int] = mapped_column(Integer, default=10)
    pro_checkin_multiplier: Mapped[float] = mapped_column(Float, default=1.5)
    svip_checkin_multiplier: Mapped[float] = mapped_column(Float, default=2.0)
    streak_milestones_json: Mapped[str] = mapped_column(
        Text,
        default='[{"days":3,"bonus":10},{"days":7,"bonus":30},{"days":15,"bonus":60},{"days":30,"bonus":150}]',
    )
    makeup_cost_credits: Mapped[int] = mapped_column(Integer, default=15)
    free_monthly_makeup_quota: Mapped[int] = mapped_column(Integer, default=0)
    pro_monthly_makeup_quota: Mapped[int] = mapped_column(Integer, default=2)
    svip_monthly_makeup_quota: Mapped[int] = mapped_column(Integer, default=5)
    updated_by: Mapped[str] = mapped_column(String(64), default="system")
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow
    )


class MembershipPlan(Base):
    """会员套餐与积分加油包配置表"""

    __tablename__ = "membership_plans"
    __table_args__ = (
        Index("ix_plan_enabled_order", "is_enabled", "sort_order", "id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    code: Mapped[str] = mapped_column(String(48), unique=True)
    name: Mapped[str] = mapped_column(String(80))
    plan_type: Mapped[str] = mapped_column(String(24), default="membership")  # membership | credit_pack
    target_tier: Mapped[str] = mapped_column(String(24), default="pro")  # free | pro | svip
    duration_days: Mapped[int] = mapped_column(Integer, default=30)
    bonus_credits: Mapped[int] = mapped_column(Integer, default=0)
    price_cents: Mapped[int] = mapped_column(Integer, default=0)
    badge: Mapped[str | None] = mapped_column(String(40), nullable=True)
    description: Mapped[str] = mapped_column(String(300), default="")
    features_json: Mapped[str] = mapped_column(Text, default="[]")
    is_enabled: Mapped[bool] = mapped_column(Boolean, default=True, index=True)
    sort_order: Mapped[int] = mapped_column(Integer, default=100)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow
    )


class RedemptionCode(Base):
    """兑换码 / 卡密表（支持积分卡、Pro/SVIP 时长卡与组合卡）"""

    __tablename__ = "redemption_codes"
    __table_args__ = (
        Index("ix_redeem_status_created", "status", "created_at"),
        Index("ix_redeem_batch", "batch_no"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    code: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    batch_no: Mapped[str] = mapped_column(String(48), default="")
    reward_type: Mapped[str] = mapped_column(String(24), default="credits")  # credits | membership | bundle
    credits_amount: Mapped[int] = mapped_column(Integer, default=0)
    membership_tier: Mapped[str | None] = mapped_column(String(24), nullable=True)  # pro | svip
    membership_days: Mapped[int] = mapped_column(Integer, default=0)
    max_uses: Mapped[int] = mapped_column(Integer, default=1)
    used_count: Mapped[int] = mapped_column(Integer, default=0)
    status: Mapped[str] = mapped_column(String(24), default="active", index=True)  # active | used | disabled
    expires_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    created_by: Mapped[str] = mapped_column(String(64), default="system")
    used_by_user_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    used_by_username: Mapped[str | None] = mapped_column(String(64), nullable=True)
    used_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    note: Mapped[str | None] = mapped_column(String(240), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class MembershipOrder(Base):
    """会员与积分订单表（完整状态机，预留第三方支付网关回调对接）"""

    __tablename__ = "membership_orders"
    __table_args__ = (
        Index("ix_order_user_created", "user_id", "created_at"),
        Index("ix_order_status_created", "status", "created_at"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    order_no: Mapped[str] = mapped_column(String(48), unique=True, index=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    plan_id: Mapped[int | None] = mapped_column(
        ForeignKey("membership_plans.id", ondelete="SET NULL"), nullable=True
    )
    plan_name: Mapped[str] = mapped_column(String(100), default="")
    source: Mapped[str] = mapped_column(
        String(24), default="payment"
    )  # payment | redeem_code | admin_grant
    payment_provider: Mapped[str | None] = mapped_column(
        String(32), nullable=True
    )  # reserved | alipay | wechat | stripe | manual
    external_trade_no: Mapped[str | None] = mapped_column(String(120), nullable=True)
    status: Mapped[str] = mapped_column(
        String(24), default="pending", index=True
    )  # pending | paid | completed | cancelled | refunded
    target_tier: Mapped[str | None] = mapped_column(String(24), nullable=True)
    duration_days: Mapped[int] = mapped_column(Integer, default=0)
    credits_delta: Mapped[int] = mapped_column(Integer, default=0)
    amount_cents: Mapped[int] = mapped_column(Integer, default=0)
    expires_after: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    redemption_code: Mapped[str | None] = mapped_column(String(64), nullable=True)
    remark: Mapped[str | None] = mapped_column(String(240), nullable=True)
    paid_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    completed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow
    )


class WorkbenchJob(Base):
    __tablename__ = "workbench_jobs"
    __table_args__ = (
        Index("ix_wb_user_status", "user_id", "status"),
        Index("ix_wb_user_created", "user_id", "created_at", "id"),
        Index("ix_wb_status_prio_id", "status", "priority", "id"),
        Index("ix_wb_created_id", "created_at", "id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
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
    resolution: Mapped[str | None] = mapped_column(String(16), nullable=True)
    target_duration: Mapped[int | None] = mapped_column(Integer, nullable=True)
    model_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    membership_tier: Mapped[str] = mapped_column(String(24), default="free")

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


class LlmModelConfig(Base):
    """后台可配置的多模型 OpenAI 兼容接入表（支持用户等级限制与在线测试状态记录）"""

    __tablename__ = "llm_model_configs"
    __table_args__ = (
        Index("ix_llm_enabled_order", "is_enabled", "is_default", "sort_order", "id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(80))
    provider_label: Mapped[str] = mapped_column(String(60), default="OpenAI 兼容")
    base_url: Mapped[str] = mapped_column(String(300))
    api_key: Mapped[str] = mapped_column(Text, default="")
    model_id: Mapped[str] = mapped_column(String(120))
    min_membership_tier: Mapped[str] = mapped_column(
        String(24), default="free", index=True
    )  # free | pro | svip
    is_enabled: Mapped[bool] = mapped_column(Boolean, default=True, index=True)
    is_default: Mapped[bool] = mapped_column(Boolean, default=False, index=True)
    sort_order: Mapped[int] = mapped_column(Integer, default=100)
    timeout_seconds: Mapped[int] = mapped_column(Integer, default=25)
    description: Mapped[str] = mapped_column(String(240), default="")

    last_test_status: Mapped[str] = mapped_column(
        String(24), default="untested"
    )  # untested | ok | error
    last_test_latency_ms: Mapped[int | None] = mapped_column(Integer, nullable=True)
    last_test_message: Mapped[str | None] = mapped_column(String(240), nullable=True)
    last_tested_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow
    )


class AiPromptConfig(Base):
    """系统提示词配置表（前端口播生成 / 工作台智能拆镜等）"""

    __tablename__ = "ai_prompt_configs"

    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    name: Mapped[str] = mapped_column(String(100))
    description: Mapped[str] = mapped_column(String(300), default="")
    system_prompt: Mapped[str] = mapped_column(Text)
    updated_by: Mapped[str] = mapped_column(String(64), default="system")
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow
    )
