<div align="center">

# MotionCopy

**开源 AI 3D & 2D 代码视频制片平台 · 多线程 Three.js 导演引擎 · Vibe Motion 动效广场**

[English](./README.md) · [GitHub 仓库](https://github.com/xfwlwork/motion-copy) · [架构与演进文档](./docs/README.md) · [V2.0 3D 导演架构](./docs/v2.0-director-engine-architecture.md) · [贡献指南](./CONTRIBUTING.md) · [安全策略](./SECURITY.md)

[![License: MIT](https://img.shields.io/badge/License-MIT-111111.svg)](./LICENSE)
[![Version](https://img.shields.io/badge/Release-v2.0.0-2563EB.svg)](https://github.com/xfwlwork/motion-copy/releases/tag/v2.0.0)
[![Next.js](https://img.shields.io/badge/Next.js-15-black)](https://nextjs.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-Python%203.12-009688)](https://fastapi.tiangolo.com/)
[![Three.js](https://img.shields.io/badge/Three.js-WebGL%203D-049EF4)](https://threejs.org/)

</div>

---

## 界面预览

<table>
  <tr>
    <td width="50%">
      <img src="./docs/screenshots/workbench-3d.png" alt="AI 3D 导演工作台" />
      <p align="center"><b>AI 3D 导演工作台</b> — Three.js 多线程真 3D 风格与双引擎切换</p>
    </td>
    <td width="50%">
      <img src="./docs/screenshots/home.png" alt="极简 Bento 首页" />
      <p align="center"><b>极简 Bento 标本首页</b> — 7 套实时动效舞台与精选广场</p>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="./docs/screenshots/plaza.png" alt="开源动效广场" />
      <p align="center"><b>开源动效广场</b> — 多框架开源动效模板检索与精选瀑布流</p>
    </td>
    <td width="50%">
      <img src="./docs/screenshots/studio.png" alt="参数制作 Remix Studio" />
      <p align="center"><b>参数制作（AI Remix）</b> — 可视化参数面板与一键成品 Prompt</p>
    </td>
  </tr>
</table>

---

## 项目简介

**MotionCopy** 是一套基于 **Next.js 15 (App Router)**、**Three.js (WebGL)** 与 **Python FastAPI** 构建的全栈开源代码视频创作平台，让你在浏览器里直接生成、导演、微调并导出 **真 3D 与 2D 动效视频**，**零服务端 FFmpeg 渲染算力成本**：

- **V2.0 多线程 AI 3D 导演引擎（`/workbench?mode=director`）**：
  - **并发 AI 剧组（Fan-out / Fan-in）**：Thread 0 总导演规划电影级 3D 分镜表（`FilmManifest`），`asyncio` 多线程按会员并发度同时编写独立的 **Three.js WebGL** `window.film` 镜头脚本（含后端静态安全审查与自动自愈），并通过 **SSE** 逐镜流式点亮，边生成边预览。
  - **4 套电影级真 3D `Motion.md` 风格**：内置 **3D 赛博数据都市**（低空穿行/摇臂拉升/环绕）、**暗黑金属 3D 雕塑**（棚拍三点轮廓光发布会）、**等距 3D 微缩架构**（逐层拔起模块与脉冲光球）、**3D 立体书折叠舞台**（90° 铰链弹起折页与暖阳软阴影）。
  - **离线隔离 3D 沙箱 + `Overrides` 人机协同**：主控加载本地离线 `three.min.js` 内联注入 `<iframe sandbox="allow-scripts">`（`connect-src 'none'` 零外联、ACESFilmic 电影色调映射 + 软阴影 + 底部极简映画字幕）。手工改片名/换光源色/调运镜速率写入独立 **`overrides` 隔离层（0 积分、毫秒生效）**，对单镜发起 **AI 对话局部重绘** 时完整保留手工微调。
  - **零服务端 7 格式 + 独立离线 3D `film.html` 导出**：通过沙箱 `ImageBitmap` 零拷贝抓帧，纯浏览器直接导出 **MP4 / WebM / GIF89a / PNG / SRT / JSON**，并支持一键打包双击即可离线 60fps 播放的独立 3D **`film.html`** 工程。
- **极速标准 2D 工作台（`/workbench`）**：内置 7 套 60fps Canvas 2D 标准模板（覆盖 `16:9` / `9:16` / `1:1`），支持口播/SRT 秒级拆镜、在线改字与零 CDN 悬停预览。
- **动效广场与 AI Remix 工作区（`/plaza`、`/studio`）**：聚合社区开源的 Remotion、HyperFrames、Motion Canvas、Three.js 动效仓库，自动抽离参数并一键生成适配 Claude Code / Cursor / Codex 的结构化 Remix 提示词。
- **全栈商业化运营与 RBAC 后台（`/me`、`/admin`）**：JWT + RBAC（`admin` / `editor` / `user`）、Free/Pro/SVIP 三档会员与优先级并发队列、Redis Bitmap 每日签到与补签配额、兑换码与订单流水、多模型 OpenAI 兼容路由与后台 Prompt 热配置（`/admin/ai`）、用户作品审核与幂等退分（`/admin/works`）、可插拔本地/S3 存储，以及带 SSE 实时进度与定时调度的异步 GitHub 采集器。

---

## 双引擎工作台预设

### 1. V2.0 AI 3D 导演风格（`Three.js WebGL · 多线程并发`）

| 风格 ID | 风格名称 | 分类 | 真 3D 空间与电影运镜特征 |
| :--- | :--- | :--- | :--- |
| `3d-cyber-city` | **3D 赛博数据都市** | 3D 穿行 | 64 座 PBR 金属霓虹摩天塔 + 深空雾 + 260 颗光流粒子 + 低空穿行/摇臂拉升/环绕 + 2.39:1 宽银幕字幕 |
| `3d-obsidian-product` | **暗黑金属 3D 雕塑** | 3D 发布会 | 棚拍三点轮廓光 + 抛光金属扭结/晶体线框 + 3 条悬浮金属轨道环 + 发布会慢速环绕推镜 |
| `3d-isometric-world` | **等距 3D 微缩架构** | 3D 科普 | 5×5 弹性拔起立体建筑矩阵 + 发光核心节点 + 3D 贝塞尔弧线脉冲数据光球 + 真实投射阴影 |
| `3d-popup-stage` | **3D 立体书折叠舞台** | 3D 纸艺 | 暖纸桌面 + 5 层绕底边 X 轴 90° 依次弹起立起来的实体折页 + 暖阳长阴影 + 12fps 定格手拍微抖动 |

### 2. 极速标准 2D 模板（`Canvas 2D · 60fps`）

| 模板 ID | 模板名称 | 分类 | 画幅 | 核心动效特征 |
| :--- | :--- | :--- | :---: | :--- |
| `popup-quote` | **定格纸艺金句卡** | 场景叙事 | `16:9` | 离屏点阵纸纹底图 + 悬浮圆角金句卡 + 高亮底条 + 可选右侧参考图 |
| `data-pulse` | **科技风数据增长卡片** | 信息图解 | `16:9` | 自动提取口播关键数值，支持 Count-Up 数字滚动增长与动态柱状图 |
| `tiktok-kinetic` | **竖屏口播高亮字幕** | 文字排版 | `9:16` | 适配抖音/小红书/视频号竖屏大字节奏 + 首行关键词高亮框 |
| `split-comparison` | **双栏对比卡片** | 信息图解 | `16:9` | 自动识别对比句式拆分左右两栏，双向对撞滑入 + 中央 `VS` 脉冲徽章 |
| `story-timeline` | **演进节点时间轴** | 场景叙事 | `16:9` | 自动提取年份/步骤节点标签，顶部横向进度光束逐幕点亮 |
| `audiogram-wave` | **播客声波字幕卡** | 文字排版 | `1:1` | 旋转黑胶/封面圆盘 + 32 柱对称律动音频波形 + 高亮播客字幕卡 |
| `pixel-dialogue` | **像素角色对话框** | 场景叙事 | `16:9` | 支持 `角色：台词` 语法；16-bit 星夜舞台 + 眨眼张嘴像素小人 + RPG 打字机对话框 |

---

## 系统架构

```mermaid
flowchart LR
    Web["Next.js 15 前端<br/>(Three.js 3D 隔离沙箱 + Canvas 2D 播放器 + 7 格式与 film.html 导出)"]
    API["Python FastAPI 后端<br/>(多线程 3D 导演 + RBAC + 会员签到 + 优先级队列 + SSE)"]
    DB[("SQLite / SQLAlchemy 2.0")]
    Redis[("可选 Redis<br/>(Bitmap 签到 + 权益缓存)")]
    LLM["多模型 LLM 路由<br/>(OpenAI 兼容 + Prompt 热配)"]
    Crawler["异步 GitHub 采集引擎<br/>(SSE 推送 + 定时调度)"]

    Web -->|"/api/v1/* 与 /uploads/*"| API
    API --> DB
    API --> Redis
    API --> LLM
    API --> Crawler
    Crawler -->|"GitHub REST API"| GH["GitHub 公开动效仓库"]
```

---

## 快速开始

### 方式一：Docker Compose 一键启动（推荐）

```bash
git clone https://github.com/xfwlwork/motion-copy.git
cd motion-copy
docker compose up --build
```

启动后访问：
- 前端应用：`http://localhost:3000`
- AI 3D 导演模式：`http://localhost:3000/workbench?mode=director`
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
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

#### 2. 启动 Next.js 前端（`http://localhost:3000`）

```bash
cp .env.example .env.local
npm ci
npm run dev
```

*(可选)* 若升级了 `three` 依赖，可一键重新生成沙箱离线运行时：
```bash
npm run vendor:three
```

---

## 环境变量说明

环境变量按职责拆分为两份文件，**不再重复配置**：

### 根目录（本地 `.env.local` / Docker `.env`）—— 前端连接与共享外部凭据

| 变量名 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `BACKEND_ORIGIN` | `http://127.0.0.1:8000` | FastAPI 后端地址（Docker 场景下为 `http://backend:8000`） |
| `LLM_API_BASE_URL` | `https://api.openai.com/v1` | OpenAI 兼容模型接口地址（供 AI 3D 导演、工作台拆镜、AI 帮写与仓库总结使用） |
| `LLM_API_KEY` | *(留空)* | 可选，OpenAI 兼容接口密钥；留空时自动降级为确定性 3D/2D 风格引擎 |
| `LLM_MODEL` | `gpt-4o-mini` | 默认模型名称（亦可在 `/admin/ai` 后台动态配置多模型池） |
| `LLM_TIMEOUT_SECONDS` | `25` | 后端模型调用超时时间（秒） |
| `GITHUB_TOKEN` | *(留空)* | 可选 GitHub Token，提高公开仓库采集与搜索 API 速率上限 |

### 后端（`backend/.env`）—— 数据库、鉴权、Redis 与存储

| 变量名 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `DATABASE_URL` | `sqlite:///./data/motioncopy.db` | SQLAlchemy 数据库连接串 |
| `APP_TIMEZONE` | `Asia/Shanghai` | 业务时区（用于每日签到与连续签到天数判定） |
| `REDIS_URL` / `REDIS_ENABLED` | *(留空)* / `true` | 可选 Redis 地址，加速 Bitmap 签到与热点权益缓存（未配置时自动降级内存+DB） |
| `JWT_SECRET` | 本地自动生成并持久化 | JWT 签名密钥（**生产环境务必显式配置强随机密钥**） |
| `JWT_EXPIRE_HOURS` | `168` | Token 有效期（小时） |
| `CORS_ORIGINS` | `http://localhost:3000,http://127.0.0.1:3000` | 允许跨域的前端域名，多个用英文逗号分隔 |
| `ALLOW_PUBLIC_ADMIN_BOOTSTRAP` | `true` | **公网部署强烈建议设为 `false`**，防止首位注册被抢占管理员 |
| `SEED_ADMIN_PASSWORD` | *(留空)* | 首次启动且无管理员时预置管理员密码（配合 `SEED_ADMIN_USERNAME` / `SEED_ADMIN_EMAIL`） |
| `STORAGE_BACKEND` | `local` | 媒体存储后端：`local`（本地磁盘）或 `s3`（兼容 **MinIO / Cloudflare R2 / 阿里云 OSS / 腾讯云 COS / AWS S3**） |
| `S3_ENDPOINT_URL` / `S3_BUCKET` / `S3_REGION` | *(留空)* | S3 兼容端点地址、存储桶与区域 |
| `S3_ACCESS_KEY` / `S3_SECRET_KEY` | *(留空)* | 对象存储访问密钥 |
| `S3_PUBLIC_BASE_URL` / `S3_FORCE_PATH_STYLE` | *(留空)* / `true` | 公开访问/CDN 域名前缀（Canvas 导出需开启 Bucket CORS）与路径风格开关 |

---

## 首次使用管理员后台

- 系统严禁硬编码默认密码。
- **本地体验**：首次启动后点击左侧栏注册的**首位账号**会自动获得 `admin` 超级管理员 + `svip` 权限，解锁全部后台模块（内容审核、用户作品管控、AI 模型与 Prompt 配置、会员与签到规则、采集调度）。
- **公网生产部署**：请务必先在环境变量中设置 `ALLOW_PUBLIC_ADMIN_BOOTSTRAP=false` 与 `SEED_ADMIN_PASSWORD`。

---

## 运行自动化测试

```bash
# 前端类型检查与生产构建
npm run typecheck
npm run build

# 全量 11 套后端回归测试（macOS / Linux）
PYTHONPATH=backend LLM_API_KEY=" " bash -c 'for f in backend/tests/test_*.py; do python "$f" || exit 1; done'
```

**Windows (PowerShell)：**
```powershell
$env:PYTHONPATH = "backend"
$env:LLM_API_KEY = " "
Get-ChildItem backend/tests/test_*.py | ForEach-Object { python $_.FullName; if ($LASTEXITCODE -ne 0) { throw "Test failed: $_" } }
```

---

## 第三方资产与开源声明

- 本仓库对索引的第三方开源动效仓库仅分发**结构化元数据**（`data/templates.json`），`public/media/` 下的预览媒体文件不纳入 Git 跟踪，版权归原作者所有。
- `public/vendor/three.min.js` 由 MIT 协议的 [`three`](https://github.com/mrdoob/three.js) 打包生成，用于保障隔离沙箱的离线零外联 3D 运行能力。

---

## 开源协议

基于 [MIT License](./LICENSE) 开源。
