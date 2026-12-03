<div align="center">

# MotionCopy

**Open-Source Vibe Motion Specimen Catalog, Real-Time Canvas 2D Workbench & AI Remix Studio**

[简体中文](./README.zh-CN.md) · [Architecture Docs](./docs/README.md) · [Contributing](./CONTRIBUTING.md) · [Security](./SECURITY.md)

[![License: MIT](https://img.shields.io/badge/License-MIT-111111.svg)](./LICENSE)
[![Next.js](https://img.shields.io/badge/Next.js-15-black)](https://nextjs.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-Python%203.12-009688)](https://fastapi.tiangolo.com/)

</div>

---

## Overview

**MotionCopy** is a full-stack open-source platform built with **Next.js (App Router)** and **Python FastAPI** for discovering, previewing, remixing, and generating code-driven motion graphics:

- **Online Motion Workbench (`/workbench`)**: Turn scripts or SRT subtitles into editable multi-scene motion graphics in seconds, preview at 60fps in a Canvas 2D player, edit any scene inline with zero re-cost, and export to **6 formats (MP4, WebM, GIF89a, PNG, SRT, JSON)** purely in the browser with zero FFmpeg server dependency.
- **7 Built-In Standard Templates**: Covers `16:9`, `9:16`, and `1:1` aspect ratios across stop-motion quote cards, data pulse charts, vertical kinetic captions, split comparisons, story timelines, podcast audiograms, and retro pixel RPG dialogues.
- **Vibe Motion Plaza & AI Remix Studio (`/plaza`, `/studio`)**: Curated catalog of open-source Remotion, HyperFrames, Motion Canvas, and Three.js motion repos with extracted parameters and one-click structured Remix prompts for AI coding agents.
- **Full-Stack Operations & RBAC (`/admin`)**: JWT auth, role-based permissions (`admin` / `editor` / `user`), credits ledger & SVIP priority queue, server-side paginated template moderation, user works moderation (with idempotent credit refund), and an async GitHub crawler with SSE progress streaming & built-in scheduler.

---

## Built-In Workbench Templates

| ID | Template | Category | Aspect Ratio | Highlights |
| :--- | :--- | :--- | :---: | :--- |
| `popup-quote` | Pop-up Paper Quote Card | Storytelling | `16:9` | Offscreen dot-grid paper backdrop, smooth floating card & optional reference image |
| `data-pulse` | Tech Data Growth Card | Infographic | `16:9` | Auto-extracts numbers/metrics from script with count-up animation & dynamic bar chart |
| `tiktok-kinetic` | Vertical Kinetic Captions | Typography | `9:16` | High-impact vertical captions with keyword highlight pill & ambient backdrop |
| `split-comparison` | Split Comparison Card | Infographic | `16:9` | Auto-splits contrast phrasing into Before vs After colliding cards with pulsing `VS` badge |
| `story-timeline` | Story Timeline | Storytelling | `16:9` | Extracts step/year tags into a horizontal lit progress rail & focused stage card |
| `audiogram-wave` | Podcast Audiogram Card | Typography | `1:1` | Rotating vinyl/cover disc + 32-bar symmetric audio visualizer + synced quote card |
| `pixel-dialogue` | Pixel Character Dialogue | Storytelling | `16:9` | 16-bit starry stage, blinking/talking pixel character & RPG typewriter dialogue box |

---

## Architecture

```mermaid
flowchart LR
    Web["Next.js 15 Frontend<br/>(Bento UI + Canvas 2D Player + 6-Format Exporter)"]
    API["FastAPI Backend<br/>(RBAC Auth + Credits Ledger + Priority Queue)"]
    DB[("SQLite / SQLAlchemy 2.0")]
    Crawler["Async GitHub Crawler<br/>(SSE Stream + Scheduler)"]

    Web -->|"/api/v1/* & /uploads/*"| API
    API --> DB
    API --> Crawler
    Crawler -->|"GitHub REST API"| GH["GitHub Public Repos"]
```

---

## Quick Start

### Option 1: Docker Compose (Recommended)

```bash
git clone <your-repo-url>
cd motion-copy
docker compose up --build
```

- Frontend: `http://localhost:3000`
- Backend Swagger API Docs: `http://localhost:8000/docs`

### Option 2: Local Development

**Prerequisites**: Node.js `>= 20`, Python `>= 3.11`

#### 1. Start the Python FastAPI Backend (`http://127.0.0.1:8000`)

**macOS / Linux:**
```bash
cd backend
cp .env.example .env
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

**Windows (PowerShell):**
```powershell
cd backend
Copy-Item .env.example .env
python -m venv .venv
.\.venv\Scripts\pip.exe install -r requirements.txt
.\.venv\Scripts\uvicorn.exe app.main:app --host 127.0.0.1 --port 8000 --reload
```

#### 2. Start the Next.js Frontend (`http://localhost:3000`)

```bash
cp .env.example .env.local
npm install
npm run dev
```

---

## Environment Variables

Configuration is split by responsibility with **no duplicated keys**:

### Root (`.env.local` for local dev / `.env` for Docker) — Frontend & Shared Credentials

Shared external credentials (`LLM_*`, `GITHUB_TOKEN`) are configured **once here** and automatically loaded by Next.js, CLI sync scripts, and FastAPI.

| Variable | Default | Description |
| :--- | :--- | :--- |
| `BACKEND_ORIGIN` | `http://127.0.0.1:8000` | FastAPI backend origin proxied by `next.config.ts` |
| `LLM_API_BASE_URL` | `https://api.openai.com/v1` | OpenAI-compatible API base URL (used for Workbench AI storyboarding, AI script writing, and crawler summaries) |
| `LLM_API_KEY` | *(empty)* | Optional OpenAI-compatible API key; falls back to deterministic rules when empty |
| `LLM_MODEL` | `gpt-4o-mini` | Model identifier on the configured OpenAI-compatible endpoint |
| `LLM_TIMEOUT_SECONDS` | `25` | Timeout in seconds for backend LLM requests |
| `GITHUB_TOKEN` | *(empty)* | Optional GitHub PAT for higher crawler & search API rate limits |

### Backend (`backend/.env`) — Database, Auth & Storage Only

| Variable | Default | Description |
| :--- | :--- | :--- |
| `DATABASE_URL` | `sqlite:///./data/motioncopy.db` | SQLAlchemy database connection URL |
| `JWT_SECRET` | Auto-generated locally | Strong random secret (required in production) |
| `JWT_EXPIRE_HOURS` | `168` | JWT token lifetime in hours |
| `CORS_ORIGINS` | `http://localhost:3000,http://127.0.0.1:3000` | Comma-separated allowed frontend origins |
| `ALLOW_PUBLIC_ADMIN_BOOTSTRAP` | `true` | Set to `false` in public deployments to prevent first-user admin takeover |
| `SEED_ADMIN_PASSWORD` | *(empty)* | Pre-seeds an initial admin account on startup when no admin exists |
| `UPLOADS_DIR` | `public/uploads` | Local directory for user-uploaded reference images (`STORAGE_BACKEND=local`) |
| `STORAGE_BACKEND` | `local` | Media storage backend: `local` or `s3` (compatible with **MinIO**, **Cloudflare R2**, **Aliyun OSS**, **Tencent COS**, **AWS S3**) |
| `S3_ENDPOINT_URL` | *(empty)* | S3-compatible endpoint URL (e.g. `http://127.0.0.1:9000` for MinIO or R2/OSS endpoint) |
| `S3_BUCKET` / `S3_REGION` | *(empty)* / `us-east-1` | Target bucket name and region |
| `S3_ACCESS_KEY` / `S3_SECRET_KEY` | *(empty)* | S3-compatible access credentials |
| `S3_PUBLIC_BASE_URL` | *(empty)* | Public CDN/bucket base URL returned to the frontend (enable bucket CORS for Canvas export) |
| `S3_FORCE_PATH_STYLE` | `true` | `true` for MinIO / R2 path-style URLs; `false` for virtual-hosted-style OSS / AWS S3 |

---

## First-Time Admin Setup

MotionCopy never ships with hardcoded default passwords:
- **Local Development**: Register the first account in the UI to automatically receive `admin` + `svip` privileges.
- **Public / Production Deployment**: Always set `ALLOW_PUBLIC_ADMIN_BOOTSTRAP=false` and configure `SEED_ADMIN_USERNAME`, `SEED_ADMIN_EMAIL`, and `SEED_ADMIN_PASSWORD` before exposing the service.

---

## Running Tests

```bash
# Frontend typecheck & production build
npm run typecheck
npm run build

# Backend regression test suites (run from repo root)
PYTHONPATH=backend python backend/tests/test_api_rbac.py
PYTHONPATH=backend python backend/tests/test_async_crawler.py
PYTHONPATH=backend python backend/tests/test_workbench_credits.py
PYTHONPATH=backend python backend/tests/test_admin_pagination_and_motion.py
PYTHONPATH=backend python backend/tests/test_admin_works.py
```

---

## Third-Party Assets & Attribution

- This repository distributes **metadata only** for indexed third-party GitHub motion repositories (`data/templates.json`). Third-party preview videos/images under `public/media/` are intentionally excluded from Git tracking and remain the copyright of their respective authors under their original repository licenses.
- If you are a repository owner and wish to have your entry updated or removed from the catalog metadata, please open an issue and we will promptly address it.

---

## License

Licensed under the [MIT License](./LICENSE).
