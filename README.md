# MotionCopy · V1.0 全栈版

开源 **Vibe Motion** 动效模板聚合、参数化 Remix 制作与后台审核采集平台（Next.js 前端 + Python FastAPI 后端）。

- **独立产品形态**：左侧可折叠抽屉式导航（`首页` / `广场` / `制作` / `我的` + 权限动态显示的 `后台管理`）。
- **可配置颜色主题**：内置 4 套主题预设（暖纸酸橙 / 暗夜胶片 / 极昼青瓷 / 午夜霓虹）+ 自定义主强调色取色器。
- **Python FastAPI + RBAC 后端**：SQLite（SQLAlchemy 2.0）+ JWT 鉴权 + 角色权限控制（`admin` / `editor` / `user`），支撑广场内容审核编辑、用户管理与 GitHub 采集管理。

## 本地启动（双端）

### 1. 启动 Python FastAPI 后端（`http://127.0.0.1:8000`）
```powershell
cd backend
.\.venv\Scripts\uvicorn.exe app.main:app --host 127.0.0.1 --port 8000
```
Swagger 接口文档：`http://127.0.0.1:8000/docs`

### 2. 启动 Next.js 前端（`http://localhost:3000`）
```powershell
npm.cmd run dev
```
前端通过 `next.config.ts` 自动将 `/api/v1/*` 透明代理至 FastAPI 后端。

## 首次使用管理员后台
- 系统严禁硬编码默认密码。首次启动若尚无管理员账号，点击左侧栏底部「初始化管理员」注册的**首位账号**将自动赋予 `admin` 超级管理员权限，左侧抽屉立即解锁「后台管理（内容审核编辑 / 用户管理 / 采集管理）」。
- 详细架构与演进文档见 [docs/README.md](./docs/README.md)。
