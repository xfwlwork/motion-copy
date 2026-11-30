from __future__ import annotations

from datetime import datetime
from typing import Any, Literal
from pydantic import BaseModel, Field


RoleType = Literal["admin", "editor", "user"]
ReviewStatus = Literal["pending", "published", "rejected"]


class UserPublic(BaseModel):
    id: int
    username: str
    email: str
    role: RoleType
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
    limit: int = Field(default=18, ge=1, le=50)


class CrawlJobOut(BaseModel):
    id: int
    trigger_type: str
    target: str
    status: str
    total_found: int
    created_count: int
    updated_count: int
    failed_count: int
    log_text: str
    triggered_by: str
    started_at: datetime
    finished_at: datetime | None
