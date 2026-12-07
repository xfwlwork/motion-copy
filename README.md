<div align="center">

# MotionCopy

**Open-Source AI 3D & 2D Code-Driven Video Studio · Multi-Threaded Three.js AI Director · Vibe Motion Plaza**

[简体中文](./README.zh-CN.md) · [GitHub Repo](https://github.com/xfwlwork/motion-copy) · [Architecture Docs](./docs/README.md) · [V2.0 3D Director Spec](./docs/v2.0-director-engine-architecture.md) · [Contributing](./CONTRIBUTING.md) · [Security](./SECURITY.md)

[![License: MIT](https://img.shields.io/badge/License-MIT-111111.svg)](./LICENSE)
[![Version](https://img.shields.io/badge/Release-v2.0.0-2563EB.svg)](https://github.com/xfwlwork/motion-copy/releases/tag/v2.0.0)
[![Next.js](https://img.shields.io/badge/Next.js-15-black)](https://nextjs.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-Python%203.12-009688)](https://fastapi.tiangolo.com/)
[![Three.js](https://img.shields.io/badge/Three.js-WebGL%203D-049EF4)](https://threejs.org/)

</div>

---

## Screenshots

<table>
  <tr>
    <td width="50%">
      <img src="./docs/screenshots/workbench-3d.png" alt="AI 3D Director Workbench" />
      <p align="center"><b>AI 3D Director Workbench</b> — Multi-threaded Three.js 3D styles &amp; dual-engine switch</p>
    </td>
    <td width="50%">
      <img src="./docs/screenshots/home.png" alt="MotionCopy Bento Home" />
      <p align="center"><b>Bento Specimen Home</b> — 7 live Canvas 2D stages &amp; curated motion plaza</p>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="./docs/screenshots/plaza.png" alt="Open-Source Motion Plaza" />
      <p align="center"><b>Vibe Motion Plaza</b> — Multi-framework open-source motion gallery</p>
    </td>
    <td width="50%">
      <img src="./docs/screenshots/studio.png" alt="AI Remix Studio" />
      <p align="center"><b>AI Remix Studio</b> — Structured parameter controls &amp; one-click Remix prompts</p>
    </td>
  </tr>
</table>

---

## Overview

**MotionCopy** is a full-stack open-source platform built with **Next.js 15 (App Router)**, **Three.js (WebGL)**, and **Python FastAPI** for generating, directing, previewing, and exporting code-driven 3D & 2D motion videos directly in the browser — **with zero server-side FFmpeg rendering cost**:

- **V2.0 Multi-Threaded AI 3D Director (`/workbench?mode=director`)**:
  - **Fan-out / Fan-in AI Crew**: Thread 0 plans a cinematic 3D storyboard (`FilmManifest`), then `asyncio` workers concurrently generate self-contained deterministic **Three.js WebGL** `window.film` shot scripts (with static security validation & auto-retry) and stream each ready shot via **SSE**.
  - **4 Cinematic 3D `Motion.md` Styles**: `3d-cyber-city` (Fly-Through cyberpunk data metropolis), `3d-obsidian-product` (studio 3-point lit PBR metallic sculpture), `3d-isometric-world` (rising isometric 3D micro-architecture with data pulse orbs), and `3d-popup-stage` (3D tactile pop-up book folding layers with soft shadows).
  - **Isolated Dual-Canvas Sandbox + `Overrides` Collaboration**: Runs offline-bundled `three.min.js` inside a strict `<iframe sandbox="allow-scripts">` (`connect-src 'none'`, ACESFilmic tone mapping, soft shadows) layered with a cinema subtitle overlay. Manual text/color/speed edits save to an independent `overrides` layer (0 credits, instant) and survive single-shot AI rewrites.
  - **7-Format Zero-Server Export**: Capture WebGL + overlay frames via zero-copy `ImageBitmap` to export **MP4, WebM, GIF89a, PNG, SRT, JSON**, plus one-click standalone offline 3D **`film.html`**.
- **Express 2D Standard Workbench (`/workbench`)**: 7 built-in 60fps Canvas 2D templates (`16:9`, `9:16`, `1:1`) for instant low-credit script/SRT-to-video creation with inline editing and zero-CDN hover preview cards.
- **Vibe Motion Plaza & AI Remix Studio (`/plaza`, `/studio`)**: Curated catalog of open-source Remotion, HyperFrames, Motion Canvas, and Three.js motion repos with extracted parameters and one-click structured Remix prompts for Claude Code / Cursor / Codex.
- **Full-Stack SaaS & RBAC Operations (`/me`, `/admin`)**: JWT auth, RBAC (`admin` / `editor` / `user`), Free/Pro/SVIP membership tiers, Redis Bitmap daily check-in & makeup quotas, redemption codes & orders, multi-model OpenAI-compatible LLM pool & hot-editable prompts (`/admin/ai`), credits ledger with priority concurrency queues, paginated moderation (`/admin/works`, `/admin/templates`), pluggable Local/S3 storage, and an async GitHub crawler with SSE progress & scheduler.

---

## Dual-Engine Workbench Presets

### 1. V2.0 AI 3D Director Styles (`Three.js WebGL · Multi-Threaded`)

| Style ID | Name | Category | Highlights |
| :--- | :--- | :--- | :--- |
| `3d-cyber-city` | **3D Cyber Data Metropolis** | 3D Fly-Through | 64 metallic neon skyscrapers, exponential fog, 260 light-stream particles, Fly-Through / Crane-Up / Orbit cameras & 2.39:1 letterbox captions |
| `3d-obsidian-product` | **Obsidian Metal 3D Sculpture** | 3D Keynote | 3-point studio rim lighting, PBR metallic TorusKnot / crystal cage, 3 orbital rings & slow keynote dolly-orbit |
| `3d-isometric-world` | **Isometric 3D Micro-Architecture** | 3D Explainer | 5×5 rising architectural matrix, glowing core pillars, Bezier 3D data pulse spheres & soft shadows |
| `3d-popup-stage` | **3D Pop-Up Book Stage** | 3D Stop-Motion | Archival paper tabletop, 5 hinged 3D paper layers unfolding 90° with `easeOutBack`, warm daylight shadows & 12fps handheld micro-jitter |

### 2. Express 2D Standard Templates (`Canvas 2D · 60fps`)

| ID | Template | Category | Ratio | Highlights |
| :--- | :--- | :--- | :---: | :--- |
| `popup-quote` | Pop-up Paper Quote Card | Storytelling | `16:9` | Offscreen dot-grid paper backdrop, floating card & optional reference image |
| `data-pulse` | Tech Data Growth Card | Infographic | `16:9` | Auto-extracts numbers/metrics with count-up animation & dynamic bar chart |
| `tiktok-kinetic` | Vertical Kinetic Captions | Typography | `9:16` | High-impact vertical captions with keyword highlight pill & ambient backdrop |
| `split-comparison` | Split Comparison Card | Infographic | `16:9` | Auto-splits contrast phrasing into Before vs After colliding cards with pulsing `VS` badge |
| `story-timeline` | Story Timeline | Storytelling | `16:9` | Extracts step/year tags into a horizontal lit progress rail & focused stage card |
| `audiogram-wave` | Podcast Audiogram Card | Typography | `1:1` | Rotating vinyl/cover disc + 32-bar symmetric audio visualizer + synced quote card |
| `pixel-dialogue` | Pixel Character Dialogue | Storytelling | `16:9` | 16-bit starry stage, blinking/talking pixel character & RPG typewriter dialogue box |

---

## Architecture

```mermaid
flowchart LR
    Web["Next.js 15 Frontend<br/>(Isolated Three.js 3D Sandbox + Canvas 2D Player + 7-Format & film.html Exporter)"]
    API["FastAPI Backend<br/>(Multi-Threaded 3D Director + RBAC + Credits/Membership + Priority Queue + SSE)"]
    DB[("SQLite / SQLAlchemy 2.0")]
    Redis[("Redis Optional<br/>(Bitmap Check-in + Cache)")]
    LLM["OpenAI-Compatible LLM Pool<br/>(Multi-Model + Hot Prompts)"]
    Crawler["Async GitHub Crawler<br/>(SSE + Scheduler)"]

    Web -->|"/api/v1/* & /uploads/*"| API
    API --> DB
    API --> Redis
    API --> LLM
    API --> Crawler
    Crawler -->|"GitHub REST API"| GH["GitHub Public Repos"]
```

---

## Quick Start

### Option 1: Docker Compose (Recommended)

```bash
git clone https://github.com/xfwlwork/motion-copy.git
cd motion-copy
docker compose up --build
```

- Frontend: `http://localhost:3000`
- AI 3D Director: `http://localhost:3000/workbench?mode=director`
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
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

#### 2. Start the Next.js Frontend (`http://localhost:3000`)

```bash
cp .env.example .env.local
npm ci
npm run dev
```

*(Optional)* Rebuild the offline Three.js sandbox bundle from `node_modules/three`:
```bash
npm run vendor:three
```

---

## Environment Variables

Configuration is split by responsibility with **no duplicated keys**:

### Root (`.env.local` for local dev / `.env` for Docker) — Frontend & Shared Credentials

Shared external credentials (`LLM_*`, `GITHUB_TOKEN`) are configured **once here** and automatically loaded by Next.js, CLI sync scripts, and FastAPI.

| Variable | Default | Description |
| :--- | :--- | :--- |
| `BACKEND_ORIGIN` | `http://127.0.0.1:8000` | FastAPI backend origin proxied by `next.config.ts` |
| `LLM_API_BASE_URL` | `https://api.openai.com/v1` | OpenAI-compatible API base URL (used for AI 3D Director, storyboarding, AI script writer, and crawler summaries) |
| `LLM_API_KEY` | *(empty)* | Optional OpenAI-compatible API key; falls back to deterministic 3D/2D generators when empty |
| `LLM_MODEL` | `gpt-4o-mini` | Default model identifier on the configured OpenAI-compatible endpoint |
| `LLM_TIMEOUT_SECONDS` | `25` | Timeout in seconds for backend LLM requests |
| `GITHUB_TOKEN` | *(empty)* | Optional GitHub PAT for higher crawler & search API rate limits |

### Backend (`backend/.env`) — Database, Auth, Redis & Storage

| Variable | Default | Description |
| :--- | :--- | :--- |
| `DATABASE_URL` | `sqlite:///./data/motioncopy.db` | SQLAlchemy database connection URL |
| `APP_TIMEZONE` | `Asia/Shanghai` | Business timezone for daily check-in & streak calculation |
| `REDIS_URL` / `REDIS_ENABLED` | *(empty)* / `true` | Optional Redis connection for Bitmap check-in & entitlement caching (auto-falls back to memory + DB) |
| `JWT_SECRET` | Auto-generated locally | Strong random secret (required in production) |
| `JWT_EXPIRE_HOURS` | `168` | JWT token lifetime in hours |
| `CORS_ORIGINS` | `http://localhost:3000,http://127.0.0.1:3000` | Comma-separated allowed frontend origins |
| `ALLOW_PUBLIC_ADMIN_BOOTSTRAP` | `true` | Set to `false` in public deployments to prevent first-user admin takeover |
| `SEED_ADMIN_PASSWORD` | *(empty)* | Pre-seeds an initial admin account on startup when no admin exists |
| `STORAGE_BACKEND` | `local` | Media storage backend: `local` or `s3` (**MinIO**, **Cloudflare R2**, **Aliyun OSS**, **Tencent COS**, **AWS S3**) |
| `S3_ENDPOINT_URL` / `S3_BUCKET` / `S3_REGION` | *(empty)* | S3-compatible endpoint, bucket name, and region |
| `S3_ACCESS_KEY` / `S3_SECRET_KEY` | *(empty)* | S3-compatible access credentials |
| `S3_PUBLIC_BASE_URL` / `S3_FORCE_PATH_STYLE` | *(empty)* / `true` | Public CDN/bucket base URL (enable CORS for Canvas export) and path-style switch |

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

# All 11 backend regression suites (Linux / macOS)
PYTHONPATH=backend LLM_API_KEY=" " bash -c 'for f in backend/tests/test_*.py; do python "$f" || exit 1; done'
```

**Windows (PowerShell):**
```powershell
$env:PYTHONPATH = "backend"
$env:LLM_API_KEY = " "
Get-ChildItem backend/tests/test_*.py | ForEach-Object { python $_.FullName; if ($LASTEXITCODE -ne 0) { throw "Test failed: $_" } }
```

---

## Third-Party Assets & Attribution

- This repository distributes **metadata only** for indexed third-party GitHub motion repositories (`data/templates.json`). Third-party preview videos/images under `public/media/` are excluded from Git tracking and remain the copyright of their respective authors.
- `public/vendor/three.min.js` is bundled directly from the MIT-licensed [`three`](https://github.com/mrdoob/three.js) package for offline zero-network sandbox execution.

---

## License

Licensed under the [MIT License](./LICENSE).
