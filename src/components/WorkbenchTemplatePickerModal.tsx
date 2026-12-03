"use client";

import { useEffect, useMemo, useState } from "react";
import { Check, Search, X } from "lucide-react";
import type { WorkbenchTemplatePreset } from "@/types/template";
import { PresetStagePreview } from "@/components/PresetStagePreview";

interface WorkbenchTemplatePickerModalProps {
  open: boolean;
  templates: WorkbenchTemplatePreset[];
  selectedId: WorkbenchTemplatePreset["id"];
  accentColor: string;
  onSelect: (tpl: WorkbenchTemplatePreset) => void;
  onClose: () => void;
}

export function WorkbenchTemplatePickerModal({
  open,
  templates,
  selectedId,
  accentColor,
  onSelect,
  onClose,
}: WorkbenchTemplatePickerModalProps) {
  const [category, setCategory] = useState<string>("全部");
  const [aspectRatio, setAspectRatio] = useState<string>("全部");
  const [query, setQuery] = useState<string>("");

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    templates.forEach((t) => set.add(t.category));
    return ["全部", ...Array.from(set)];
  }, [templates]);

  const ratios = useMemo(() => {
    const set = new Set<string>();
    templates.forEach((t) => set.add(t.aspectRatio));
    return ["全部", ...Array.from(set)];
  }, [templates]);

  const filtered = useMemo(() => {
    const kw = query.trim().toLowerCase();
    return templates.filter((t) => {
      if (category !== "全部" && t.category !== category) return false;
      if (aspectRatio !== "全部" && t.aspectRatio !== aspectRatio) return false;
      if (kw) {
        const hay = `${t.name} ${t.category} ${t.description} ${t.aspectRatio}`.toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      return true;
    });
  }, [templates, category, aspectRatio, query]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="选择动效模板"
      onClick={onClose}
    >
      <div
        className="mc-card flex max-h-[88vh] w-full max-w-[980px] flex-col overflow-hidden rounded-[26px] text-[var(--mc-ink)] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 头部标题 + 关闭 */}
        <div className="flex items-center justify-between border-b border-[var(--mc-border)]/70 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <h2 className="text-base font-extrabold tracking-tight">
              选择动效模板
            </h2>
            <span className="mc-index-badge">
              {String(templates.length).padStart(2, "0")}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭模板选择器"
            className="cursor-pointer rounded-full p-1.5 text-[var(--mc-ink-muted)] hover:bg-[var(--mc-surface-muted)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* 分类 + 画幅 + 搜索栏 */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--mc-border)]/60 px-6 py-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`cursor-pointer rounded-full px-3 py-1 text-xs font-semibold transition ${
                  category === cat
                    ? "bg-[var(--mc-ink)] text-[var(--mc-surface)]"
                    : "bg-[var(--mc-surface-muted)] text-[var(--mc-ink-muted)] hover:text-[var(--mc-ink)]"
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={aspectRatio}
              onChange={(e) => setAspectRatio(e.target.value)}
              aria-label="按画幅筛选"
              className="cursor-pointer rounded-full border border-[var(--mc-border)] bg-[var(--mc-surface)] px-3 py-1 text-xs text-[var(--mc-ink)] focus:outline-none"
            >
              {ratios.map((r) => (
                <option key={r} value={r}>
                  {r === "全部" ? "全部画幅" : r}
                </option>
              ))}
            </select>

            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--mc-ink-muted)]" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="搜索模板名称或场景…"
                className="w-44 rounded-full border border-[var(--mc-border)] bg-[var(--mc-surface)] py-1 pl-8 pr-3 text-xs text-[var(--mc-ink)] placeholder:text-[var(--mc-ink-muted)] focus:border-[var(--mc-ink)] focus:outline-none sm:w-52"
              />
            </div>
          </div>
        </div>

        {/* 模板网格 */}
        <div className="flex-1 overflow-y-auto p-6">
          {filtered.length === 0 ? (
            <div className="py-16 text-center text-xs text-[var(--mc-ink-muted)]">
              未找到匹配的动效模板
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {filtered.map((tpl) => {
                const idx = templates.findIndex((item) => item.id === tpl.id);
                const indexCode = String(Math.max(1, idx + 1)).padStart(2, "0");
                const selected = tpl.id === selectedId;
                return (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => {
                      onSelect(tpl);
                      onClose();
                    }}
                    className={`group flex cursor-pointer flex-col justify-between rounded-[22px] border p-3 text-left transition ${
                      selected
                        ? "border-[var(--mc-ink)] bg-[var(--mc-surface-muted)] ring-2 ring-[var(--mc-ink)]"
                        : "border-[var(--mc-border)] bg-[var(--mc-bg)] hover:border-[var(--mc-ink-muted)]"
                    }`}
                  >
                    <div>
                      <PresetStagePreview
                        templateId={tpl.id}
                        accentColor={selected ? accentColor : tpl.defaultAccent}
                      />

                      <div className="mt-3 flex items-center justify-between gap-2 px-1">
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="mc-index-badge shrink-0">
                            {indexCode}
                          </span>
                          <span className="truncate text-sm font-bold tracking-tight">
                            {tpl.name}
                          </span>
                        </div>
                        {selected && (
                          <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--mc-ink)] text-[var(--mc-surface)]">
                            <Check className="h-3 w-3" />
                          </span>
                        )}
                      </div>

                      <p className="mt-1.5 line-clamp-2 px-1 text-[11px] leading-relaxed text-[var(--mc-ink-muted)]">
                        {tpl.description}
                      </p>
                    </div>

                    <div className="mt-2.5 flex items-center justify-between border-t border-[var(--mc-border)]/60 px-1 pt-2 text-[11px] text-[var(--mc-ink-muted)]">
                      <span>{tpl.category}</span>
                      <span className="font-mono tabular-nums">
                        {tpl.aspectRatio} · {tpl.fps}fps
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
