"use client";

import { memo, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  Copy,
  ExternalLink,
  Heart,
  Link2,
  Maximize2,
  MoreHorizontal,
  Play,
  Sparkles,
} from "lucide-react";
import type { TemplateRecord } from "@/types/template";

interface TemplateCardProps {
  template: TemplateRecord;
  indexNumber?: number;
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

// 全局共享单实例 IntersectionObserver，避免每张卡片独立创建 observer
const ioCallbacks = new WeakMap<Element, (visible: boolean) => void>();
let sharedCardObserver: IntersectionObserver | null = null;

function observeCardVisibility(
  el: Element,
  cb: (visible: boolean) => void
): () => void {
  if (typeof IntersectionObserver === "undefined") {
    cb(true);
    return () => {};
  }
  if (!sharedCardObserver) {
    sharedCardObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          ioCallbacks.get(entry.target)?.(entry.isIntersecting);
        }
      },
      { rootMargin: "200px" }
    );
  }
  ioCallbacks.set(el, cb);
  sharedCardObserver.observe(el);
  return () => {
    ioCallbacks.delete(el);
    sharedCardObserver?.unobserve(el);
  };
}

function renderHighlightedText(text: string, query?: string) {
  const q = query?.trim();
  if (!q) return text;
  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const parts = text.split(new RegExp(`(${escaped})`, "gi"));
  return parts.map((part, idx) =>
    part.toLowerCase() === q.toLowerCase() ? (
      <mark
        key={idx}
        className="rounded bg-[var(--mc-ink)] px-0.5 text-[var(--mc-surface)]"
      >
        {part}
      </mark>
    ) : (
      <span key={idx}>{part}</span>
    )
  );
}

/** 无视频/图时，渲染与参考图一致的极简抽象动效标本舞台 */
function MinimalFallbackStage({
  template,
  variant,
}: {
  template: TemplateRecord;
  variant: number;
}) {
  const mode = variant % 4;
  if (mode === 0) {
    // 深黑微光画布（radial-gradient 替代 blur-2xl 降低合成开销）
    return (
      <div
        className="relative flex h-full w-full items-center justify-center overflow-hidden bg-[#0E1015]"
        style={{
          backgroundImage:
            "radial-gradient(circle at 12% 12%, rgba(59,130,246,0.32), transparent 55%)",
        }}
      >
        <span className="relative z-10 font-mono text-sm font-bold tracking-wider text-emerald-300">
          {FRAMEWORK_SHORT[template.framework]}
        </span>
      </div>
    );
  }
  if (mode === 1) {
    // 纯浅雾灰 + 极黑磁吸胶囊
    return (
      <div className="flex h-full w-full items-center justify-center bg-[#F5F6F8]">
        <span className="rounded-full bg-[#111111] px-4 py-1.5 font-mono text-[11px] font-semibold text-white shadow-[0_8px_20px_-8px_rgba(0,0,0,0.45)] transition duration-300 group-hover:scale-105">
          {FRAMEWORK_SHORT[template.framework]}
        </span>
      </div>
    );
  }
  if (mode === 2) {
    // 浅雾灰 + 悬浮渐变折卡
    return (
      <div className="flex h-full w-full items-center justify-center bg-[#F5F6F8]">
        <div className="flex h-[56%] w-[60%] items-end rounded-xl bg-gradient-to-br from-[#6366F1] via-[#818CF8] to-[#E0E7FF] p-3 shadow-[0_12px_24px_-12px_rgba(99,102,241,0.55)] transition duration-300 group-hover:-translate-y-1">
          <span className="font-mono text-[10px] font-bold text-white/95">
            {template.variables.length} VARS
          </span>
        </div>
      </div>
    );
  }
  // 浅雾灰 + 极简数字/网格标本
  return (
    <div className="flex h-full w-full flex-col items-center justify-center bg-[#F5F6F8]">
      <div className="font-mono text-2xl font-black tracking-tight text-[#111111] tabular-nums">
        {template.stars > 0 ? template.stars.toLocaleString() : "60fps"}
      </div>
      <div className="mt-0.5 font-mono text-[10px] text-[#71717A]">
        {FRAMEWORK_SHORT[template.framework]}
      </div>
    </div>
  );
}

export const TemplateCard = memo(function TemplateCard({
  template,
  indexNumber = 1,
  highlightQuery,
  isFavorite = false,
  onToggleFavorite,
  onOpenDrawer,
  onToast,
}: TemplateCardProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [inView, setInView] = useState(false);
  const [hovered, setHovered] = useState(false);
  const cardRef = useRef<HTMLElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = cardRef.current;
    if (!el) return;
    return observeCardVisibility(el, (visible) => {
      setInView(visible);
      if (!visible) setHovered(false);
    });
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
    (template.media.status === "ready" ||
      template.media.status === "external_only") &&
    Boolean(mediaSrc);

  const primaryCategory = template.categories[0] ?? FRAMEWORK_SHORT[template.framework];
  const indexCode = String(indexNumber).padStart(2, "0");

  async function copyText(text: string, message: string) {
    try {
      await navigator.clipboard.writeText(text);
      onToast?.(message);
    } catch {
      onToast?.("复制失败");
    } finally {
      setMenuOpen(false);
    }
  }

  return (
    <article
      ref={cardRef}
      className="mc-card mc-card-hover group relative rounded-[22px] p-3"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      {/* 纯净 16:10 预览舞台 */}
      <div className="relative aspect-[16/10] w-full overflow-hidden rounded-[16px] bg-[#0F1115]">
        <button
          type="button"
          onClick={() => onOpenDrawer(template.slug)}
          aria-label={`预览 ${template.title}`}
          className="block h-full w-full cursor-pointer text-left focus:outline-none"
        >
          {hasVisualMedia && template.media.kind === "video" ? (
            inView && hovered ? (
              <video
                src={mediaSrc}
                autoPlay
                muted
                loop
                playsInline
                preload="none"
                className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]"
              />
            ) : (
              <MinimalFallbackStage template={template} variant={indexNumber} />
            )
          ) : hasVisualMedia &&
            (template.media.kind === "gif" ||
              template.media.kind === "image") ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={mediaSrc}
              alt={template.title}
              loading="lazy"
              decoding="async"
              className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]"
            />
          ) : (
            <MinimalFallbackStage template={template} variant={indexNumber} />
          )}

          <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/0 transition duration-200 group-hover:bg-black/10">
            <span className="flex h-9 w-9 scale-90 items-center justify-center rounded-full bg-white/95 text-[#111111] opacity-0 shadow-md transition duration-200 group-hover:scale-100 group-hover:opacity-100">
              <Play className="h-3.5 w-3.5 translate-x-[1px] fill-[#111111]" />
            </span>
          </div>
        </button>

        {/* 右上角：仅在 Hover 或已收藏时柔和出现（去 backdrop-blur-sm 减少 2N GPU 模糊层） */}
        <div className="absolute right-2 top-2 z-20 flex items-center gap-1">
          {onToggleFavorite && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleFavorite(template.slug);
              }}
              aria-label={isFavorite ? "取消收藏" : "收藏"}
              className={`flex h-7 w-7 cursor-pointer items-center justify-center rounded-full transition ${
                isFavorite
                  ? "bg-rose-500 text-white opacity-100"
                  : "bg-black/60 text-white opacity-0 hover:bg-black/80 group-hover:opacity-100 focus-visible:opacity-100"
              }`}
            >
              <Heart
                className={`h-3.5 w-3.5 ${isFavorite ? "fill-white" : ""}`}
              />
            </button>
          )}

          <div ref={menuRef} className="relative">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setMenuOpen((prev) => !prev);
              }}
              aria-label="更多"
              aria-expanded={menuOpen}
              className={`flex h-7 w-7 cursor-pointer items-center justify-center rounded-full bg-black/60 text-white transition hover:bg-black/80 focus-visible:opacity-100 ${
                menuOpen ? "opacity-100" : "opacity-0 group-hover:opacity-100"
              }`}
            >
              <MoreHorizontal className="h-3.5 w-3.5" />
            </button>

            {menuOpen && (
              <div className="mc-card absolute right-0 mt-1.5 w-40 overflow-hidden rounded-2xl p-1 text-[var(--mc-ink)] shadow-xl">
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenDrawer(template.slug);
                  }}
                  className="flex w-full cursor-pointer items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-medium hover:bg-[var(--mc-surface-muted)]"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  Remix
                </button>
                <button
                  type="button"
                  onClick={() =>
                    copyText(template.remixPrompt, "已复制 Prompt")
                  }
                  className="flex w-full cursor-pointer items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs hover:bg-[var(--mc-surface-muted)]"
                >
                  <Copy className="h-3.5 w-3.5 text-[var(--mc-ink-muted)]" />
                  复制 Prompt
                </button>
                <Link
                  href={`/templates/${template.slug}`}
                  onClick={() => setMenuOpen(false)}
                  className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-xs hover:bg-[var(--mc-surface-muted)]"
                >
                  <Maximize2 className="h-3.5 w-3.5 text-[var(--mc-ink-muted)]" />
                  详情页
                </Link>
                <a
                  href={template.repoUrl}
                  target="_blank"
                  rel="noreferrer"
                  onClick={() => setMenuOpen(false)}
                  className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-xs hover:bg-[var(--mc-surface-muted)]"
                >
                  <ExternalLink className="h-3.5 w-3.5 text-[var(--mc-ink-muted)]" />
                  GitHub
                </a>
                <button
                  type="button"
                  onClick={() =>
                    copyText(
                      `${window.location.origin}/plaza?t=${template.slug}`,
                      "已复制链接"
                    )
                  }
                  className="flex w-full cursor-pointer items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs hover:bg-[var(--mc-surface-muted)]"
                >
                  <Link2 className="h-3.5 w-3.5 text-[var(--mc-ink-muted)]" />
                  分享链接
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 极简两行底栏：[01] 标题 + 单行短标签 */}
      <div className="mt-3 px-1">
        <button
          type="button"
          onClick={() => onOpenDrawer(template.slug)}
          className="flex w-full cursor-pointer items-center gap-2 text-left"
        >
          <span className="mc-index-badge shrink-0">{indexCode}</span>
          <span className="truncate text-[13.5px] font-bold tracking-tight text-[var(--mc-ink)]">
            {renderHighlightedText(template.title, highlightQuery)}
          </span>
        </button>

        <div className="mt-1 flex items-center justify-between text-[11px] text-[var(--mc-ink-muted)]">
          <span className="truncate">{primaryCategory}</span>
          <span className="shrink-0 font-mono tabular-nums">
            {template.variables.length} 参数
          </span>
        </div>
      </div>
    </article>
  );
});
