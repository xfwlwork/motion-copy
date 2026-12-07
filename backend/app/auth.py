from __future__ import annotations

import hashlib
import hmac
import secrets
from datetime import datetime, timedelta, timezone
from typing import Callable

import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from .config import settings
from .database import get_db
from .models import User
from .schemas import UserPublic
from .services.credit_service import ensure_utc, normalize_tier, resolve_effective_membership

ROLE_PERMISSIONS: dict[str, list[str]] = {
    "admin": [
        "templates:review",
        "templates:edit",
        "works:manage",
        "users:manage",
        "crawler:manage",
        "ai:manage",
    ],
    "editor": [
        "templates:review",
        "templates:edit",
        "works:manage",
        "crawler:manage",
    ],
    "user": [],
}

bearer_scheme = HTTPBearer(auto_error=False)


def get_permissions_for_role(role: str) -> list[str]:
    return ROLE_PERMISSIONS.get(role, [])


def hash_password(password: str) -> str:
    salt = secrets.token_hex(16)
    iterations = 200_000
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), iterations)
    return f"pbkdf2_sha256${iterations}${salt}${dk.hex()}"


def verify_password(password: str, stored_hash: str) -> bool:
    try:
        algo, iter_str, salt, expected_hex = stored_hash.split("$", 3)
        if algo != "pbkdf2_sha256":
            return False
        dk = hashlib.pbkdf2_hmac(
            "sha256", password.encode("utf-8"), salt.encode("utf-8"), int(iter_str)
        )
        return hmac.compare_digest(dk.hex(), expected_hex)
    except Exception:
        return False


def create_access_token(user: User) -> str:
    now = datetime.now(timezone.utc)
    payload = {
        "sub": str(user.id),
        "username": user.username,
        "role": user.role,
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(hours=settings.JWT_EXPIRE_HOURS)).timestamp()),
    }
    return jwt.encode(payload, settings.JWT_SECRET, algorithm=settings.JWT_ALGORITHM)


def serialize_user(user: User) -> UserPublic:
    tier = normalize_tier(getattr(user, "membership_tier", "free"))
    expires_at = ensure_utc(getattr(user, "membership_expires_at", None))
    return UserPublic(
        id=user.id,
        username=user.username,
        email=user.email,
        role=user.role,  # type: ignore[arg-type]
        membership_tier=tier,  # type: ignore[arg-type]
        membership_expires_at=expires_at,
        credits=int(getattr(user, "credits", 0) or 0),
        permissions=get_permissions_for_role(user.role),
        is_active=user.is_active,
        theme_preset=user.theme_preset,
        accent_color=user.accent_color,
        default_ai_tool=user.default_ai_tool,
        created_at=user.created_at,
        last_login_at=user.last_login_at,
    )


def get_optional_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> User | None:
    if not credentials:
        return None
    try:
        payload = jwt.decode(
            credentials.credentials,
            settings.JWT_SECRET,
            algorithms=[settings.JWT_ALGORITHM],
        )
        user_id = int(payload.get("sub", "0"))
    except Exception:
        return None

    user = db.query(User).filter(User.id == user_id).first()
    if not user or not user.is_active:
        return None
    resolve_effective_membership(db, user, auto_persist=True)
    return user


def get_current_user(user: User | None = Depends(get_optional_user)) -> User:
    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="请先登录后再执行此操作",
        )
    return user


def require_permissions(*required: str) -> Callable:
    def _checker(user: User = Depends(get_current_user)) -> User:
        perms = set(get_permissions_for_role(user.role))
        missing = [p for p in required if p not in perms]
        if missing:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"权限不足：缺少 {', '.join(missing)}",
            )
        return user

    return _checker
