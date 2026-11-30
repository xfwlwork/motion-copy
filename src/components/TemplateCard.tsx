"use client";

import Link from "next/link";
import {
  ArrowUpRight,
  Clock,
  Film,
  Layers,
  Scale,
  SlidersHorizontal,
  Sparkles,
  Star,
} from "lucide-react";
import type { TemplateRecord } from "@/types/template";

const FRAMEWORK_LABELS: Record<TemplateRecord["framework"], string> = {
  hyperframes: "HyperFrames",
  remotion: "Remotion",
  "motion-canvas": "Motion Canvas",
  threejs: "Three.js",
  "web-animation": "Web Motion",
};

const FRAMEWORK_STYLES: Record<TemplateRecord["framework"], string> = {
  hyperframes: "border-amber-400/40 bg-amber-400/15 text-amber-200",
  remotion: "border-sky-400/40 bg-sky-400/15 text-sky-200",
  "motion-canvas": "border-violet-400/40 bg-violet-400/15 text-violet-200",
  threejs: "border-emerald-400/40 bg-emerald-400/15 text-emerald-200",
  "web-animation": "border-zinc-500/40 bg-zinc-500/15 text-zinc-200",
};

export function TemplateCard({ template }: { template: TemplateRecord }) {
  const mediaSrc = template.media.localPath || template.media.sourceUrl;
  const hasVisualMedia =
    (template.media.status === "ready" || template.media.status === "external_only") &&
    Boolean(mediaSrc);

  return (
    <article className="group relative flex flex-col overflow-hidden rounded-2xl border border-zinc-800/90 bg-zinc-950/80 transition duration-200 hover:-translate-y-0.5 hover:border-zinc-700 hover:shadow-[0_12px_40px_-15px_rgba(245,158,11,0.2)]">
      {/* 顶部 16:9 效果预览区 */}
      <Link
        href={`/templates/${template.slug}`}
        className="relative block aspect-video w-full overflow-hidden border-b border-zinc-800/80 bg-zinc-900"
      >
        {hasVisualMedia && template.media.kind === "video" ? (
          <video
            src={mediaSrc}
            muted
            loop
            playsInline
            autoPlay
            preload="metadata"
            className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]"
          />
        ) : hasVisualMedia &&
          (template.media.kind === "gif" || template.media.kind === "image") ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={mediaSrc}
            alt={template.title}
            className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]"
          />
        ) : (
          /* 无现成视频时：展示结构化工程蓝图预览卡片 */
          <div className="relative flex h-full w-full flex-col justify-between bg-[radial-gradient(ellipse_at_top_right,_rgba(245,158,11,0.16),_rgba(9,9,11,0.96)_65%)] p-4">
            <div className="flex items-center justify-between text-[11px] font-mono text-zinc-400">
              <span className="inline-flex items-center gap-1 rounded-full border border-amber-400/30 bg-amber-400/10 px-2 py-0.5 text-amber-200">
                <Film className="h-3 w-3" />
                待渲染预览 · 含完整代码
              </span>
              {template.width && template.height ? (
                <span>
                  {template.width}×{template.height}
                </span>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <p className="font-mono text-[11px] uppercase tracking-wider text-zinc-500">
                {template.repoFullName}
              </p>
              <p className="line-clamp-2 text-sm font-semibold text-zinc-100">
                {template.title}
              </p>
              {template.variables.length > 0 && (
                <div className="flex flex-wrap gap-1 pt-1">
                  {template.variables.slice(0, 4).map((v) => (
                    <span
                      key={v.id}
                      className="rounded border border-zinc-700/80 bg-zinc-900/90 px-1.5 py-0.5 font-mono text-[10px] text-zinc-300"
                    >
                      {v.id}
                    </span>
                  ))}
                  {template.variables.length > 4 && (
                    <span className="rounded border border-zinc-800 px-1.5 py-0.5 font-mono text-[10px] text-zinc-500">
                      +{template.variables.length - 4}
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {/* 左上角框架徽章 */}
        <div className="pointer-events-none absolute left-3 top-3 flex items-center gap-1.5">
          <span
            className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium backdrop-blur-md ${FRAMEWORK_STYLES[template.framework]}`}
          >
            {FRAMEWORK_LABELS[template.framework]}
          </span>
          {template.media.kind === "video" && hasVisualMedia && (
            <span className="rounded-full border border-emerald-400/35 bg-black/65 px-2 py-0.5 text-[10px] font-mono text-emerald-300 backdrop-blur-md">
              MP4
            </span>
          )}
          {template.media.kind === "gif" && hasVisualMedia && (
            <span className="rounded-full border border-sky-400/35 bg-black/65 px-2 py-0.5 text-[10px] font-mono text-sky-300 backdrop-blur-md">
              GIF
            </span>
          )}
        </div>

        {/* 右下角规格芯片 */}
        {(template.aspectRatio || template.durationSec) && (
          <div className="pointer-events-none absolute bottom-2.5 right-2.5 flex items-center gap-1.5 rounded-lg border border-zinc-700/70 bg-black/75 px-2 py-0.5 font-mono text-[11px] text-zinc-200 backdrop-blur-md">
            {template.aspectRatio && <span>{template.aspectRatio}</span>}
            {template.aspectRatio && template.durationSec && (
              <span className="text-zinc-600">·</span>
            )}
            {template.durationSec && (
              <span className="inline-flex items-center gap-1">
                <Clock className="h-3 w-3 text-amber-300" />
                {template.durationSec}s
              </span>
            )}
          </div>
        )}
      </Link>

      {/* 内容主体 */}
      <div className="flex flex-1 flex-col justify-between p-4">
        <div className="space-y-2.5">
          <div className="flex items-start justify-between gap-2">
            <Link
              href={`/templates/${template.slug}`}
              className="line-clamp-2 text-base font-semibold leading-snug text-zinc-100 transition group-hover:text-amber-300"
            >
              {template.title}
            </Link>
            <Link
              href={`/templates/${template.slug}`}
              aria-label={`查看 ${template.title}`}
              className="mt-0.5 shrink-0 rounded-lg border border-zinc-800 p-1.5 text-zinc-400 transition hover:border-amber-400/50 hover:text-amber-200"
            >
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          <p className="line-clamp-2 text-xs leading-relaxed text-zinc-400">
            {template.summary}
          </p>

          {/* 分类与技术栈标签 */}
          <div className="flex flex-wrap gap-1.5 pt-0.5">
            {template.categories.slice(0, 2).map((cat) => (
              <span
                key={cat}
                className="rounded-md bg-zinc-900 px-2 py-0.5 text-[11px] text-zinc-300"
              >
                {cat}
              </span>
            ))}
            {template.techStack.slice(0, 2).map((tech) => (
              <span
                key={tech}
                className="rounded-md border border-zinc-800 px-2 py-0.5 font-mono text-[10px] text-zinc-400"
              >
                {tech}
              </span>
            ))}
          </div>
        </div>

        {/* 底部元信息栏 */}
        <div className="mt-4 flex items-center justify-between border-t border-zinc-900 pt-3 text-[11px] text-zinc-400">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1 font-mono">
              <Star className="h-3 w-3 text-amber-400" />
              {template.stars}
            </span>
            <span
              className="inline-flex items-center gap-1"
              title="已抽取的可调参数数量"
            >
              <SlidersHorizontal className="h-3 w-3 text-zinc-500" />
              {template.variables.length} 参数
            </span>
            {template.compositions.length > 0 && (
              <span
                className="inline-flex items-center gap-1"
                title="检测到的合成/轨道数量"
              >
                <Layers className="h-3 w-3 text-zinc-500" />
                {template.compositions.length} 合成
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            <span
              className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10px] ${
                template.license
                  ? "bg-emerald-500/10 text-emerald-300"
                  : "bg-zinc-800/90 text-zinc-400"
              }`}
            >
              <Scale className="h-2.5 w-2.5" />
              {template.license ?? "未声明协议"}
            </span>
          </div>
        </div>
      </div>

      {/* 底部快速提示 */}
      <Link
        href={`/templates/${template.slug}#remix`}
        className="flex items-center justify-center gap-1.5 border-t border-zinc-900 bg-zinc-900/40 py-2 text-xs font-medium text-zinc-300 transition hover:bg-amber-400/10 hover:text-amber-200"
      >
        <Sparkles className="h-3.5 w-3.5 text-amber-400" />
        查看参数并一键 Remix
      </Link>
    </article>
  );
}
