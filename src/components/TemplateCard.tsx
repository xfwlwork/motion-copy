"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  Code2,
  Copy,
  ExternalLink,
  Heart,
  Link2,
  Maximize2,
  MoreHorizontal,
  Play,
  SlidersHorizontal,
  Sparkles,
  Star,
} from "lucide-react";
import type { TemplateRecord } from "@/types/template";

interface TemplateCardProps {
  template: TemplateRecord;
  highlightQuery?: string;
  isFavorite?: boolean;
  onToggleFavorite?: (slug: string) => void;
  onOpenDrawer: (slug: string) => void;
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

/** 5 大分类专属柔和海报配色（无视频时的结构化设计海报） */
const CATEGORY_POSTER_STYLE: Record<
  string,
  { bg: string; badgeBg: string; dot: string }
> = {
  文字排版: {
    bg: "from-[#F2F7E4] via-[#E8F0D3] to-[#DDE8C0]",
    badgeBg: "bg-[#181818]/8 text-[#2D3A08]",
    dot: "bg-[#7FA800]",
  },
  信息图解: {
    bg: "from-[#ECF3FA] via-[#E2ECF7] to-[#D4E4F4]",
    badgeBg: "bg-[#181818]/8 text-[#1D3B5E]",
    dot: "bg-[#2563EB]",
  },
  界面演示: {
    bg: "from-[#F1EFFA] via-[#E7E3F6] to-[#DCD7F0]",
    badgeBg: "bg-[#181818]/8 text-[#372B6B]",
    dot: "bg-[#6D28D9]",
  },
  场景叙事: {
    bg: "from-[#FBF4E9] via-[#F3E9D8] to-[#EAE0CC]",
    badgeBg: "bg-[#181818]/8 text-[#593B16]",
    dot: "bg-[#B45309]",
  },
  背景特效: {
    bg: "from-[#E8F6F3] via-[#DCF0EB] to-[#CDE8E1]",
    badgeBg: "bg-[#181818]/8 text-[#134E4A]",
    dot: "bg-[#0D9488]",
  },
};

function formatDuration(seconds?: number): string | null {
  if (!seconds || !Number.isFinite(seconds)) return null;
  const total = Math.round(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

function getPosterAspectClass(template: TemplateRecord): string {
  if (template.aspectRatio === "9:16") return "aspect-[9/13]";
  if (template.aspectRatio === "1:1") return "aspect-square";
  return "aspect-[16/10]";
}

function renderHighlightedText(text: string, query?: string) {
  const q = query?.trim();
  if (!q) return text;
  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const parts = text.split(new RegExp(`(${escaped})`, "gi"));
  return parts.map((part, idx) =>
    part.toLowerCase() === q.toLowerCase() ? (
      <mark key={idx} className="rounded bg-[#C5F038]/80 px-0.5 text-[#181818]">
        {part}
      </mark>
    ) : (
      <span key={idx}>{part}</span>
    )
  );
}

export function TemplateCard({
  template,
  highlightQuery,
  isFavorite = false,
  onToggleFavorite,
  onOpenDrawer,
  onSelectCategory,
  onToast,
}: TemplateCardProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [inView, setInView] = useState(false);
  const cardRef = useRef<HTMLElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  // 屏幕外懒加载视频资源
  useEffect(() => {
    const el = cardRef.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setInView(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setInView(true);
          observer.disconnect();
        }
      },
      { rootMargin: "200px" }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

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
  const posterStyle =
    CATEGORY_POSTER_STYLE[primaryCategory] ?? CATEGORY_POSTER_STYLE["场景叙事"];
  const authorInitial = (template.author.login[0] ?? "M").toUpperCase();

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

  const mediaAspectStyle =
    hasVisualMedia && template.media.width && template.media.height
      ? { aspectRatio: `${template.media.width} / ${template.media.height}` }
      : undefined;

  return (
    <article
      ref={cardRef}
      className="group relative"
      onMouseEnter={() => {
        if (videoRef.current) {
          void videoRef.current.play().catch(() => {});
        }
      }}
      onMouseLeave={() => {
        if (videoRef.current) {
          videoRef.current.pause();
        }
      }}
    >
      {/* 媒体画布区：点击打开侧滑预览抽屉，保持当前筛选与滚动位置 */}
      <div className="relative overflow-hidden rounded-2xl border border-[#E5E1D8] bg-[#EFECE6] shadow-[0_2px_10px_-6px_rgba(24,24,24,0.12)] transition duration-200 group-hover:border-[#CFC9BC] group-hover:shadow-[0_14px_30px_-18px_rgba(24,24,24,0.28)]">
        <button
          type="button"
          onClick={() => onOpenDrawer(template.slug)}
          aria-label={`预览并 Remix ${template.title}`}
          className="block w-full cursor-pointer text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[#181818]"
        >
          {hasVisualMedia && template.media.kind === "video" ? (
            <div style={mediaAspectStyle} className="w-full bg-[#181818]">
              {inView && (
                <video
                  ref={videoRef}
                  src={mediaSrc}
                  muted
                  loop
                  playsInline
                  preload="metadata"
                  className="block h-full w-full object-cover transition duration-300 group-hover:scale-[1.02]"
                />
              )}
            </div>
          ) : hasVisualMedia &&
            (template.media.kind === "gif" || template.media.kind === "image") ? (
            <div style={mediaAspectStyle} className="w-full bg-[#EFECE6]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={mediaSrc}
                alt={template.title}
                loading="lazy"
                className="block h-full w-full object-cover transition duration-300 group-hover:scale-[1.02]"
              />
            </div>
          ) : (
            /* 分类配色代码结构海报：大号设计感标题 + 参数胶囊 + 规格信息 */
            <div
              className={`relative flex w-full flex-col justify-between bg-gradient-to-br ${posterStyle.bg} px-4 pb-10 pt-11 ${getPosterAspectClass(template)}`}
            >
              <div className="space-y-2">
                <div className="flex items-center gap-1.5 font-mono text-[10px] font-medium text-[#524F48]">
                  <span className={`inline-block h-2 w-2 rounded-full ${posterStyle.dot}`} />
                  <span>{FRAMEWORK_SHORT[template.framework]}</span>
                  {template.width && template.height && (
                    <span>
                      · {template.width}×{template.height}
                    </span>
                  )}
                </div>

                <div className="line-clamp-2 text-[17px] font-extrabold leading-snug tracking-tight text-[#181818]">
                  {template.title}
                </div>
                <p className="line-clamp-2 text-[11px] leading-relaxed text-[#524F48]">
                  {template.summary}
                </p>
              </div>

              {template.variables.length > 0 ? (
                <div className="mt-3 flex flex-wrap gap-1">
                  {template.variables.slice(0, 3).map((v) => (
                    <span
                      key={v.id}
                      className="rounded-md border border-[#181818]/10 bg-white/80 px-1.5 py-0.5 font-mono text-[10px] font-medium text-[#2A2926]"
                    >
                      {v.id}
                    </span>
                  ))}
                  {template.variables.length > 3 && (
                    <span
                      className={`rounded-md px-1.5 py-0.5 font-mono text-[10px] font-medium ${posterStyle.badgeBg}`}
                    >
                      +{template.variables.length - 3} 参数
                    </span>
                  )}
                </div>
              ) : (
                <div className="mt-3 flex flex-wrap gap-1">
                  {template.techStack.slice(0, 3).map((t) => (
                    <span
                      key={t}
                      className="rounded-md border border-[#181818]/10 bg-white/75 px-1.5 py-0.5 font-mono text-[10px] text-[#3F3D38]"
                    >
                      {t}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Hover 居中预览/Remix 提示图标 */}
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-[#181818]/0 transition duration-200 group-hover:bg-[#181818]/15">
            <span className="flex h-10 w-10 scale-90 items-center justify-center rounded-full bg-white/95 text-[#181818] opacity-0 shadow-lg transition duration-200 group-hover:scale-100 group-hover:opacity-100">
              <Play className="h-4 w-4 translate-x-[1px] fill-[#181818]" />
            </span>
          </div>
        </button>

        {/* 左上角强调色标识 */}
        <div className="pointer-events-none absolute left-2.5 top-2.5">
          <span className="inline-flex items-center gap-1 rounded-full bg-[var(--mc-accent)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--mc-accent-ink)] shadow-xs">
            <Code2 className="h-3 w-3" />
            开源可 Remix
          </span>
        </div>

        {/* 右上角：收藏 + 始终可见的快捷菜单（触屏与键盘可用） */}
        <div className="absolute right-2.5 top-2.5 z-20 flex items-center gap-1.5">
          {onToggleFavorite && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleFavorite(template.slug);
              }}
              aria-label={isFavorite ? "取消收藏" : "收藏模板"}
              className={`flex h-7 w-7 cursor-pointer items-center justify-center rounded-full backdrop-blur-sm transition ${
                isFavorite
                  ? "bg-rose-500 text-white opacity-100"
                  : "bg-[#181818]/55 text-white opacity-75 hover:bg-[#181818] hover:opacity-100 focus-visible:opacity-100"
              }`}
            >
              <Heart className={`h-3.5 w-3.5 ${isFavorite ? "fill-white" : ""}`} />
            </button>
          )}

          <div ref={menuRef} className="relative">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setMenuOpen((prev) => !prev);
              }}
              aria-label="动效模板快捷操作"
              aria-expanded={menuOpen}
              className={`flex h-7 w-7 cursor-pointer items-center justify-center rounded-full bg-[#181818]/65 text-white backdrop-blur-sm transition hover:bg-[#181818] focus-visible:opacity-100 ${
                menuOpen ? "bg-[#181818] opacity-100" : "opacity-75 group-hover:opacity-100"
              }`}
            >
              <MoreHorizontal className="h-4 w-4" />
            </button>

            {menuOpen && (
              <div className="absolute right-0 mt-1.5 w-48 overflow-hidden rounded-2xl border border-[#E5E1D8] bg-white p-1 shadow-xl">
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenDrawer(template.slug);
                  }}
                  className="flex w-full cursor-pointer items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-semibold text-[#181818] transition hover:bg-[#F4F1EA]"
                >
                  <Sparkles className="h-3.5 w-3.5 text-[#5c740a]" />
                  打开 Remix 工作台
                </button>
                <button
                  type="button"
                  onClick={() =>
                    copyText(
                      template.remixPrompt,
                      `已复制「${template.title}」的 AI Remix Prompt`
                    )
                  }
                  className="flex w-full cursor-pointer items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs text-[#3F3D38] transition hover:bg-[#F4F1EA]"
                >
                  <Copy className="h-3.5 w-3.5 text-[#6B6860]" />
                  快捷复制默认 Prompt
                </button>
                <Link
                  href={`/templates/${template.slug}`}
                  onClick={() => setMenuOpen(false)}
                  className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-xs text-[#3F3D38] transition hover:bg-[#F4F1EA]"
                >
                  <Maximize2 className="h-3.5 w-3.5 text-[#6B6860]" />
                  独立详情页打开
                </Link>
                <a
                  href={template.repoUrl}
                  target="_blank"
                  rel="noreferrer"
                  onClick={() => setMenuOpen(false)}
                  className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-xs text-[#3F3D38] transition hover:bg-[#F4F1EA]"
                >
                  <ExternalLink className="h-3.5 w-3.5 text-[#6B6860]" />
                  GitHub 源仓库
                </a>
                <button
                  type="button"
                  onClick={() =>
                    copyText(
                      `${window.location.origin}/?t=${template.slug}`,
                      "已复制预览抽屉分享链接"
                    )
                  }
                  className="flex w-full cursor-pointer items-center gap-2 rounded-xl px-2.5 py-2 text-xs text-[#3F3D38] transition hover:bg-[#F4F1EA]"
                >
                  <Link2 className="h-3.5 w-3.5 text-[#6B6860]" />
                  复制分享链接
                </button>
              </div>
            )}
          </div>
        </div>

        {/* 右下角极简时长 / 比例胶囊 */}
        {(durationText || template.aspectRatio) && (
          <div className="pointer-events-none absolute bottom-2.5 right-2.5 rounded-md bg-[#181818]/80 px-2 py-0.5 font-mono text-[11px] font-medium tabular-nums text-white backdrop-blur-sm">
            {durationText ?? template.aspectRatio}
          </div>
        )}
      </div>

      {/* 卡片底部信息：标题 → 单行亮点 → 分类 + 快捷 Remix → 作者与计数 */}
      <div className="mt-2.5 space-y-1.5 px-0.5">
        <button
          type="button"
          onClick={() => onOpenDrawer(template.slug)}
          className="block w-full cursor-pointer text-left text-[14px] font-semibold leading-snug text-[var(--mc-ink)] transition group-hover:underline group-hover:decoration-[var(--mc-accent)] group-hover:decoration-2 group-hover:underline-offset-2"
        >
          <span className="line-clamp-1">
            {renderHighlightedText(template.title, highlightQuery)}
          </span>
        </button>

        <p className="line-clamp-1 text-xs text-[var(--mc-ink-muted)]">
          {renderHighlightedText(template.summary, highlightQuery)}
        </p>

        <div className="flex items-center justify-between gap-2 pt-0.5">
          <button
            type="button"
            onClick={() => onSelectCategory?.(primaryCategory)}
            className="cursor-pointer rounded-md bg-[var(--mc-surface-muted)] px-2 py-0.5 text-[11px] font-medium text-[var(--mc-ink-muted)] transition hover:text-[var(--mc-ink)]"
          >
            {primaryCategory}
          </button>

          <button
            type="button"
            onClick={() => onOpenDrawer(template.slug)}
            className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-[var(--mc-surface-muted)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--mc-ink)] transition hover:bg-[var(--mc-accent)] hover:text-[var(--mc-accent-ink)]"
          >
            <Sparkles className="h-3 w-3" />
            Remix
          </button>
        </div>

        <div className="flex items-center justify-between pt-0.5 text-[11px] text-[var(--mc-ink-muted)]">
          <a
            href={template.author.profileUrl || template.repoUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-w-0 items-center gap-1.5 transition hover:text-[var(--mc-ink)]"
          >
            <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[var(--mc-surface-muted)] text-[9px] font-bold text-[var(--mc-ink)]">
              {authorInitial}
            </span>
            <span className="truncate">{template.author.login}</span>
          </a>

          <div className="flex shrink-0 items-center gap-2.5 tabular-nums">
            <span className="inline-flex items-center gap-0.5" title="GitHub Stars">
              <Star className="h-3 w-3" />
              {template.stars}
            </span>
            <span
              className="inline-flex items-center gap-0.5"
              title="已自动抽取的结构化可调参数"
            >
              <SlidersHorizontal className="h-3 w-3" />
              {template.variables.length}
            </span>
          </div>
        </div>
      </div>
    </article>
  );
}
