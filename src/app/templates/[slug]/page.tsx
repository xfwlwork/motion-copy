import Link from "next/link";
import { notFound } from "next/navigation";
import {
  ArrowLeft,
  Clock,
  ExternalLink,
  FileCode2,
  Film,
  Layers,
  Music,
  Scale,
  SlidersHorizontal,
  Sparkles,
  Star,
  Subtitles,
  Terminal,
  Type,
} from "lucide-react";
import { getTemplateBySlug } from "@/lib/store";
import { CopyButton } from "@/components/CopyButton";

export const dynamic = "force-dynamic";

export default async function TemplateDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const template = await getTemplateBySlug(slug);

  if (!template) {
    notFound();
  }

  const mediaSrc = template.media.localPath || template.media.sourceUrl;
  const hasVisualMedia =
    (template.media.status === "ready" || template.media.status === "external_only") &&
    Boolean(mediaSrc);

  const cloneCommand = `git clone ${template.repoUrl}.git\ncd ${template.originalName}\nnpm install\n${template.commands.dev?.split("#")[0].trim() || "npm run dev"}`;

  return (
    <main className="mx-auto max-w-6xl px-4 pb-20 pt-6 sm:px-6 lg:px-8">
      {/* 顶部返回导航 */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800/80 pb-4">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-400 transition hover:text-amber-300"
        >
          <ArrowLeft className="h-4 w-4" />
          返回 MotionCopy 模板库
        </Link>

        <div className="flex items-center gap-2">
          <a
            href={template.repoUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-amber-400/60 hover:text-amber-200"
          >
            打开 GitHub 源仓库
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>
      </div>

      {/* 头部标题与核心指标 */}
      <section className="mt-6 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-full border border-amber-400/40 bg-amber-400/15 px-2.5 py-0.5 font-mono text-xs text-amber-200">
            {template.framework}
          </span>
          {template.categories.map((cat) => (
            <span
              key={cat}
              className="rounded-full border border-zinc-800 bg-zinc-900 px-2.5 py-0.5 text-xs text-zinc-300"
            >
              {cat}
            </span>
          ))}
          <span
            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-mono text-xs ${
              template.license
                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                : "border-amber-500/30 bg-amber-500/10 text-amber-200"
            }`}
          >
            <Scale className="h-3 w-3" />
            {template.license ?? "未声明开源协议（商用前请确认授权）"}
          </span>
        </div>

        <h1 className="text-2xl font-bold tracking-tight text-zinc-100 sm:text-3xl">
          {template.title}
        </h1>
        <p className="max-w-3xl text-sm leading-relaxed text-zinc-300">
          {template.summary}
        </p>

        <div className="flex flex-wrap items-center gap-4 pt-1 text-xs text-zinc-400">
          <span className="font-mono text-zinc-300">{template.repoFullName}</span>
          <span className="inline-flex items-center gap-1 font-mono">
            <Star className="h-3.5 w-3.5 text-amber-400" />
            {template.stars} stars
          </span>
          {template.width && template.height && (
            <span className="font-mono">
              {template.width}×{template.height} ({template.aspectRatio})
            </span>
          )}
          {template.durationSec && (
            <span className="inline-flex items-center gap-1 font-mono">
              <Clock className="h-3.5 w-3.5 text-zinc-500" />
              {template.durationSec}s
            </span>
          )}
          {template.fps && <span className="font-mono">{template.fps} fps</span>}
        </div>
      </section>

      {/* 主体两栏布局 */}
      <div className="mt-7 grid gap-6 lg:grid-cols-12">
        {/* 左栏：视频展示 + 结构化变量 + 创作思路 */}
        <div className="space-y-6 lg:col-span-7">
          {/* 效果视频 / 媒体预览容器 */}
          <section className="overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-950">
            <div className="aspect-video w-full bg-zinc-900">
              {hasVisualMedia && template.media.kind === "video" ? (
                <video
                  src={mediaSrc}
                  controls
                  autoPlay
                  loop
                  muted
                  playsInline
                  className="h-full w-full object-contain bg-black"
                />
              ) : hasVisualMedia &&
                (template.media.kind === "gif" ||
                  template.media.kind === "image") ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={mediaSrc}
                  alt={template.title}
                  className="h-full w-full object-contain bg-black"
                />
              ) : (
                <div className="flex h-full flex-col items-center justify-center bg-[radial-gradient(circle_at_center,_rgba(245,158,11,0.14),_rgba(9,9,11,0.98)_70%)] p-6 text-center">
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-amber-400/40 bg-amber-400/10 text-amber-300">
                    <Film className="h-6 w-6" />
                  </div>
                  <h2 className="mt-3 text-base font-semibold text-zinc-100">
                    源仓库未附带预渲染 MP4（已加入渲染队列）
                  </h2>
                  <p className="mt-1.5 max-w-md text-xs leading-relaxed text-zinc-400">
                    {template.media.note}
                  </p>
                  {template.media.renderCommand && (
                    <div className="mt-4 flex items-center gap-2 rounded-xl border border-zinc-800 bg-black/70 px-3 py-2 font-mono text-xs text-amber-200">
                      <code>{template.media.renderCommand}</code>
                      <CopyButton
                        text={template.media.renderCommand.split("#")[0].trim()}
                        label="复制渲染命令"
                      />
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* 音轨/字幕/字体能力栏 */}
            <div className="flex flex-wrap items-center gap-3 border-t border-zinc-800/80 bg-zinc-950 px-4 py-3 text-xs text-zinc-400">
              <span className="inline-flex items-center gap-1.5">
                <Subtitles className="h-3.5 w-3.5 text-zinc-500" />
                字幕轨：{template.tracks.hasCaptions ? "支持" : "无"}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Music className="h-3.5 w-3.5 text-zinc-500" />
                音频轨：
                {template.tracks.hasAudio
                  ? `${template.tracks.audioFiles.length} 个音频资源`
                  : "无"}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Type className="h-3.5 w-3.5 text-zinc-500" />
                自定义字体：{template.tracks.customFonts.length} 个
              </span>
            </div>
          </section>

          {/* 创作思路（来自 BRIEF.md / README） */}
          {template.creativeIntent && (
            <section className="rounded-2xl border border-zinc-800 bg-zinc-950/70 p-5">
              <h2 className="text-sm font-semibold text-zinc-100">
                创作意图与视觉隐喻（自动抽自 BRIEF.md）
              </h2>
              <p className="mt-2 text-xs leading-relaxed text-zinc-300">
                {template.creativeIntent}
              </p>
            </section>
          )}

          {/* 结构化可调变量表 */}
          <section className="rounded-2xl border border-zinc-800 bg-zinc-950/70 p-5">
            <div className="flex items-center justify-between">
              <h2 className="inline-flex items-center gap-2 text-sm font-semibold text-zinc-100">
                <SlidersHorizontal className="h-4 w-4 text-amber-400" />
                结构化可调参数（{template.variables.length} 项）
              </h2>
              <span className="font-mono text-[11px] text-zinc-500">
                自动解析自模板源码
              </span>
            </div>

            {template.variables.length === 0 ? (
              <p className="mt-3 text-xs text-zinc-400">
                未在入口文件中检测到显式声明的 Composition Variables / defaultProps，建议直接结合右侧 Remix Prompt 让 AI 扫描源码替换内容。
              </p>
            ) : (
              <div className="mt-3 overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-zinc-800 text-zinc-400">
                      <th className="py-2 pr-3 font-medium">变量 ID</th>
                      <th className="py-2 pr-3 font-medium">含义 / 标签</th>
                      <th className="py-2 pr-3 font-medium">类型</th>
                      <th className="py-2 font-medium">默认值与范围</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-900">
                    {template.variables.map((v) => (
                      <tr key={v.id}>
                        <td className="py-2.5 pr-3 font-mono text-amber-200">
                          {v.id}
                        </td>
                        <td className="py-2.5 pr-3 text-zinc-200">{v.label}</td>
                        <td className="py-2.5 pr-3 font-mono text-zinc-400">
                          {v.type}
                        </td>
                        <td className="py-2.5 font-mono text-zinc-300">
                          {v.defaultValue !== undefined
                            ? String(v.defaultValue)
                            : "-"}
                          {v.min !== undefined && v.max !== undefined
                            ? ` (${v.min} ~ ${v.max})`
                            : ""}
                          {v.options && v.options.length > 0
                            ? ` [${v.options.map((o) => o.value).join(" / ")}]`
                            : ""}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* 合成/组件轨道清单 */}
          {template.compositions.length > 0 && (
            <section className="rounded-2xl border border-zinc-800 bg-zinc-950/70 p-5">
              <h2 className="inline-flex items-center gap-2 text-sm font-semibold text-zinc-100">
                <Layers className="h-4 w-4 text-sky-400" />
                合成 / 轨道结构（{template.compositions.length}）
              </h2>
              <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
                {template.compositions.map((c) => (
                  <div
                    key={c.id}
                    className="rounded-xl border border-zinc-800/80 bg-zinc-900/50 p-3 text-xs"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono font-semibold text-zinc-100">
                        {c.id}
                      </span>
                      {c.trackKind && (
                        <span className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] text-zinc-300">
                          {c.trackKind}
                        </span>
                      )}
                    </div>
                    <div className="mt-1.5 space-y-0.5 font-mono text-[11px] text-zinc-400">
                      {c.width && c.height && (
                        <div>
                          尺寸：{c.width}×{c.height}
                        </div>
                      )}
                      {c.durationSec && <div>时长：{c.durationSec}s</div>}
                      {c.sourceFile && <div>源码：{c.sourceFile}</div>}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>

        {/* 右栏：一键 Remix Prompt + 快速启动命令 + 源码结构 */}
        <aside className="space-y-6 lg:col-span-5">
          {/* 一键复制 AI Remix Prompt */}
          <section
            id="remix"
            className="rounded-2xl border border-amber-400/35 bg-gradient-to-b from-amber-400/10 to-zinc-950 p-5"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="inline-flex items-center gap-2 text-sm font-semibold text-amber-200">
                <Sparkles className="h-4 w-4" />
                一键 AI Remix 提示词
              </h2>
              <CopyButton
                text={template.remixPrompt}
                label="复制 Prompt"
                copiedLabel="已复制 Prompt"
              />
            </div>
            <p className="mt-1.5 text-xs text-zinc-400">
              直接粘贴到 Claude Code / Cursor / Antigravity，跳过手搓复刻，直接基于该模板替换你的内容。
            </p>
            <pre className="mt-3 max-h-80 overflow-auto whitespace-pre-wrap rounded-xl border border-zinc-800 bg-black/70 p-3.5 font-mono text-[11px] leading-relaxed text-zinc-200">
              {template.remixPrompt}
            </pre>
          </section>

          {/* 本地拉取与运行命令 */}
          <section className="rounded-2xl border border-zinc-800 bg-zinc-950/70 p-5">
            <div className="flex items-center justify-between">
              <h2 className="inline-flex items-center gap-2 text-sm font-semibold text-zinc-100">
                <Terminal className="h-4 w-4 text-zinc-400" />
                本地克隆与运行
              </h2>
              <CopyButton text={cloneCommand} label="复制命令" />
            </div>
            <pre className="mt-3 overflow-x-auto rounded-xl border border-zinc-800 bg-black/70 p-3.5 font-mono text-[11px] leading-relaxed text-emerald-300">
              {cloneCommand}
            </pre>
          </section>

          {/* 核心文件与技术栈 */}
          <section className="rounded-2xl border border-zinc-800 bg-zinc-950/70 p-5">
            <h2 className="inline-flex items-center gap-2 text-sm font-semibold text-zinc-100">
              <FileCode2 className="h-4 w-4 text-zinc-400" />
              关键源码入口与技术栈
            </h2>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {template.techStack.map((tech) => (
                <span
                  key={tech}
                  className="rounded-md border border-zinc-800 bg-zinc-900 px-2 py-0.5 font-mono text-[11px] text-zinc-300"
                >
                  {tech}
                </span>
              ))}
            </div>
            <ul className="mt-3 space-y-1.5 font-mono text-xs text-zinc-400">
              {template.entryFiles.map((file) => (
                <li key={file} className="flex items-center justify-between">
                  <a
                    href={`${template.repoUrl}/blob/${template.defaultBranch}/${file}`}
                    target="_blank"
                    rel="noreferrer"
                    className="truncate text-zinc-300 hover:text-amber-300 hover:underline"
                  >
                    {file}
                  </a>
                  <ExternalLink className="h-3 w-3 shrink-0 text-zinc-600" />
                </li>
              ))}
            </ul>
          </section>
        </aside>
      </div>
    </main>
  );
}
