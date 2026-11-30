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


class Settings:
    DATABASE_URL: str = os.getenv(
        "DATABASE_URL", f"sqlite:///{(DATA_DIR / 'motioncopy.db').as_posix()}"
    )
    JWT_SECRET: str = _resolve_jwt_secret()
    JWT_ALGORITHM: str = "HS256"
    JWT_EXPIRE_HOURS: int = int(os.getenv("JWT_EXPIRE_HOURS", "168"))
    GITHUB_TOKEN: str = os.getenv("GITHUB_TOKEN", "").strip()
    PUBLIC_MEDIA_DIR: Path = PROJECT_ROOT / "public" / "media"
    LEGACY_JSON_PATH: Path = PROJECT_ROOT / "data" / "templates.json"


settings = Settings()
