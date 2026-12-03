from __future__ import annotations

import os
import secrets
from pathlib import Path
from dotenv import load_dotenv

BACKEND_ROOT = Path(__file__).resolve().parent.parent
PROJECT_ROOT = BACKEND_ROOT.parent
DATA_DIR = BACKEND_ROOT / "data"
DATA_DIR.mkdir(parents=True, exist_ok=True)

load_dotenv(BACKEND_ROOT / ".env")


def _resolve_jwt_secret() -> str:
    env_secret = os.getenv("JWT_SECRET", "").strip()
    if env_secret:
        return env_secret
    # 本地开发未配置环境变量时，持久化随机密钥至 .gitignore 忽略的本地文件，不在源码硬编码
    secret_file = DATA_DIR / ".jwt_secret"
    if secret_file.exists():
        val = secret_file.read_text(encoding="utf-8").strip()
        if val:
            return val
    generated = secrets.token_urlsafe(48)
    secret_file.write_text(generated, encoding="utf-8")
    return generated


def _parse_bool(raw: str | None, default: bool) -> bool:
    if raw is None or not raw.strip():
        return default
    return raw.strip().lower() in {"1", "true", "yes", "on"}


def _parse_cors_origins(raw: str | None) -> list[str]:
    if not raw or not raw.strip():
        return ["http://localhost:3000", "http://127.0.0.1:3000"]
    origins = [item.strip().rstrip("/") for item in raw.split(",") if item.strip()]
    return origins or ["http://localhost:3000", "http://127.0.0.1:3000"]


class Settings:
    APP_VERSION: str = "1.7.0"
    DATABASE_URL: str = os.getenv(
        "DATABASE_URL", f"sqlite:///{(DATA_DIR / 'motioncopy.db').as_posix()}"
    )
    JWT_SECRET: str = _resolve_jwt_secret()
    JWT_ALGORITHM: str = "HS256"
    JWT_EXPIRE_HOURS: int = int(os.getenv("JWT_EXPIRE_HOURS", "168"))
    CORS_ORIGINS: list[str] = _parse_cors_origins(os.getenv("CORS_ORIGINS"))
    ALLOW_PUBLIC_ADMIN_BOOTSTRAP: bool = _parse_bool(
        os.getenv("ALLOW_PUBLIC_ADMIN_BOOTSTRAP"), default=True
    )
    GITHUB_TOKEN: str = os.getenv("GITHUB_TOKEN", "").strip()
    PUBLIC_MEDIA_DIR: Path = Path(
        os.getenv("PUBLIC_MEDIA_DIR", str(PROJECT_ROOT / "public" / "media"))
    )
    PUBLIC_UPLOADS_DIR: Path = Path(
        os.getenv("UPLOADS_DIR", str(PROJECT_ROOT / "public" / "uploads"))
    )
    # 媒体存储引擎：local（默认本地磁盘）或 s3（兼容 MinIO / Cloudflare R2 / 阿里云 OSS / 腾讯云 COS / AWS S3）
    STORAGE_BACKEND: str = os.getenv("STORAGE_BACKEND", "local").strip().lower() or "local"
    S3_ENDPOINT_URL: str = os.getenv("S3_ENDPOINT_URL", "").strip().rstrip("/")
    S3_REGION: str = os.getenv("S3_REGION", "us-east-1").strip() or "us-east-1"
    S3_BUCKET: str = os.getenv("S3_BUCKET", "").strip()
    S3_ACCESS_KEY: str = os.getenv("S3_ACCESS_KEY", "").strip()
    S3_SECRET_KEY: str = os.getenv("S3_SECRET_KEY", "").strip()
    S3_PUBLIC_BASE_URL: str = os.getenv("S3_PUBLIC_BASE_URL", "").strip().rstrip("/")
    S3_KEY_PREFIX: str = os.getenv("S3_KEY_PREFIX", "motioncopy").strip().strip("/")
    S3_FORCE_PATH_STYLE: bool = _parse_bool(
        os.getenv("S3_FORCE_PATH_STYLE"), default=True
    )
    LEGACY_JSON_PATH: Path = PROJECT_ROOT / "data" / "templates.json"


settings = Settings()
