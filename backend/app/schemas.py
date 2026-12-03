from __future__ import annotations

from datetime import datetime
from typing import Any, Literal
from pydantic import BaseModel, Field


RoleType = Literal["admin", "editor", "user"]
MembershipTier = Literal["free", "svip"]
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


class AdminCreditAdjustRequest(BaseModel):
    delta: int = Field(ge=-10000, le=10000)
    reason: str = Field(min_length=1, max_length=160)


class CreditLogOut(BaseModel):
    id: int
    user_id: int
    delta: int
    balance_after: int
    reason: str
    job_id: int | None
    operator: str
    created_at: datetime


class WorkbenchUploadRequest(BaseModel):
    filename: str = Field(min_length=1, max_length=180)
    data_url: str = Field(min_length=20)


VideoResolution = Literal["480p", "720p", "1080p"]


class WorkbenchJobCreate(BaseModel):
    template_id: WorkbenchTemplateId
    speed_tier: SpeedTier = "fast"
    script_text: str = Field(min_length=2, max_length=4000)
    reference_image_url: str | None = None
    accent_color: str | None = None
    resolution: VideoResolution = "720p"
    target_duration: int | None = Field(default=None, ge=6, le=60)


class WorkbenchSpecPatch(BaseModel):
    scene_spec: dict[str, Any]


class WorkbenchAiScriptRequest(BaseModel):
    topic: str = Field(min_length=2, max_length=1000)
    template_id: WorkbenchTemplateId | None = None
    auto_recommend_template: bool = True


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
