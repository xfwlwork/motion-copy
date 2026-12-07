from __future__ import annotations

from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import or_
from sqlalchemy.orm import Session

from ..auth import (
    create_access_token,
    get_current_user,
    hash_password,
    serialize_user,
    verify_password,
)
from ..config import settings
from ..database import get_db
from ..models import CreditLog, User
from ..schemas import (
    AuthResponse,
    LoginRequest,
    PreferencesUpdate,
    RegisterRequest,
    UserPublic,
)
from ..services.credit_service import get_points_rules, resolve_effective_membership

router = APIRouter(prefix="/auth", tags=["auth"])


@router.get("/bootstrap-status")
def get_bootstrap_status(db: Session = Depends(get_db)):
    """检测系统是否已有管理员账号（首号注册时自动赋予 admin 角色，零硬编码密码）"""
    has_admin = db.query(User).filter(User.role == "admin").first() is not None
    user_count = db.query(User).count()
    return {"hasAdmin": has_admin, "userCount": user_count}


@router.post("/register", response_model=AuthResponse, status_code=status.HTTP_201_CREATED)
def register(payload: RegisterRequest, db: Session = Depends(get_db)):
    username = payload.username.strip()
    email = payload.email.strip().lower()

    exists = (
        db.query(User)
        .filter(or_(User.username == username, User.email == email))
        .first()
    )
    if exists:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="用户名或邮箱已被占用",
        )

    # 系统尚无任何管理员且允许公网首号初始化时，首个注册用户自动成为超级管理员；
    # 公网生产部署建议设置 ALLOW_PUBLIC_ADMIN_BOOTSTRAP=false 并配合 SEED_ADMIN_PASSWORD 初始化管理员。
    has_admin = db.query(User).filter(User.role == "admin").first() is not None
    role = (
        "admin"
        if (not has_admin and settings.ALLOW_PUBLIC_ADMIN_BOOTSTRAP)
        else "user"
    )
    init_tier = "svip" if role == "admin" else "free"
    rules = get_points_rules(db)
    init_credits = 500 if role == "admin" else int(rules.get("register_bonus_credits", 50))

    user = User(
        username=username,
        email=email,
        password_hash=hash_password(payload.password),
        role=role,
        membership_tier=init_tier,
        credits=init_credits,
        is_active=True,
        last_login_at=datetime.now(timezone.utc),
    )
    db.add(user)
    db.flush()
    if init_credits > 0:
        db.add(
            CreditLog(
                user_id=user.id,
                delta=init_credits,
                balance_after=init_credits,
                biz_type="register_bonus",
                reason="新账号注册初始赠送积分",
                operator="system",
            )
        )
    db.commit()
    db.refresh(user)

    token = create_access_token(user)
    return AuthResponse(access_token=token, user=serialize_user(user))


@router.post("/login", response_model=AuthResponse)
def login(payload: LoginRequest, db: Session = Depends(get_db)):
    account = payload.account.strip()
    user = (
        db.query(User)
        .filter(or_(User.username == account, User.email == account.lower()))
        .first()
    )
    if not user or not verify_password(payload.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="账号或密码错误",
        )
    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="该账号已被管理员停用",
        )

    resolve_effective_membership(db, user, auto_persist=False)
    user.last_login_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(user)

    token = create_access_token(user)
    return AuthResponse(access_token=token, user=serialize_user(user))


@router.get("/me", response_model=UserPublic)
def get_me(user: User = Depends(get_current_user)):
    return serialize_user(user)


@router.patch("/preferences", response_model=UserPublic)
def update_preferences(
    payload: PreferencesUpdate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if payload.theme_preset is not None:
        user.theme_preset = payload.theme_preset
    if payload.accent_color is not None:
        user.accent_color = payload.accent_color or None
    if payload.default_ai_tool is not None:
        user.default_ai_tool = payload.default_ai_tool
    db.commit()
    db.refresh(user)
    return serialize_user(user)
