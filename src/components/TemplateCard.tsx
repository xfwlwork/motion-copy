"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  Code2,
  Copy,
  ExternalLink,
  Link2,
  MoreHorizontal,
  Play,
  SlidersHorizontal,
  Sparkles,
  Star,
} from "lucide-react";
import type { TemplateRecord } from "@/types/template";

interface TemplateCardProps {
  template: TemplateRecord;
  onSelectCategory?: (category: string) => void;
  onToast?: (message: string) => void;
}

const FRAMEWORK_SHORT: Record<TemplateRecord["framework"], string> = {
  hyperframes: "HyperFrames",
  remotion: "Remotion",
  "motion-canvas": "Motion Canvas",
  threejs: "Three.js",
  "web-animation": "Web Motion",
};

function formatDuration(seconds?: number): string | null {
  if (!seconds || !Number.isFinite(seconds)) return null;
  const total = Math.round(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

function getFallbackAspectClass(template: TemplateRecord): string {
  if (template.aspectRatio === "9:16") return "aspect-[9/14]";
  if (template.aspectRatio === "1:1") return "aspect-square";
  return "aspect-[16/10]";
}

export function TemplateCard({
  template,
  onSelectCategory,
  onToast,
}: TemplateCardProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    function handleOutsideClick(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, [menuOpen]);

  const mediaSrc = template.media.localPath || template.media.sourceUrl;
  const hasVisualMedia =
    (template.media.status === "ready" || template.media.status === "external_only") &&
    Boolean(mediaSrc);

  const durationText = formatDuration(template.durationSec);
  const primaryCategory = template.categories[0] ?? "场景叙事";
  const authorInitial = (template.author.login[0] ?? "M").toUpperCase();
  const updatedShort = template.repoUpdatedAt
    ? new Date(template.repoUpdatedAt).toLocaleDateString("zh-CN")
    : "";

  async function copyText(text: string, message: string) {
    try {
      await navigator.clipboard.writeText(text);
      onToast?.(message);
    } catch {
      onToast?.("复制失败，请检查浏览器剪贴板权限");
    } finally {
      setMenuOpen(false);
    }
  }

  return (
    <article className="group relative mb-6 break-inside-avoid">
      {/* 媒体画布区（遵循原素材比例，横/方/竖自然呈现） */}
      <div className="relative overflow-hidden rounded-2xl border border-[#E5E1D8] bg-[#EFECE6] shadow-[0_2px_10px_-6px_rgba(24,24,24,0.12)] transition duration-200 group-hover:border-[#CFC9BC] group-hover:shadow-[0_14px_30px_-18px_rgba(24,24,24,0.28)]">
        <Link href={`/templates/${template.slug}`} className="block w-full">
          {hasVisualMedia && template.media.kind === "video" ? (
            <video
              src={mediaSrc}
              muted
              loop
              playsInline
              autoPlay
              preload="metadata"
              className="block h-auto w-full object-cover transition duration-300 group-hover:scale-[1.02]"
            />
          ) : hasVisualMedia &&
            (template.media.kind === "gif" || template.media.kind === "image") ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={mediaSrc}
              alt={template.title}
              loading="lazy"
              className="block h-auto w-full object-cover transition duration-300 group-hover:scale-[1.02]"
            />
          ) : (
            /* 无现成视频时的纸感工程缩略预览（预留足够上下安全边距，绝不遮挡角标） */
            <div
              className={`relative flex w-full flex-col justify-between bg-[linear-gradient(145deg,#FFFDF8_0%,#F2EFE7_58%,#E9E5DA_100%)] px-4 pb-10 pt-11 ${getFallbackAspectClass(template)}`}
            >
              <div className="space-y-1.5">
                <div className="flex items-center gap-1.5 font-mono text-[10px] text-[#78746B]">
                  <span className="inline-block h-1.5 w-1.5 rounded-full bg-[#181818]" />
                  <span>{FRAMEWORK_SHORT[template.framework]}</span>
                  {template.width && template.height && (
                    <span>
                      · {template.width}×{template.height}
                    </span>
                  )}
                </div>
                <p className="line-clamp-2 text-sm font-semibold leading-snug text-[#181818]">
                  {template.originalName}
                </p>
              </div>

              {template.variables.length > 0 ? (
                <div className="mt-3 flex flex-wrap gap-1">
                  {template.variables.slice(0, 3).map((v) => (
                    <span
                      key={v.id}
                      className="rounded-md border border-[#DFDAD0] bg-white/90 px-1.5 py-0.5 font-mono text-[10px] text-[#4A4741]"
                    >
                      {v.id}
                    </span>
                  ))}
                  {template.variables.length > 3 && (
                    <span className="rounded-md bg-[#E6E2D7] px-1.5 py-0.5 font-mono text-[10px] text-[#6B6860]">
                      +{template.variables.length - 3}
                    </span>
                  )}
                </div>
              ) : (
                <div className="mt-3 flex items-center gap-1 text-[10px] text-[#8B877E]">
                  <span className="h-1.5 w-4 rounded-sm bg-[#D6D1C5]" />
                  <span className="h-1.5 w-4 rounded-sm bg-[#D6D1C5]" />
                  <span className="h-1.5 w-4 rounded-sm bg-[#C5F038]" />
                  <span className="ml-1">待渲染预览</span>
                </div>
              )}
            </div>
          )}

          {/* Hover 居中播放/进入预览按钮 */}
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-[#181818]/0 transition duration-200 group-hover:bg-[#181818]/18">
            <span className="flex h-11 w-11 scale-90 items-center justify-center rounded-full bg-white/95 text-[#181818] opacity-0 shadow-lg transition duration-200 group-hover:scale-100 group-hover:opacity-100">
              <Play className="h-4 w-4 translate-x-[1px] fill-[#181818]" />
            </span>
          </div>
        </Link>

        {/* 左上角标志性酸橙绿状态标 */}
        <div className="pointer-events-none absolute left-2.5 top-2.5 flex items-center gap-1">
          <span className="inline-flex items-center gap-1 rounded-full bg-[#C5F038] px-2.5 py-0.5 text-[11px] font-semibold text-[#181818] shadow-sm">
            <Code2 className="h-3 w-3" />
            开源可 Remix
          </span>
        </div>

        {/* 右上角 Hover / 展开 快捷操作按钮 */}
        <div
          ref={menuRef}
          className={`absolute right-2.5 top-2.5 z-20 transition duration-150 ${
            menuOpen ? "opacity-100" : "opacity-0 group-hover:opacity-100 focus-within:opacity-100"
          }`}
        >
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setMenuOpen((prev) => !prev);
            }}
            aria-label="动效模板快捷操作"
            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full bg-[#181818]/80 text-white backdrop-blur-sm transition hover:bg-[#181818]"
          >
            <MoreHorizontal className="h-4 w-4" />
          </button>

          {menuOpen && (
            <div className="absolute right-0 mt-1.5 w-48 overflow-hidden rounded-xl border border-[#E5E1D8] bg-white p-1 shadow-xl">
              <button
                type="button"
                onClick={() =>
                  copyText(
                    template.remixPrompt,
                    `已复制「${template.title}」的 AI Remix Prompt`
                  )
                }
                className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-[#181818] transition hover:bg-[#F4F1EA]"
              >
                <Sparkles className="h-3.5 w-3.5 text-[#5c740a]" />
                复制 AI Remix Prompt
              </button>
              <Link
                href={`/templates/${template.slug}`}
                onClick={() => setMenuOpen(false)}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs text-[#3F3D38] transition hover:bg-[#F4F1EA]"
              >
                <SlidersHorizontal className="h-3.5 w-3.5 text-[#6B6860]" />
                查看参数与源码详情
              </Link>
              <a
                href={template.repoUrl}
                target="_blank"
                rel="noreferrer"
                onClick={() => setMenuOpen(false)}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs text-[#3F3D38] transition hover:bg-[#F4F1EA]"
              >
                <ExternalLink className="h-3.5 w-3.5 text-[#6B6860]" />
                打开 GitHub 源仓库
              </a>
              <button
                type="button"
                onClick={() =>
                  copyText(
                    `${window.location.origin}/templates/${template.slug}`,
                    "已复制模板分享链接"
                  )
                }
                className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-xs text-[#3F3D38] transition hover:bg-[#F4F1EA]"
              >
                <Link2 className="h-3.5 w-3.5 text-[#6B6860]" />
                复制模板链接
              </button>
            </div>
          )}
        </div>

        {/* 左下角 Hover 信息胶囊 */}
        <div className="pointer-events-none absolute bottom-2.5 left-2.5 opacity-0 transition duration-150 group-hover:opacity-100">
          <span className="rounded-md bg-[#181818]/75 px-2 py-0.5 font-mono text-[10px] text-white/95 backdrop-blur-sm">
            {FRAMEWORK_SHORT[template.framework]}
            {updatedShort ? ` · ${updatedShort}` : ""}
          </span>
        </div>

        {/* 右下角极简时长 / 比例胶囊 */}
        {(durationText || template.aspectRatio) && (
          <div className="pointer-events-none absolute bottom-2.5 right-2.5 rounded-md bg-[#181818]/80 px-2 py-0.5 font-mono text-[11px] font-medium tabular-nums text-white backdrop-blur-sm">
            {durationText ?? template.aspectRatio}
          </div>
        )}
      </div>

      {/* 卡片底部极简 3 层信息 */}
      <div className="mt-2.5 space-y-2 px-0.5">
        {/* 1. 标题 */}
        <Link
          href={`/templates/${template.slug}`}
          className="block line-clamp-2 text-[14px] font-semibold leading-snug text-[#181818] transition group-hover:text-[#000000] group-hover:underline group-hover:decoration-[#C5F038] group-hover:decoration-2 group-hover:underline-offset-2"
        >
          {template.title}
        </Link>

        {/* 2. 单主分类胶囊 + 一键复制小按钮 */}
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => onSelectCategory?.(primaryCategory)}
            className="cursor-pointer rounded-md bg-[#EFECE6] px-2 py-0.5 text-[11px] font-medium text-[#57544D] transition hover:bg-[#E4DFD4] hover:text-[#181818]"
          >
            {primaryCategory}
          </button>

          <button
            type="button"
            onClick={() =>
              copyText(
                template.remixPrompt,
                `已复制「${template.title}」的 AI Remix Prompt`
              )
            }
            className="inline-flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-[#6B6860] transition hover:bg-[#C5F038]/55 hover:text-[#181818]"
            title="一键复制 AI Remix Prompt"
          >
            <Copy className="h-3 w-3" />
            Remix
          </button>
        </div>

        {/* 3. 作者与核心计数 */}
        <div className="flex items-center justify-between pt-0.5 text-[11px] text-[#7A766D]">
          <a
            href={template.author.profileUrl || template.repoUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-w-0 items-center gap-1.5 transition hover:text-[#181818]"
          >
            <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[#E5E1D8] text-[9px] font-bold text-[#181818]">
              {authorInitial}
            </span>
            <span className="truncate">{template.author.login}</span>
          </a>

          <div className="flex shrink-0 items-center gap-2.5 tabular-nums">
            <span className="inline-flex items-center gap-0.5" title="GitHub Stars">
              <Star className="h-3 w-3 text-[#8C877C]" />
              {template.stars}
            </span>
            <span
              className="inline-flex items-center gap-0.5"
              title="已自动抽取的结构化可调参数"
            >
              <SlidersHorizontal className="h-3 w-3 text-[#8C877C]" />
              {template.variables.length}
            </span>
          </div>
        </div>
      </div>
    </article>
  );
}
