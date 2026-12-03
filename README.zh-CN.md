<div align="center">

# MotionCopy

**开源 Vibe Motion 动效标本库、Canvas 2D 实时在线工作台与 AI Remix 制作平台**

[English](./README.md) · [架构与演进文档](./docs/README.md) · [贡献指南](./CONTRIBUTING.md) · [安全策略](./SECURITY.md)

[![License: MIT](https://img.shields.io/badge/License-MIT-111111.svg)](./LICENSE)
[![Next.js](https://img.shields.io/badge/Next.js-15-black)](https://nextjs.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-Python%203.12-009688)](https://fastapi.tiangolo.com/)

</div>

---

## 项目简介

**MotionCopy** 是一套基于 **Next.js 15 (App Router)** 与 **Python FastAPI** 构建的全栈开源动效创作与聚合平台：

- **在线动效工作台（`/workbench`）**：贴入口播文案或 SRT 字幕，几秒内拆分为可编辑分镜，支持 60fps Canvas 2D 实时预览、局部文字毫秒级修改（不重复扣分），以及零服务端 FFmpeg 依赖的 **浏览器原生 6 格式导出（MP4 / WebM / GIF89a / PNG / SRT / JSON）**。
- **7 套内置标准动效模板**：覆盖 `16:9`、`9:16`、`1:1` 三种画幅，涵盖定格纸艺金句、科技数据增长、竖屏口播高亮、双栏对比、演进时间轴、播客声波与 16-bit 像素对话框。
- **动效广场与 AI Remix 工作区（`/plaza`、`/studio`）**：聚合社区开源的 Remotion、HyperFrames、Motion Canvas、Three.js 动效仓库，自动抽离参数并一键生成适配 Claude Code / Cursor / Codex 的结构化 Remix 提示词。
- **全栈运营与 RBAC 后台（`/admin`）**：PBKDF2 加盐密码与 JWT 鉴权、角色权限控制（`admin` / `editor` / `user`）、积分账本与 SVIP 优先级并发队列、服务端分页内容审核、用户作品预览管控（支持幂等退分），以及带 SSE 实时进度与定时调度的异步 GitHub 采集器。

---

## 内置 7 套工作台标准模板

| 模板 ID | 模板名称 | 分类 | 画幅 | 核心动效特征 |
| :--- | :--- | :--- | :---: | :--- |
| `popup-quote` | **定格纸艺金句卡** | 场景叙事 | `16:9` | 离屏点阵纸纹底图 + 悬浮圆角金句卡 + 高亮底条 + 可选右侧参考图 |
| `data-pulse` | **科技风数据增长卡片** | 信息图解 | `16:9` | 自动提取口播关键数值，支持 Count-Up 数字滚动增长与动态柱状图 |
| `tiktok-kinetic` | **竖屏口播高亮字幕** | 文字排版 | `9:16` | 适配抖音/小红书/视频号竖屏大字节奏 + 首行关键词高亮框 |
| `split-comparison` | **双栏对比卡片** | 信息图解 | `16:9` | 自动识别“而/对比/vs”拆分左右两栏，双向对撞滑入 + 中央 `VS` 脉冲徽章 |
| `story-timeline` | **演进节点时间轴** | 场景叙事 | `16:9` | 自动提取“第一步/2026/Step 1”节点标签，顶部横向进度光束逐幕点亮 |
| `audiogram-wave` | **播客声波字幕卡** | 文字排版 | `1:1` | 旋转黑胶/封面圆盘 + 32 柱对称律动音频波形 + 高亮播客字幕卡 |
| `pixel-dialogue` | **像素角色对话框** | 场景叙事 | `16:9` | 支持 `角色：台词` 语法；16-bit 星夜舞台 + 眨眼张嘴像素小人 + RPG 打字机对话框 |

---

## 系统架构

```mermaid
flowchart LR
    Web["Next.js 15 前端<br/>(极简 Bento UI + Canvas 2D 实时播放器 + 6 格式导出)"]
    API["Python FastAPI 后端<br/>(RBAC 鉴权 + 积分账本 + 优先级异步队列)"]
    DB[("SQLite / SQLAlchemy 2.0")]
    Crawler["异步 GitHub 采集引擎<br/>(SSE 实时推送 + 内置定时调度)"]

    Web -->|"/api/v1/* 与 /uploads/*"| API
    API --> DB
    API --> Crawler
    Crawler -->|"GitHub REST API"| GH["GitHub 公开动效仓库"]
```

---

## 快速开始

### 方式一：Docker Compose 一键启动（推荐）

```bash
git clone <你的仓库地址>
cd motion-copy
docker compose up --build
```

启动后访问：
- 前端应用：`http://localhost:3000`
- 后端 Swagger 接口文档：`http://localhost:8000/docs`

### 方式二：本地开发启动

**环境要求**：Node.js `>= 20`、Python `>= 3.11`

#### 1. 启动 Python FastAPI 后端（`http://127.0.0.1:8000`）

**macOS / Linux：**
```bash
cd backend
cp .env.example .env
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

**Windows (PowerShell)：**
```powershell
cd backend
Copy-Item .env.example .env
python -m venv .venv
.venv\Scripts\pip.exe install -r requirements.txt
.venv\Scripts\uvicorn.exe app.main:app --host 127.0.0.1 --port 8000 --reload
```

#### 2. 启动 Next.js 前端（`http://localhost:3000`）

```bash
cp .env.example .env.local
npm install
npm run dev
```

前端通过 `next.config.ts` 自动将 `/api/v1/*` 与 `/uploads/*` 透明代理至 FastAPI 后端。

---

## 环境变量说明

环境变量按职责拆分为两份文件，**不再重复配置**：

### 根目录（本地 `.env.local` / Docker `.env`）—— 前端连接与共享外部凭据

AI 模型与 GitHub Token 为全项目共享凭据，**只需在此处填写一次**，Next.js、离线脚本与 FastAPI 后端会自动共用。

| 变量名 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `BACKEND_ORIGIN` | `http://127.0.0.1:8000` | FastAPI 后端地址（Docker 场景下为 `http://backend:8000`） |
| `LLM_API_BASE_URL` | `https://api.openai.com/v1` | OpenAI 兼容模型接口地址（供工作台 AI 拆镜、AI 帮写与仓库自动总结使用） |
| `LLM_API_KEY` | *(留空)* | 可选，OpenAI 兼容接口密钥；留空时自动降级为确定性规则引擎 |
| `LLM_MODEL` | `gpt-4o-mini` | 模型名称 |
| `LLM_TIMEOUT_SECONDS` | `25` | 后端模型调用超时时间（秒） |
| `GITHUB_TOKEN` | *(留空)* | 可选 GitHub Token，提高前后端公开仓库采集与搜索 API 速率上限 |

### 后端（`backend/.env`）—— 仅限数据库、鉴权与存储

| 变量名 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `DATABASE_URL` | `sqlite:///./data/motioncopy.db` | SQLAlchemy 数据库连接串 |
| `JWT_SECRET` | 本地自动生成并持久化 | JWT 签名密钥（**生产环境务必显式配置强随机密钥**） |
| `JWT_EXPIRE_HOURS` | `168` | Token 有效期（小时） |
| `CORS_ORIGINS` | `http://localhost:3000,http://127.0.0.1:3000` | 允许跨域的前端域名，多个用英文逗号分隔 |
| `ALLOW_PUBLIC_ADMIN_BOOTSTRAP` | `true` | **公网部署强烈建议设为 `false`**，防止首位公开注册被抢占管理员 |
| `SEED_ADMIN_PASSWORD` | *(留空)* | 首次启动且无管理员时预置管理员密码（配合 `SEED_ADMIN_USERNAME` / `SEED_ADMIN_EMAIL`） |
| `UPLOADS_DIR` | `public/uploads` | 本地参考图上传存储目录（`STORAGE_BACKEND=local` 时生效） |
| `STORAGE_BACKEND` | `local` | 媒体存储后端：`local`（本地磁盘）或 `s3`（原生 SigV4 兼容 **MinIO / Cloudflare R2 / 阿里云 OSS / 腾讯云 COS / AWS S3**） |
| `S3_ENDPOINT_URL` | *(留空)* | S3 兼容端点地址（如 MinIO `http://127.0.0.1:9000` 或 R2/OSS 端点） |
| `S3_BUCKET` / `S3_REGION` | *(留空)* / `us-east-1` | 目标存储桶名称与区域 |
| `S3_ACCESS_KEY` / `S3_SECRET_KEY` | *(留空)* | 对象存储访问密钥 |
| `S3_PUBLIC_BASE_URL` | *(留空)* | 返回给前端的公开访问或 CDN 域名前缀（工作台参考图导出需在 Bucket 开启 CORS） |
| `S3_FORCE_PATH_STYLE` | `true` | MinIO / R2 建议 `true`（Path-Style）；阿里云 OSS / AWS S3 虚拟主机风格可设为 `false` |

---

## 首次使用管理员后台

- 系统严禁硬编码默认密码。
- **本地体验**：首次启动后点击左侧栏注册的**首位账号**会自动获得 `admin` 超级管理员 + `svip` 权限，解锁后台管理（内容审核、用户作品管控、用户与积分、采集调度）。
- **公网生产部署**：请务必先在环境变量中设置 `ALLOW_PUBLIC_ADMIN_BOOTSTRAP=false` 与 `SEED_ADMIN_PASSWORD`，通过服务端启动安全初始化管理员账号。

---

## 运行自动化测试

```bash
# 前端类型检查与生产构建
npm run typecheck
npm run build

# 后端全套回归测试（在项目根目录执行）
PYTHONPATH=backend python backend/tests/test_api_rbac.py
PYTHONPATH=backend python backend/tests/test_async_crawler.py
PYTHONPATH=backend python backend/tests/test_workbench_credits.py
PYTHONPATH=backend python backend/tests/test_admin_pagination_and_motion.py
PYTHONPATH=backend python backend/tests/test_admin_works.py
```

---

## 第三方素材版权与下架声明

- 本开源仓库仅收录第三方公开 GitHub 动效仓库的结构化索引元数据（`data/templates.json`）。`public/media/` 下的第三方预览视频/图片默认不纳入 Git 仓库分发，相关媒体素材的版权均归原仓库作者所有，并受原仓库开源协议约束。
- 如您是原仓库作者，希望更新索引信息或移除您的项目条目，请提交 Issue，我们将第一时间处理。

---

## 开源协议

本项目基于 [MIT License](./LICENSE) 开源。
