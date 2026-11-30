# MotionCopy

从 GitHub 自动发现、结构化抽取并展示 **Vibe Motion** 开源动效模板（支持 **HyperFrames / Remotion / Motion Canvas / Three.js**）。

- 传统 Vibe Motion：`找参考 → AI 从零代码复刻 → Remix 内容`
- **MotionCopy**：`找参考 → 直接拿结构化开源模板与参数 → Remix 内容`

## 核心功能（MVP v0.1）

1. **多框架结构化抽取**
   - **HyperFrames**：解析 `hyperframes.json`、`index.html`（含 `data-composition-variables`、分辨率、时长、音轨/字幕轨）、`BRIEF.md`（YAML Frontmatter 与创作意图）。
   - **Remotion**：解析 `package.json`、`Root.tsx` / `Video.tsx` 中的 `<Composition>` 与 `defaultProps`。
2. **效果视频 / 动图采集**
   - 自动提取源仓库 README、Releases 与目录中的 `.mp4` / `.webm` / `.gif` / 封面图，轻量文件缓存至 `public/media/`，无现成视频的仓库标记渲染队列并附带标准渲染命令。
3. **标题总结与一键 AI Remix Prompt**
   - 支持配置 OpenAI 兼容 LLM 接口自动生成中文标题与卖点；未配置 API Key 时走确定性规则引擎降级，零外部依赖即可运行。
4. **定时自动同步**
   - 内置 `.github/workflows/sync-templates.yml`，支持每日定时搜索 GitHub 并增量提交更新。

## 本地运行

```bash
# 1. 安装依赖
npm install

# 2. 手动抓取单个 GitHub 仓库
npm run ingest:repo -- https://github.com/nolangz/popup-book-constraints

# 3. 批量自动发现并同步 GitHub 动效模板
npm run sync:github

# 4. 启动本地展示站（http://localhost:3000）
npm run dev
```

> Windows PowerShell 若默认限制 `npm.ps1`，直接使用 `npm.cmd`（例如 `npm.cmd run dev`）即可。
