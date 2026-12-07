"use client";

import { useEffect, useMemo, useRef } from "react";
import Link from "next/link";
import {
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Film,
  Heart,
  Maximize2,
  Terminal,
  X,
} from "lucide-react";
import type { TemplateRecord } from "@/types/template";
import { RemixStudio } from "./RemixStudio";
import { CopyButton } from "./CopyButton";

interface TemplateDrawerProps {
  template: TemplateRecord | null;
  allTemplates: TemplateRecord[];
  currentIndex: number;
  totalCount: number;
  isFavorite: boolean;
  onToggleFavorite: (slug: string) => void;
  onClose: () => void;
  onNavigate: (direction: -1 | 1) => void;
  onSelectTemplate: (slug: string) => void;
  onToast: (message: string) => void;
}

export function TemplateDrawer({
  template,
  allTemplates,
  currentIndex,
  totalCount,
  isFavorite,
  onToggleFavorite,
  onClose,
  onNavigate,
  onSelectTemplate,
  onToast,
}: TemplateDrawerProps) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const onNavigateRef = useRef(onNavigate);
  onNavigateRef.current = onNavigate;
  const templateSlug = template?.slug ?? null;

  useEffect(() => {
    if (!templateSlug) return;

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        onCloseRef.current();
        return;
      }
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        onNavigateRef.current(-1);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        onNavigateRef.current(1);
      }
    }

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [templateSlug]);

  const relatedTemplates = useMemo(() => {
    if (!template) return [];
    return allTemplates
      .filter((item) => item.slug !== template.slug)
      .map((item) => {
        let score = 0;
        if (item.framework === template.framework) score += 2;
        for (const cat of item.categories) {
          if (template.categories.includes(cat)) score += 3;
        }
        return { item, score };
      })
      .sort((a, b) => b.score - a.score || b.item.stars - a.item.stars)
      .slice(0, 3)
      .map((entry) => entry.item);
  }, [template, allTemplates]);

  if (!template) return null;

  const mediaSrc = template.media.localPath || template.media.sourceUrl;
  const hasVisualMedia =
    (template.media.status === "ready" ||
      template.media.status === "external_only") &&
    Boolean(mediaSrc);

  const cloneCommand = `git clone ${template.repoUrl}.git\ncd ${template.originalName}\nnpm install\n${template.commands.dev?.split("#")[0].trim() || "npm run dev"}`;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/45 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={template.title}
      onClick={onClose}
    >
      <div
        className="mc-drawer-enter flex h-full w-full max-w-[1040px] flex-col bg-[var(--mc-bg)] text-[var(--mc-ink)] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--mc-border)]/70 bg-[var(--mc-surface)] px-5 py-3.5">
          <div className="flex items-center gap-2">
            <div className="inline-flex items-center rounded-full border border-[var(--mc-border)] bg-[var(--mc-surface)] p-0.5">
              <button
                type="button"
                onClick={() => onNavigate(-1)}
                disabled={totalCount <= 1}
                aria-label="上一个"
                className="cursor-pointer rounded-full p-1 transition hover:bg-[var(--mc-surface-muted)] disabled:opacity-40"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="tabular-nums px-2 font-mono text-[11px] text-[var(--mc-ink-muted)]">
                {String(currentIndex + 1).padStart(2, "0")} /{" "}
                {String(totalCount).padStart(2, "0")}
              </span>
              <button
                type="button"
                onClick={() => onNavigate(1)}
                disabled={totalCount <= 1}
                aria-label="下一个"
                className="cursor-pointer rounded-full p-1 transition hover:bg-[var(--mc-surface-muted)] disabled:opacity-40"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onToggleFavorite(template.slug)}
              className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition ${
                isFavorite
                  ? "border-rose-300 bg-rose-50 text-rose-600"
                  : "border-[var(--mc-border)] bg-[var(--mc-surface)] text-[var(--mc-ink)]"
              }`}
            >
              <Heart
                className={`h-3.5 w-3.5 ${isFavorite ? "fill-rose-500 text-rose-500" : ""}`}
              />
              {isFavorite ? "已收藏" : "收藏"}
            </button>

            <Link
              href={`/templates/${template.slug}`}
              className="hidden items-center gap-1 rounded-full border border-[var(--mc-border)] bg-[var(--mc-surface)] px-3 py-1.5 text-xs font-medium sm:inline-flex"
            >
              <Maximize2 className="h-3.5 w-3.5" />
              详情
            </Link>

            <a
              href={template.repoUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded-full bg-[var(--mc-ink)] px-3.5 py-1.5 text-xs font-semibold text-[var(--mc-surface)]"
            >
              GitHub
              <ExternalLink className="h-3 w-3" />
            </a>

            <button
              type="button"
              onClick={onClose}
              aria-label="关闭"
              className="cursor-pointer rounded-full p-1.5 text-[var(--mc-ink-muted)] hover:bg-[var(--mc-surface-muted)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-6 sm:px-6">
          <div className="grid gap-5 lg:grid-cols-12">
            <div className="space-y-4 lg:col-span-6">
              <div>
                <div className="flex items-center gap-2">
                  <span className="mc-index-badge">
                    {String(currentIndex + 1).padStart(2, "0")}
                  </span>
                  <h2 className="text-lg font-extrabold tracking-tight">
                    {template.title}
                  </h2>
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-2 font-mono text-[11px] text-[var(--mc-ink-muted)]">
                  <span>{template.framework}</span>
                  <span>·</span>
                  <span>{template.repoFullName}</span>
                  {template.width && template.height && (
                    <>
                      <span>·</span>
                      <span>
                        {template.width}×{template.height}
                      </span>
                    </>
                  )}
                </div>
              </div>

              <div className="mc-card overflow-hidden rounded-[22px] p-3">
                <div className="flex min-h-[220px] items-center justify-center overflow-hidden rounded-[16px] bg-[#0F1115]">
                  {hasVisualMedia && template.media.kind === "video" ? (
                    <video
                      src={mediaSrc}
                      controls
                      autoPlay
                      loop
                      muted
                      playsInline
                      className="max-h-[340px] w-full object-contain"
                    />
                  ) : hasVisualMedia &&
                    (template.media.kind === "gif" ||
                      template.media.kind === "image") ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={mediaSrc}
                      alt={template.title}
                      className="max-h-[340px] w-full object-contain"
                    />
                  ) : (
                    <div className="flex flex-col items-center justify-center py-12 text-center text-white">
                      <Film className="h-7 w-7 opacity-60" />
                      <div className="mt-2 font-mono text-xs">
                        {template.framework}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <div className="mc-card rounded-[22px] p-4">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold">
                    <Terminal className="h-3.5 w-3.5 text-[var(--mc-ink-muted)]" />
                    CLI
                  </span>
                  <CopyButton text={cloneCommand} label="复制" />
                </div>
                <pre className="mt-2.5 overflow-x-auto rounded-2xl bg-[#0F1115] p-3.5 font-mono text-[11px] text-zinc-200">
                  {cloneCommand}
                </pre>
              </div>

              {relatedTemplates.length > 0 && (
                <div className="grid grid-cols-3 gap-2.5">
                  {relatedTemplates.map((rel, i) => (
                    <button
                      key={rel.slug}
                      type="button"
                      onClick={() => onSelectTemplate(rel.slug)}
                      className="mc-card mc-card-hover cursor-pointer rounded-2xl p-3 text-left"
                    >
                      <span className="mc-index-badge">
                        {String(i + 1).padStart(2, "0")}
                      </span>
                      <div className="mt-2 line-clamp-1 text-xs font-bold">
                        {rel.title}
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="lg:col-span-6">
              <RemixStudio
                template={template}
                onCopied={onToast}
                enableCopyShortcut
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
