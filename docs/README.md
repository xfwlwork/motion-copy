# MotionCopy 设计文档索引与版本演进台账

本目录用于沉淀 MotionCopy 各阶段的产品定位、UI 交互分析、架构设计、数据模型、接口契约与关键架构决策（ADR），随代码仓库一并接受 Git 版本管理，确保每一次大改版都可回溯。

## 版本演进台账

| 版本 | 状态 | 核心里程碑 | 对应文档 / Git 基线 |
| :--- | :--- | :--- | :--- |
| **V0.1** | 已完成 | 初代 MVP：GitHub 多框架抓取（HyperFrames / Remotion）、结构化参数抽取、本地 JSON 存储与暗黑展示站 | `e5f5f1f` ~ `c1ba158` |
| **V0.2** | 已完成 | 参考 motionface.cc 改版暖纸白 + 酸橙绿画廊视觉、5 大创作者场景分类、可播放 Hero 流程图与卡片快捷菜单 | `b4e63f9` ~ `73661d4` |
| **V0.3** | 已完成 | 交互式 Remix 工作台（Diff 成品 Prompt，0 占位符）、侧滑预览抽屉、行优先瀑布流、URL 筛选、Logo 过滤与三步收录向导 | [v0.3-ui-audit-and-redesign.md](./v0.3-ui-audit-and-redesign.md) (`288e8b1` ~ `53de3b9`) |
| **V1.0** | 已完成 | 建立独立产品形态：左侧可折叠抽屉导航（首页/广场/制作/我的）、可配置颜色主题、Python FastAPI 后端、RBAC 权限后台管理（内容审核编辑 / 用户管理 / 采集管理） | [v1.0-architecture-and-ui-design.md](./v1.0-architecture-and-ui-design.md) (`590d178` ~ `1ea6ded`) |
| **V1.1** | 已完成 | 异步非阻塞采集队列、实时进度看板（SSE + 轮询兜底）、结构化过程日志与结果明细表、后台可视化定时采集调度与翻页去重扩量 | [v1.1-async-crawler-and-scheduler.md](./v1.1-async-crawler-and-scheduler.md) (`20fa9fc` ~ `904c91d`) |
| **V1.2** | 已完成 | 新增《工作台》在线异步小动效生成空间（选模板/导口播与参考图/快速·SVIP·极速三档优先级队列/在线观看与局部改字/WebM 导出）、积分账本管理与会员拦截风控 | [v1.2-workbench-credits-and-membership.md](./v1.2-workbench-credits-and-membership.md) (`ea8cf45` ~ `3c82c1c`) |
| **V1.3** | 已完成 | 全站极简 Bento 标本视觉重构：浅雾灰画布 + 纯白大圆角悬浮卡 + 黑底序号胶囊 + 迷你实时动效舞台 + 零冗余文案 | [v1.3-minimal-bento-ui-redesign.md](./v1.3-minimal-bento-ui-redesign.md) (`3f37c0c`) |
| **V1.4** | 已完成 | 后台三大管理模块服务端分页查询表格（内容审核 / 用户 / 采集任务与规则）+ 在线动效模板 8 项深度缺陷修复与渲染升级 | [v1.4-admin-pagination-and-motion-fix.md](./v1.4-admin-pagination-and-motion-fix.md) (`db95c4a` ~ `7a5ac61`) |
| **V1.5** | 已完成 | 后台新增「用户作品管理（`/admin/works`）」：多维筛选分页表格、60fps 在线 Canvas 预览、精选/屏蔽管控与防重退积分 | [v1.5-admin-user-works.md](./v1.5-admin-user-works.md) (`fda3faa`) |
| **V1.6** | 已完成 | 零依赖纯前端 6 格式成片导出（MP4 / WebM / 自研 GIF89a 动图 / PNG 封面 / SRT 字幕 / JSON 分镜），含进度与取消控制 | [v1.6-multi-format-export.md](./v1.6-multi-format-export.md) |
| **V2.0** | Phase 1 已完成 | 多线程 AI 动效导演引擎：融合 `OpenMotion` 风格基因（`Motion.md`）与品牌套件（Brand Kit）+ `OpenFilm` 纯 Web 单镜 `frame(t)` 隔离沙箱与 `overrides` 人机协同层 | [v2.0-director-engine-architecture.md](./v2.0-director-engine-architecture.md) |
