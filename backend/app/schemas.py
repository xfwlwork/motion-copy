from __future__ import annotations

from datetime import datetime
from typing import Any, Literal
from pydantic import BaseModel, Field


RoleType = Literal["admin", "editor", "user"]
MembershipTier = Literal["free", "pro", "svip"]
SpeedTier = Literal["fast", "svip", "turbo"]
ReviewStatus = Literal["pending", "published", "rejected"]
WorkbenchTemplateId = Literal[
    "popup-quote",
    "data-pulse",
    "tiktok-kinetic",
    "split-comparison",
    "story-timeline",
    "audiogram-wave",
    "pixel-dialogue",
]


class UserPublic(BaseModel):
    id: int
    username: str
    email: str
    role: RoleType
    membership_tier: MembershipTier
    membership_expires_at: datetime | None = None
    credits: int
    permissions: list[str]
    is_active: bool
    theme_preset: str
    accent_color: str | None = None
    default_ai_tool: str
    created_at: datetime
    last_login_at: datetime | None = None


class RegisterRequest(BaseModel):
    username: str = Field(min_length=2, max_length=48)
    email: str = Field(min_length=5, max_length=120)
    password: str = Field(min_length=6, max_length=128)


class LoginRequest(BaseModel):
    account: str = Field(min_length=2, max_length=120)  # 支持用户名或邮箱
    password: str = Field(min_length=1, max_length=128)


class AuthResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserPublic


class PreferencesUpdate(BaseModel):
    theme_preset: str | None = None
    accent_color: str | None = None
    default_ai_tool: str | None = None


class AdminUserUpdate(BaseModel):
    role: RoleType | None = None
    is_active: bool | None = None
    membership_tier: MembershipTier | None = None
    # 0 表示永久会员，>0 表示设置/延长天数，None 表示维持当前到期时间（降为 free 自动清空）
    membership_duration_days: int | None = Field(default=None, ge=0, le=3650)


class AdminCreditAdjustRequest(BaseModel):
    delta: int = Field(ge=-100000, le=100000)
    reason: str = Field(min_length=1, max_length=160)


class CreditLogOut(BaseModel):
    id: int
    user_id: int
    delta: int
    balance_after: int
    biz_type: str = "system"
    reason: str
    job_id: int | None
    operator: str
    created_at: datetime


class WorkbenchUploadRequest(BaseModel):
    filename: str = Field(min_length=1, max_length=180)
    data_url: str = Field(min_length=20)


VideoResolution = Literal["480p", "720p", "1080p"]
DirectorAspectRatio = Literal["16:9", "9:16", "1:1"]


class WorkbenchJobCreate(BaseModel):
    template_id: WorkbenchTemplateId
    speed_tier: SpeedTier = "fast"
    script_text: str = Field(min_length=2, max_length=4000)
    reference_image_url: str | None = None
    accent_color: str | None = None
    resolution: VideoResolution = "720p"
    target_duration: int | None = Field(default=None, ge=6, le=60)
    model_id: int | None = None


class DirectorJobCreate(BaseModel):
    motion_style_id: str = Field(default="3d-cyber-city", min_length=2, max_length=64)
    speed_tier: SpeedTier = "fast"
    script_text: str = Field(min_length=2, max_length=4000)
    accent_color: str | None = None
    aspect_ratio: DirectorAspectRatio = "16:9"
    resolution: VideoResolution = "720p"
    target_duration: int | None = Field(default=None, ge=6, le=60)
    model_id: int | None = None


class DirectorShotOverridesPatch(BaseModel):
    overrides: dict[str, str | int | float | bool] = Field(default_factory=dict)
    duration_sec: float | None = Field(default=None, ge=1.0, le=15.0)
    title: str | None = Field(default=None, min_length=1, max_length=60)


class DirectorShotRegenerateRequest(BaseModel):
    instruction: str = Field(min_length=1, max_length=1000)
    keep_slots: bool = True
    model_id: int | None = None


class WorkbenchSpecPatch(BaseModel):
    scene_spec: dict[str, Any]


class WorkbenchAiScriptRequest(BaseModel):
    topic: str = Field(min_length=2, max_length=1000)
    template_id: WorkbenchTemplateId | None = None
    auto_recommend_template: bool = True
    model_id: int | None = None


class WorkbenchAiScriptOut(BaseModel):
    script_text: str
    recommended_template_id: WorkbenchTemplateId
    recommended_accent: str
    reason: str
    generated_by: Literal["llm", "rule"]
    llm_model: str | None = None


class WorkbenchJobOut(BaseModel):
    id: int
    user_id: int
    template_id: str
    template_name: str
    speed_tier: SpeedTier
    priority: int
    credits_cost: int
    credits_refunded: bool
    script_text: str
    reference_image_url: str | None
    accent_color: str | None
    status: str
    stage_label: str
    progress_percent: int
    queue_position: int
    has_spec: bool = False
    scene_spec: dict[str, Any] | None = None
    error_message: str | None = None
    created_at: datetime
    started_at: datetime | None = None
    finished_at: datetime | None = None
    updated_at: datetime


class WorkbenchJobListOut(BaseModel):
    total: int
    page: int
    page_size: int
    total_pages: int
    active_count: int
    items: list[WorkbenchJobOut]


class AdminTemplateUpdate(BaseModel):
    title: str | None = None
    summary: str | None = None
    creative_intent: str | None = None
    categories: list[str] | None = None
    style_tags: list[str] | None = None
    review_status: ReviewStatus | None = None
    review_note: str | None = None
    is_featured: bool | None = None


class RemixDraftCreate(BaseModel):
    template_slug: str
    template_title: str
    name: str = Field(min_length=1, max_length=160)
    config: dict[str, Any]
    generated_prompt: str


class RemixDraftOut(BaseModel):
    id: int
    template_slug: str
    template_title: str
    name: str
    config: dict[str, Any]
    generated_prompt: str
    created_at: datetime
    updated_at: datetime


class CrawlerRuleCreate(BaseModel):
    rule_type: Literal["seed_repo", "search_query"]
    value: str = Field(min_length=2, max_length=280)
    enabled: bool = True
    auto_publish: bool = False
    note: str | None = None


class CrawlerRuleUpdate(BaseModel):
    enabled: bool | None = None
    auto_publish: bool | None = None
    note: str | None = None


class CrawlerRuleOut(BaseModel):
    id: int
    rule_type: str
    value: str
    enabled: bool
    auto_publish: bool
    note: str | None
    created_at: datetime


class CrawlRunRequest(BaseModel):
    mode: Literal["single", "batch"] = "single"
    repo_url: str | None = None
    auto_publish: bool = False
    skip_existing: bool = True
    limit: int = Field(default=18, ge=1, le=50)


class CrawlJobLogOut(BaseModel):
    id: int
    job_id: int
    level: str
    stage: str
    target: str | None
    message: str
    created_at: datetime


class CrawlJobItemOut(BaseModel):
    id: int
    job_id: int
    repo_full_name: str
    template_slug: str | None
    template_title: str | None
    framework: str | None
    outcome: str
    review_status: str | None
    media_status: str | None
    duration_ms: int
    message: str
    created_at: datetime


class CrawlJobOut(BaseModel):
    id: int
    trigger_type: str
    target: str
    status: str
    current_stage: str
    current_target: str | None
    total_found: int
    processed_count: int
    created_count: int
    updated_count: int
    skipped_count: int
    failed_count: int
    progress_percent: int
    auto_publish: bool
    skip_existing: bool
    max_limit: int
    schedule_id: int | None
    log_text: str
    triggered_by: str
    started_at: datetime
    finished_at: datetime | None


class CrawlJobDetailOut(CrawlJobOut):
    logs: list[CrawlJobLogOut] = []
    items: list[CrawlJobItemOut] = []


class CrawlerScheduleCreate(BaseModel):
    name: str = Field(min_length=2, max_length=100)
    enabled: bool = True
    interval_minutes: int = Field(default=360, ge=5, le=10080)
    max_limit: int = Field(default=20, ge=1, le=50)
    auto_publish: bool = False
    skip_existing: bool = True


class CrawlerScheduleUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=100)
    enabled: bool | None = None
    interval_minutes: int | None = Field(default=None, ge=5, le=10080)
    max_limit: int | None = Field(default=None, ge=1, le=50)
    auto_publish: bool | None = None
    skip_existing: bool | None = None


class CrawlerScheduleOut(BaseModel):
    id: int
    name: str
    enabled: bool
    interval_minutes: int
    max_limit: int
    auto_publish: bool
    skip_existing: bool
    next_run_at: datetime | None
    last_run_at: datetime | None
    last_job_id: int | None
    created_at: datetime
    updated_at: datetime


class AdminWorkUpdate(BaseModel):
    moderation_status: Literal["normal", "featured", "hidden"] | None = None
    admin_note: str | None = Field(default=None, max_length=300)


class AdminWorkRefundRequest(BaseModel):
    reason: str = Field(default="管理员后台作品退积分", min_length=1, max_length=200)


class LlmModelCreate(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    provider_label: str = Field(default="OpenAI 兼容", max_length=60)
    base_url: str = Field(min_length=4, max_length=300)
    api_key: str = Field(default="", max_length=500)
    model_id: str = Field(min_length=1, max_length=120)
    min_membership_tier: MembershipTier = "free"
    is_enabled: bool = True
    is_default: bool = False
    sort_order: int = Field(default=100, ge=0, le=9999)
    timeout_seconds: int = Field(default=25, ge=5, le=120)
    description: str = Field(default="", max_length=240)


class LlmModelUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=80)
    provider_label: str | None = Field(default=None, max_length=60)
    base_url: str | None = Field(default=None, min_length=4, max_length=300)
    api_key: str | None = Field(default=None, max_length=500)
    model_id: str | None = Field(default=None, min_length=1, max_length=120)
    min_membership_tier: MembershipTier | None = None
    is_enabled: bool | None = None
    is_default: bool | None = None
    sort_order: int | None = Field(default=None, ge=0, le=9999)
    timeout_seconds: int | None = Field(default=None, ge=5, le=120)
    description: str | None = Field(default=None, max_length=240)


class LlmModelOut(BaseModel):
    id: int
    name: str
    provider_label: str
    base_url: str
    has_api_key: bool
    api_key_masked: str
    model_id: str
    min_membership_tier: MembershipTier
    is_enabled: bool
    is_default: bool
    sort_order: int
    timeout_seconds: int
    description: str
    last_test_status: str
    last_test_latency_ms: int | None = None
    last_test_message: str | None = None
    last_tested_at: datetime | None = None
    created_at: datetime
    updated_at: datetime


class LlmModelTestRequest(BaseModel):
    model_config_id: int | None = None
    base_url: str | None = Field(default=None, max_length=300)
    api_key: str | None = Field(default=None, max_length=500)
    model_id: str | None = Field(default=None, max_length=120)
    timeout_seconds: int = Field(default=20, ge=5, le=120)


class LlmModelTestOut(BaseModel):
    ok: bool
    latency_ms: int
    model_id: str
    reply_preview: str | None = None
    error: str | None = None


class AiPromptOut(BaseModel):
    key: str
    name: str
    description: str
    system_prompt: str
    default_prompt: str
    is_customized: bool
    updated_by: str | None = None
    updated_at: datetime | None = None


class AiPromptUpdate(BaseModel):
    system_prompt: str | None = Field(default=None, max_length=8000)
    reset_to_default: bool = False


class AiPromptTestRequest(BaseModel):
    key: Literal["script_writer", "scene_storyboard"]
    system_prompt: str = Field(min_length=10, max_length=8000)
    topic: str = Field(min_length=2, max_length=2000)
    template_id: WorkbenchTemplateId = "popup-quote"
    model_config_id: int | None = None
    auto_recommend_template: bool = True


class AiPromptTestOut(BaseModel):
    ok: bool
    latency_ms: int
    generated_by: Literal["llm", "rule"]
    model_name: str | None = None
    script_text: str | None = None
    recommended_template_id: str | None = None
    recommended_accent: str | None = None
    reason: str | None = None
    scenes: list[dict[str, Any]] | None = None
    total_duration_sec: float | None = None
    error: str | None = None


# ============== V1.8 会员、积分与 Bitmap 签到 Schema ============== #


class StreakMilestone(BaseModel):
    days: int = Field(ge=2, le=31)
    bonus: int = Field(ge=1, le=10000)


class PointsRuleConfigOut(BaseModel):
    register_bonus_credits: int
    daily_checkin_base_credits: int
    pro_checkin_multiplier: float
    svip_checkin_multiplier: float
    streak_milestones: list[StreakMilestone]
    makeup_cost_credits: int
    free_monthly_makeup_quota: int
    pro_monthly_makeup_quota: int
    svip_monthly_makeup_quota: int
    updated_by: str | None = None
    updated_at: datetime | None = None


class PointsRuleConfigUpdate(BaseModel):
    register_bonus_credits: int | None = Field(default=None, ge=0, le=10000)
    daily_checkin_base_credits: int | None = Field(default=None, ge=1, le=1000)
    pro_checkin_multiplier: float | None = Field(default=None, ge=1.0, le=10.0)
    svip_checkin_multiplier: float | None = Field(default=None, ge=1.0, le=10.0)
    streak_milestones: list[StreakMilestone] | None = None
    makeup_cost_credits: int | None = Field(default=None, ge=0, le=1000)
    free_monthly_makeup_quota: int | None = Field(default=None, ge=0, le=31)
    pro_monthly_makeup_quota: int | None = Field(default=None, ge=0, le=31)
    svip_monthly_makeup_quota: int | None = Field(default=None, ge=0, le=31)


class CheckinCalendarOut(BaseModel):
    month: str  # YYYY-MM
    today: str  # YYYY-MM-DD
    timezone: str
    days_in_month: int
    checked_days: list[int]
    makeup_days: list[int]
    checked_today: bool
    current_streak: int
    month_total_days: int
    expected_today_credits: int
    base_credits: int
    tier_multiplier: float
    next_milestone: StreakMilestone | None = None
    milestones: list[StreakMilestone]
    makeup_cost_credits: int
    monthly_free_makeup_quota: int
    monthly_free_makeup_used: int
    monthly_free_makeup_remaining: int
    redis_mode: str


class CheckinActionOut(BaseModel):
    ok: bool
    already_checked: bool = False
    checkin_date: str
    is_makeup: bool = False
    base_credits: int
    bonus_credits: int
    makeup_cost: int = 0
    net_credits: int
    streak_days: int
    milestone_triggered: StreakMilestone | None = None
    balance_after: int
    calendar: CheckinCalendarOut


class CheckinMakeupRequest(BaseModel):
    date: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")


class MembershipPlanCreate(BaseModel):
    code: str = Field(min_length=2, max_length=48)
    name: str = Field(min_length=2, max_length=80)
    plan_type: Literal["membership", "credit_pack"] = "membership"
    target_tier: MembershipTier = "pro"
    duration_days: int = Field(default=30, ge=0, le=3650)
    bonus_credits: int = Field(default=0, ge=0, le=100000)
    price_cents: int = Field(default=0, ge=0, le=100_000_000)
    badge: str | None = Field(default=None, max_length=40)
    description: str = Field(default="", max_length=300)
    features: list[str] = Field(default_factory=list)
    is_enabled: bool = True
    sort_order: int = Field(default=100, ge=0, le=9999)


class MembershipPlanUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=80)
    plan_type: Literal["membership", "credit_pack"] | None = None
    target_tier: MembershipTier | None = None
    duration_days: int | None = Field(default=None, ge=0, le=3650)
    bonus_credits: int | None = Field(default=None, ge=0, le=100000)
    price_cents: int | None = Field(default=None, ge=0, le=100_000_000)
    badge: str | None = Field(default=None, max_length=40)
    description: str | None = Field(default=None, max_length=300)
    features: list[str] | None = None
    is_enabled: bool | None = None
    sort_order: int | None = Field(default=None, ge=0, le=9999)


class MembershipPlanOut(BaseModel):
    id: int
    code: str
    name: str
    plan_type: str
    target_tier: MembershipTier
    duration_days: int
    bonus_credits: int
    price_cents: int
    badge: str | None = None
    description: str
    features: list[str]
    is_enabled: bool
    sort_order: int
    created_at: datetime
    updated_at: datetime


class RedemptionCodeBatchCreate(BaseModel):
    reward_type: Literal["credits", "membership", "bundle"] = "credits"
    credits_amount: int = Field(default=0, ge=0, le=100000)
    membership_tier: Literal["pro", "svip"] | None = None
    membership_days: int = Field(default=0, ge=0, le=3650)
    count: int = Field(default=5, ge=1, le=100)
    prefix: str = Field(default="MC", min_length=1, max_length=12)
    expires_in_days: int | None = Field(default=90, ge=1, le=3650)
    note: str | None = Field(default=None, max_length=240)


class RedemptionCodeOut(BaseModel):
    id: int
    code: str
    batch_no: str
    reward_type: str
    credits_amount: int
    membership_tier: str | None = None
    membership_days: int
    max_uses: int
    used_count: int
    status: str
    expires_at: datetime | None = None
    created_by: str
    used_by_user_id: int | None = None
    used_by_username: str | None = None
    used_at: datetime | None = None
    note: str | None = None
    created_at: datetime


class RedeemCodeRequest(BaseModel):
    code: str = Field(min_length=4, max_length=64)


class MembershipOrderCreate(BaseModel):
    plan_id: int
    payment_provider: Literal["reserved", "alipay", "wechat", "stripe"] = "reserved"
    remark: str | None = Field(default=None, max_length=200)


class MembershipOrderOut(BaseModel):
    id: int
    order_no: str
    user_id: int
    username: str | None = None
    plan_id: int | None = None
    plan_name: str
    source: str
    payment_provider: str | None = None
    external_trade_no: str | None = None
    status: str
    target_tier: str | None = None
    duration_days: int
    credits_delta: int
    amount_cents: int
    expires_after: datetime | None = None
    redemption_code: str | None = None
    remark: str | None = None
    paid_at: datetime | None = None
    completed_at: datetime | None = None
    created_at: datetime
    updated_at: datetime


class AdminOrderFulfillRequest(BaseModel):
    external_trade_no: str | None = Field(default=None, max_length=120)
    remark: str | None = Field(default=None, max_length=240)
