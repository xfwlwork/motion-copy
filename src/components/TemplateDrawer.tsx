"use client";

import { useEffect, useMemo } from "react";
import Link from "next/link";
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  Film,
  Heart,
  Maximize2,
  Music,
  Scale,
  Star,
  Subtitles,
  Terminal,
  Type,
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

const POSTER_THEMES: Record<string, string> = {
  文字排版: "from-[#EEF4DC] via-[#E5EDD0] to-[#DAE5BE]",
  信息图解: "from-[#E6EFF8] via-[#DCE8F4] to-[#D1E0F0]",
  界面演示: "from-[#ECE9F8] via-[#E2DEF3] to-[#D7D2ED]",
  场景叙事: "from-[#F7EFE2] via-[#EFE5D4] to-[#E6D9C3]",
  背景特效: "from-[#E2F2EE] via-[#D6EBE5] to-[#C8E3DC]",
};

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
  // 键盘导航：Esc 关闭，← / → 切换模板
  useEffect(() => {
    if (!template) return;

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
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
        onNavigate(-1);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        onNavigate(1);
      }
    }

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [template, onClose, onNavigate]);

  // 计算相似模板推荐（同分类 + 同框架 + 风格重合度）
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
        for (const tag of item.styleTags) {
          if (template.styleTags.includes(tag)) score += 1;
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
    (template.media.status === "ready" || template.media.status === "external_only") &&
    Boolean(mediaSrc);

  const primaryCategory = template.categories[0] ?? "场景叙事";
  const posterGradient = POSTER_THEMES[primaryCategory] ?? POSTER_THEMES["场景叙事"];

  const cloneCommand = `git clone ${template.repoUrl}.git\ncd ${template.originalName}\nnpm install\n${template.commands.dev?.split("#")[0].trim() || "npm run dev"}`;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#181818]/45 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={`预览与 Remix：${template.title}`}
      onClick={onClose}
    >
      <div
        className="mc-drawer-enter flex h-full w-full max-w-[1060px] flex-col bg-[var(--mc-bg)] text-[var(--mc-ink)] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 抽屉顶部控制条 */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--mc-border)] bg-[var(--mc-surface)] px-5 py-3.5">
          <div className="flex items-center gap-2">
            <div className="inline-flex items-center rounded-full border border-[#DFDAD0] bg-white p-0.5">
              <button
                type="button"
                onClick={() => onNavigate(-1)}
                disabled={totalCount <= 1}
                aria-label="上一个模板"
                className="cursor-pointer rounded-full p-1 text-[#181818] transition hover:bg-[#EFECE6] disabled:opacity-40"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="tabular-nums px-2 font-mono text-[11px] text-[#6B6860]">
                {currentIndex + 1} / {totalCount}
              </span>
              <button
                type="button"
                onClick={() => onNavigate(1)}
                disabled={totalCount <= 1}
                aria-label="下一个模板"
                className="cursor-pointer rounded-full p-1 text-[#181818] transition hover:bg-[#EFECE6] disabled:opacity-40"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
            <span className="hidden font-mono text-[11px] text-[#6B6860] sm:inline">
              ← → 切换 · Esc 关闭
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onToggleFavorite(template.slug)}
              aria-label={isFavorite ? "取消收藏" : "收藏模板"}
              className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition ${
                isFavorite
                  ? "border-rose-300 bg-rose-50 text-rose-700"
                  : "border-[#DFDAD0] bg-white text-[#181818] hover:border-[#181818]"
              }`}
            >
              <Heart className={`h-3.5 w-3.5 ${isFavorite ? "fill-rose-500 text-rose-500" : ""}`} />
              {isFavorite ? "已收藏" : "收藏"}
            </button>

            <Link
              href={`/templates/${template.slug}`}
              className="hidden items-center gap-1 rounded-full border border-[#DFDAD0] bg-white px-3 py-1.5 text-xs font-medium text-[#181818] transition hover:border-[#181818] sm:inline-flex"
              title="在独立详情页打开"
            >
              <Maximize2 className="h-3.5 w-3.5" />
              详情页
            </Link>

            <a
              href={template.repoUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded-full bg-[#181818] px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-[#2E2E2E]"
            >
              GitHub
              <ExternalLink className="h-3 w-3" />
            </a>

            <button
              type="button"
              onClick={onClose}
              aria-label="关闭抽屉"
              className="cursor-pointer rounded-full border border-[#DFDAD0] bg-white p-1.5 text-[#6B6860] transition hover:border-[#181818] hover:text-[#181818]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* 抽屉内容滚动区 */}
        <div className="flex-1 overflow-y-auto px-5 py-6 sm:px-6">
          <div className="grid gap-6 lg:grid-cols-12">
            {/* 左栏：预览 + 摘要 + 克隆命令 + 相似模板 */}
            <div className="space-y-5 lg:col-span-6">
              <div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="rounded-full bg-[#C5F038] px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[#181818]">
                    {template.framework}
                  </span>
                  {template.categories.map((cat) => (
                    <span
                      key={cat}
                      className="rounded-full bg-[#EAE6DC] px-2.5 py-0.5 text-[11px] font-medium text-[#4A4741]"
                    >
                      {cat}
                    </span>
                  ))}
                  <span className="inline-flex items-center gap-1 rounded-full border border-[#DFDAD0] bg-white px-2.5 py-0.5 font-mono text-[11px] text-[#6B6860]">
                    <Scale className="h-3 w-3" />
                    {template.license ?? "未声明协议"}
                  </span>
                </div>

                <h2 className="mt-2.5 text-xl font-extrabold leading-snug text-[#181818]">
                  {template.title}
                </h2>
                <p className="mt-1.5 text-xs leading-relaxed text-[#5E5B53]">
                  {template.summary}
                </p>

                <div className="mt-2.5 flex flex-wrap items-center gap-3 font-mono text-[11px] text-[#6B6860] tabular-nums">
                  <span className="text-[#181818]">{template.repoFullName}</span>
                  <span className="inline-flex items-center gap-1">
                    <Star className="h-3 w-3 text-[#181818]" />
                    {template.stars}
                  </span>
                  {template.width && template.height && (
                    <span>
                      {template.width}×{template.height}
                    </span>
                  )}
                  {template.durationSec && (
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3 w-3" />
                      {template.durationSec}s
                    </span>
                  )}
                </div>
              </div>

              {/* 预览画布 */}
              <div className="overflow-hidden rounded-3xl border border-[#E5E1D8] bg-white">
                <div className="flex min-h-[220px] items-center justify-center bg-[#EFECE6]">
                  {hasVisualMedia && template.media.kind === "video" ? (
                    <video
                      src={mediaSrc}
                      controls
                      autoPlay
                      loop
                      muted
                      playsInline
                      className="max-h-[340px] w-full bg-[#181818] object-contain"
                    />
                  ) : hasVisualMedia &&
                    (template.media.kind === "gif" ||
                      template.media.kind === "image") ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={mediaSrc}
                      alt={template.title}
                      className="max-h-[340px] w-full bg-[#181818] object-contain"
                    />
                  ) : (
                    <div
                      className={`flex w-full flex-col items-center justify-center bg-gradient-to-br ${posterGradient} px-6 py-9 text-center`}
                    >
                      <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#181818] text-[#C5F038]">
                        <Film className="h-5 w-5" />
                      </div>
                      <p className="mt-3 text-sm font-bold text-[#181818]">
                        {template.title}
                      </p>
                      <p className="mt-1 max-w-sm text-[11px] leading-relaxed text-[#5E5B53]">
                        源仓库未附带预渲染视频，右侧已自动解析其全部结构化参数，可直接生成成品 Remix Prompt。
                      </p>
                      {template.media.renderCommand && (
                        <div className="mt-3 flex flex-wrap items-center justify-center gap-2 rounded-full border border-[#181818]/15 bg-white/85 px-3 py-1 font-mono text-[11px] text-[#181818]">
                          <code>
                            {template.media.renderCommand.split("#")[0].trim()}
                          </code>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-4 border-t border-[#ECE8DF] bg-[#FCFBF8] px-4 py-2.5 text-[11px] text-[#6B6860]">
                  <span className="inline-flex items-center gap-1">
                    <Subtitles className="h-3.5 w-3.5" />
                    字幕：{template.tracks.hasCaptions ? "支持" : "无"}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Music className="h-3.5 w-3.5" />
                    音频：{template.tracks.audioFiles.length} 轨
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Type className="h-3.5 w-3.5" />
                    字体：{template.tracks.customFonts.length} 个
                  </span>
                </div>
              </div>

              {/* 创作意图 */}
              {template.creativeIntent && (
                <div className="rounded-2xl border border-[#E5E1D8] bg-white p-4">
                  <div className="text-xs font-bold text-[#181818]">
                    创作思路（抽自 BRIEF.md）
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-[#5E5B53]">
                    {template.creativeIntent}
                  </p>
                </div>
              )}

              {/* 克隆与运行 */}
              <div className="rounded-2xl border border-[#E5E1D8] bg-white p-4">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#181818]">
                    <Terminal className="h-3.5 w-3.5 text-[#6B6860]" />
                    本地克隆与预览
                  </span>
                  <CopyButton text={cloneCommand} label="复制命令" />
                </div>
                <pre className="mt-2.5 overflow-x-auto rounded-xl bg-[#181818] p-3 font-mono text-[11px] leading-relaxed text-[#C5F038]">
                  {cloneCommand}
                </pre>
              </div>

              {/* 相似模板推荐 */}
              {relatedTemplates.length > 0 && (
                <div className="space-y-2.5">
                  <div className="text-xs font-bold text-[#181818]">
                    相似开源模板推荐
                  </div>
                  <div className="grid gap-2 sm:grid-cols-3">
                    {relatedTemplates.map((rel) => (
                      <button
                        key={rel.slug}
                        type="button"
                        onClick={() => onSelectTemplate(rel.slug)}
                        className="cursor-pointer rounded-2xl border border-[#E5E1D8] bg-white p-3 text-left transition hover:border-[#181818]"
                      >
                        <div className="font-mono text-[10px] text-[#6B6860]">
                          {rel.framework} · ★ {rel.stars}
                        </div>
                        <div className="mt-1 line-clamp-2 text-xs font-semibold text-[#181818]">
                          {rel.title}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* 右栏：可交互 Remix 工作台 */}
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
