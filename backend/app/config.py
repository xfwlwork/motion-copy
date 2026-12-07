from __future__ import annotations

import os
import secrets
from pathlib import Path
from dotenv import dotenv_values

BACKEND_ROOT = Path(__file__).resolve().parent.parent
PROJECT_ROOT = BACKEND_ROOT.parent
DATA_DIR = BACKEND_ROOT / "data"
DATA_DIR.mkdir(parents=True, exist_ok=True)


def _load_layered_env(env_files: list[Path]) -> None:
    """按优先级分层合并 env 文件：
    系统环境变量（含显式空值） > backend/.env 非空值 > 根目录 .env.local 非空值 > 根目录 .env 非空值。
    高优先级 env 文件中的空占位行（如 `LLM_API_KEY=`）不会遮蔽低优先级文件中的有效配置。
    """
    merged: dict[str, str] = {}
    for env_path in env_files:
        if not env_path.exists():
            continue
        for key, val in dotenv_values(env_path).items():
            if val is None or not val.strip():
                continue
            if key not in merged:
                merged[key] = val
    for key, val in merged.items():
        if key not in os.environ:
            os.environ[key] = val


_load_layered_env(
    [
        BACKEND_ROOT / ".env",
        PROJECT_ROOT / ".env.local",
        PROJECT_ROOT / ".env",
    ]
)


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
    APP_VERSION: str = "2.0.0"
    APP_TIMEZONE: str = os.getenv("APP_TIMEZONE", "Asia/Shanghai").strip() or "Asia/Shanghai"
    DATABASE_URL: str = os.getenv(
        "DATABASE_URL", f"sqlite:///{(DATA_DIR / 'motioncopy.db').as_posix()}"
    )
    # 可插拔 Redis 加速（用于 Bitmap 签到、热点权益缓存、卡密核销分布式锁；未配置或断连时自动降级本地内存+DB）
    REDIS_URL: str = os.getenv("REDIS_URL", "").strip()
    REDIS_ENABLED: bool = _parse_bool(os.getenv("REDIS_ENABLED"), default=True)
    REDIS_KEY_PREFIX: str = os.getenv("REDIS_KEY_PREFIX", "mc").strip().strip(":") or "mc"
    REDIS_SOCKET_TIMEOUT: float = float(os.getenv("REDIS_SOCKET_TIMEOUT", "1.5"))
    JWT_SECRET: str = _resolve_jwt_secret()
    JWT_ALGORITHM: str = "HS256"
    JWT_EXPIRE_HOURS: int = int(os.getenv("JWT_EXPIRE_HOURS", "168"))
    CORS_ORIGINS: list[str] = _parse_cors_origins(os.getenv("CORS_ORIGINS"))
    ALLOW_PUBLIC_ADMIN_BOOTSTRAP: bool = _parse_bool(
        os.getenv("ALLOW_PUBLIC_ADMIN_BOOTSTRAP"), default=True
    )
    GITHUB_TOKEN: str = os.getenv("GITHUB_TOKEN", "").strip()
    # OpenAI 兼容大模型配置（优先 LLM_*，自动兼容 OPENAI_* 命名）
    LLM_API_BASE_URL: str = (
        os.getenv("LLM_API_BASE_URL")
        or os.getenv("OPENAI_BASE_URL")
        or os.getenv("OPENAI_API_BASE")
        or "https://api.openai.com/v1"
    ).strip().rstrip("/")
    LLM_API_KEY: str = (
        os.getenv("LLM_API_KEY") or os.getenv("OPENAI_API_KEY") or ""
    ).strip()
    LLM_MODEL: str = (
        os.getenv("LLM_MODEL") or os.getenv("OPENAI_MODEL") or "gpt-4o-mini"
    ).strip() or "gpt-4o-mini"
    LLM_TIMEOUT_SECONDS: float = float(os.getenv("LLM_TIMEOUT_SECONDS", "25"))
    WORKBENCH_WORKER_CONCURRENCY: int = max(
        1, min(16, int(os.getenv("WORKBENCH_WORKER_CONCURRENCY", "4")))
    )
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
