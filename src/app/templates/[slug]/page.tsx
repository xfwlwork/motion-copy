import Link from "next/link";
import { notFound } from "next/navigation";
import {
  ArrowLeft,
  Clock,
  Code2,
  ExternalLink,
  FileCode2,
  Film,
  Layers,
  Music,
  Scale,
  Star,
  Subtitles,
  Terminal,
  Type,
} from "lucide-react";
import { getTemplateBySlug } from "@/lib/store";
import { CopyButton } from "@/components/CopyButton";
import { RemixStudio } from "@/components/RemixStudio";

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
    <div className="min-h-screen bg-[#F7F5F0] text-[#181818]">
      {/* 顶部返回栏 */}
      <header className="sticky top-0 z-30 border-b border-[#E8E4DB] bg-[#F7F5F0]/92 backdrop-blur-md">
        <div className="mx-auto flex h-[64px] max-w-[1160px] items-center justify-between px-5 sm:px-8">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 rounded-full border border-[#DFDAD0] bg-white px-3.5 py-1.5 text-xs font-medium text-[#181818] transition hover:border-[#181818]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            返回动效广场
          </Link>

          <div className="flex items-center gap-2">
            <a
              href={template.repoUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-full bg-[#181818] px-4 py-1.5 text-xs font-semibold text-white transition hover:bg-[#2E2E2E]"
            >
              GitHub 源仓库
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1160px] px-5 pb-20 pt-8 sm:px-8">
        {/* 头部标题与元信息 */}
        <section className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-full bg-[#C5F038] px-3 py-0.5 text-xs font-semibold text-[#181818]">
              <Code2 className="h-3.5 w-3.5" />
              {template.framework}
            </span>
            {template.categories.map((cat) => (
              <span
                key={cat}
                className="rounded-full bg-[#EAE6DC] px-3 py-0.5 text-xs font-medium text-[#4A4741]"
              >
                {cat}
              </span>
            ))}
            <span
              className={`inline-flex items-center gap-1 rounded-full border px-3 py-0.5 font-mono text-xs ${
                template.license
                  ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                  : "border-[#DFDAD0] bg-white text-[#6B6860]"
              }`}
            >
              <Scale className="h-3 w-3" />
              {template.license ?? "未声明开源协议（商用前请确认授权）"}
            </span>
          </div>

          <h1 className="text-2xl font-extrabold tracking-tight text-[#181818] sm:text-3xl">
            {template.title}
          </h1>
          <p className="max-w-3xl text-sm leading-relaxed text-[#5E5B53]">
            {template.summary}
          </p>

          <div className="flex flex-wrap items-center gap-4 pt-1 text-xs text-[#6B6860] tabular-nums">
            <span className="font-mono font-medium text-[#181818]">
              {template.repoFullName}
            </span>
            <span className="inline-flex items-center gap-1 font-mono">
              <Star className="h-3.5 w-3.5 text-[#181818]" />
              {template.stars} stars
            </span>
            {template.width && template.height && (
              <span className="font-mono">
                {template.width}×{template.height} ({template.aspectRatio})
              </span>
            )}
            {template.durationSec && (
              <span className="inline-flex items-center gap-1 font-mono">
                <Clock className="h-3.5 w-3.5" />
                {template.durationSec}s
              </span>
            )}
            {template.fps && <span className="font-mono">{template.fps} fps</span>}
          </div>
        </section>

        {/* 主体两栏：左栏预览与工程信息，右栏共享交互式 RemixStudio */}
        <div className="mt-8 grid gap-6 lg:grid-cols-12">
          <div className="space-y-6 lg:col-span-6">
            <section className="overflow-hidden rounded-3xl border border-[#E5E1D8] bg-white shadow-xs">
              <div className="flex min-h-[260px] w-full items-center justify-center bg-[#EFECE6]">
                {hasVisualMedia && template.media.kind === "video" ? (
                  <video
                    src={mediaSrc}
                    controls
                    autoPlay
                    loop
                    muted
                    playsInline
                    className="max-h-[460px] w-full bg-[#181818] object-contain"
                  />
                ) : hasVisualMedia &&
                  (template.media.kind === "gif" ||
                    template.media.kind === "image") ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={mediaSrc}
                    alt={template.title}
                    className="max-h-[460px] w-full bg-[#181818] object-contain"
                  />
                ) : (
                  <div className="flex w-full flex-col items-center justify-center bg-[linear-gradient(145deg,#FBF4E9_0%,#F3E9D8_60%,#EAE0CC_100%)] px-6 py-12 text-center">
                    <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#181818] text-[#C5F038]">
                      <Film className="h-6 w-6" />
                    </div>
                    <h2 className="mt-3.5 text-base font-bold text-[#181818]">
                      源仓库未附带预渲染 MP4（已加入渲染队列）
                    </h2>
                    <p className="mt-1.5 max-w-md text-xs leading-relaxed text-[#5E5B53]">
                      {template.media.note}
                    </p>
                    {template.media.renderCommand && (
                      <div className="mt-4 flex flex-wrap items-center justify-center gap-2 rounded-2xl border border-[#DFDAD0] bg-white px-3.5 py-2 font-mono text-xs text-[#181818]">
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

              <div className="flex flex-wrap items-center gap-4 border-t border-[#ECE8DF] bg-[#FCFBF8] px-5 py-3 text-xs text-[#6B6860]">
                <span className="inline-flex items-center gap-1.5">
                  <Subtitles className="h-3.5 w-3.5" />
                  字幕轨：{template.tracks.hasCaptions ? "支持" : "无"}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Music className="h-3.5 w-3.5" />
                  音频轨：
                  {template.tracks.hasAudio
                    ? `${template.tracks.audioFiles.length} 个音频资源`
                    : "无"}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Type className="h-3.5 w-3.5" />
                  自定义字体：{template.tracks.customFonts.length} 个
                </span>
              </div>
            </section>

            {template.creativeIntent && (
              <section className="rounded-3xl border border-[#E5E1D8] bg-white p-5">
                <h2 className="text-sm font-bold text-[#181818]">
                  创作意图与视觉隐喻（自动抽自 BRIEF.md）
                </h2>
                <p className="mt-2 text-xs leading-relaxed text-[#4A4741]">
                  {template.creativeIntent}
                </p>
              </section>
            )}

            {template.compositions.length > 0 && (
              <section className="rounded-3xl border border-[#E5E1D8] bg-white p-5">
                <h2 className="inline-flex items-center gap-2 text-sm font-bold text-[#181818]">
                  <Layers className="h-4 w-4 text-[#181818]" />
                  合成 / 轨道结构（{template.compositions.length}）
                </h2>
                <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
                  {template.compositions.map((c) => (
                    <div
                      key={c.id}
                      className="rounded-2xl border border-[#ECE8DF] bg-[#FAF8F4] p-3.5 text-xs"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono font-bold text-[#181818]">
                          {c.id}
                        </span>
                        {c.trackKind && (
                          <span className="rounded-full bg-[#C5F038]/60 px-2 py-0.5 font-mono text-[10px] font-semibold text-[#181818]">
                            {c.trackKind}
                          </span>
                        )}
                      </div>
                      <div className="mt-1.5 space-y-0.5 font-mono text-[11px] text-[#6B6860]">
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

            <section className="rounded-3xl border border-[#E5E1D8] bg-white p-5">
              <div className="flex items-center justify-between">
                <h2 className="inline-flex items-center gap-2 text-sm font-bold text-[#181818]">
                  <Terminal className="h-4 w-4 text-[#6B6860]" />
                  本地克隆与运行
                </h2>
                <CopyButton text={cloneCommand} label="复制命令" />
              </div>
              <pre className="mt-3 overflow-x-auto rounded-2xl bg-[#181818] p-3.5 font-mono text-[11px] leading-relaxed text-[#C5F038]">
                {cloneCommand}
              </pre>
            </section>

            <section className="rounded-3xl border border-[#E5E1D8] bg-white p-5">
              <h2 className="inline-flex items-center gap-2 text-sm font-bold text-[#181818]">
                <FileCode2 className="h-4 w-4 text-[#6B6860]" />
                关键源码入口与技术栈
              </h2>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {template.techStack.map((tech) => (
                  <span
                    key={tech}
                    className="rounded-full bg-[#EFECE6] px-2.5 py-0.5 font-mono text-[11px] text-[#3F3D38]"
                  >
                    {tech}
                  </span>
                ))}
              </div>
              <ul className="mt-3 space-y-1.5 font-mono text-xs text-[#6B6860]">
                {template.entryFiles.map((file) => (
                  <li key={file} className="flex items-center justify-between gap-2">
                    <a
                      href={`${template.repoUrl}/blob/${template.defaultBranch}/${file}`}
                      target="_blank"
                      rel="noreferrer"
                      className="truncate text-[#181818] hover:underline hover:decoration-[#C5F038] hover:decoration-2"
                    >
                      {file}
                    </a>
                    <ExternalLink className="h-3 w-3 shrink-0 text-[#6B6860]" />
                  </li>
                ))}
              </ul>
            </section>
          </div>

          <aside id="remix" className="lg:col-span-6">
            <div className="sticky top-[84px]">
              <RemixStudio template={template} enableCopyShortcut />
            </div>
          </aside>
        </div>
      </main>
    </div>
  );
}
