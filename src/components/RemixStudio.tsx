"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  BookmarkPlus,
  Check,
  Copy,
  Palette,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Terminal,
} from "lucide-react";
import type { TemplateRecord } from "@/types/template";
import {
  buildFinishedRemixPrompt,
  COLOR_PRESETS,
  createDefaultRemixConfig,
  type RemixConfig,
  type TargetAiTool,
  type TargetAspect,
  type TargetCaptions,
} from "@/lib/prompt-builder";

const PREFS_KEY = "motioncopy_remix_prefs_v1";

interface RemixStudioProps {
  template: TemplateRecord;
  initialConfig?: Partial<RemixConfig>;
  onCopied?: (message: string) => void;
  onSaveDraft?: (
    name: string,
    config: RemixConfig,
    generatedPrompt: string
  ) => Promise<void>;
  enableCopyShortcut?: boolean;
}

function loadSavedPrefs(): Partial<
  Pick<RemixConfig, "tool" | "useCustomColors" | "primaryColor" | "accentColor">
> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as Partial<
      Pick<RemixConfig, "tool" | "useCustomColors" | "primaryColor" | "accentColor">
    >;
  } catch {
    return {};
  }
}

export function RemixStudio({
  template,
  initialConfig,
  onCopied,
  onSaveDraft,
  enableCopyShortcut = false,
}: RemixStudioProps) {
  const [config, setConfig] = useState<RemixConfig>(() => ({
    ...createDefaultRemixConfig(template, loadSavedPrefs()),
    ...initialConfig,
  }));
  const [copied, setCopied] = useState(false);
  const [draftName, setDraftName] = useState("");
  const [savingDraft, setSavingDraft] = useState(false);

  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
    };
  }, []);

  useEffect(() => {
    setConfig({
      ...createDefaultRemixConfig(template, loadSavedPrefs()),
      ...initialConfig,
    });
    setCopied(false);
    // 仅在切换模板或传入新草稿时重置，避免父组件重渲染覆盖用户编辑态
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [template.slug, initialConfig]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        PREFS_KEY,
        JSON.stringify({
          tool: config.tool,
          useCustomColors: config.useCustomColors,
          primaryColor: config.primaryColor,
          accentColor: config.accentColor,
        })
      );
    } catch {
      // 忽略异常
    }
  }, [config.tool, config.useCustomColors, config.primaryColor, config.accentColor]);

  const { prompt, changedCount, diffs } = useMemo(
    () => buildFinishedRemixPrompt(template, config),
    [template, config]
  );

  async function handleCopyPrompt() {
    try {
      await navigator.clipboard.writeText(prompt);
      setCopied(true);
      onCopied?.(`已复制「${template.title}」成品 Remix Prompt`);
      if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
      copiedTimerRef.current = setTimeout(() => setCopied(false), 1800);
    } catch {
      onCopied?.("复制失败，请检查浏览器剪贴板权限");
    }
  }

  const copyPromptRef = useRef(handleCopyPrompt);
  copyPromptRef.current = handleCopyPrompt;

  async function handleSaveDraft() {
    if (!onSaveDraft) return;
    setSavingDraft(true);
    try {
      const name =
        draftName.trim() ||
        (config.topic.trim() ? config.topic.trim().slice(0, 32) : `${template.title} 定制版`);
      await onSaveDraft(name, config, prompt);
      setDraftName("");
    } finally {
      setSavingDraft(false);
    }
  }

  useEffect(() => {
    if (!enableCopyShortcut) return;
    function onKeyDown(e: KeyboardEvent) {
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
      if (!e.metaKey && !e.ctrlKey && !e.altKey && e.key.toLowerCase() === "c") {
        e.preventDefault();
        void copyPromptRef.current();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [enableCopyShortcut]);

  function updateVar(id: string, value: string | number | boolean) {
    setConfig((prev) => ({
      ...prev,
      variableOverrides: {
        ...prev.variableOverrides,
        [id]: value,
      },
    }));
  }

  return (
    <div className="flex flex-col gap-4 rounded-3xl border border-[var(--mc-border)] bg-[var(--mc-surface)] p-5 text-[var(--mc-ink)] shadow-sm">
      {/* 标题栏 */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--mc-border)] pb-3.5">
        <div className="flex items-center gap-2">
          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[var(--mc-accent)] text-[var(--mc-accent-ink)]">
            <Sparkles className="h-3.5 w-3.5" />
          </span>
          <div>
            <h2 className="text-sm font-bold">Remix 工作台</h2>
            <p className="text-[11px] text-[var(--mc-ink-muted)]">
              调好参数实时生成成品 Prompt，0 占位符
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {changedCount > 0 && (
            <span className="rounded-full bg-[var(--mc-accent)] px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[var(--mc-accent-ink)]">
              已定制 {changedCount} 项
            </span>
          )}
          <button
            type="button"
            onClick={() =>
              setConfig(createDefaultRemixConfig(template, { tool: config.tool }))
            }
            className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[var(--mc-border)] px-2.5 py-1 text-[11px] font-medium text-[var(--mc-ink-muted)] transition hover:border-[var(--mc-ink)] hover:text-[var(--mc-ink)]"
          >
            <RotateCcw className="h-3 w-3" />
            重置
          </button>
        </div>
      </div>

      {/* ① 你的内容 */}
      <div className="space-y-3">
        <div className="text-xs font-bold">① 你的内容</div>
        <div>
          <label
            htmlFor={`topic-${template.slug}`}
            className="mb-1 block text-[11px] font-medium text-[var(--mc-ink-muted)]"
          >
            新主题 / 核心文案（可选，留空自动抽离可替换常量）
          </label>
          <input
            id={`topic-${template.slug}`}
            type="text"
            value={config.topic}
            onChange={(e) =>
              setConfig((prev) => ({ ...prev, topic: e.target.value }))
            }
            placeholder="例如：用 5 个步骤讲透 AI Agent 记忆架构"
            className="w-full rounded-xl border border-[var(--mc-border)] bg-[var(--mc-bg)] px-3 py-2 text-xs text-[var(--mc-ink)] placeholder:text-[var(--mc-ink-muted)] focus:border-[var(--mc-ink)] focus:outline-none"
          />
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <span className="mb-1 block text-[11px] font-medium text-[var(--mc-ink-muted)]">
              输出画幅
            </span>
            <div className="grid grid-cols-4 gap-1 rounded-xl bg-[var(--mc-surface-muted)] p-1 text-[11px]">
              {(
                [
                  { id: "default", label: "原比例" },
                  { id: "16:9", label: "16:9" },
                  { id: "9:16", label: "9:16" },
                  { id: "1:1", label: "1:1" },
                ] as Array<{ id: TargetAspect; label: string }>
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() =>
                    setConfig((prev) => ({ ...prev, aspect: opt.id }))
                  }
                  className={`cursor-pointer rounded-lg py-1 font-medium transition ${
                    config.aspect === opt.id
                      ? "bg-[var(--mc-ink)] text-[var(--mc-surface)]"
                      : "text-[var(--mc-ink-muted)] hover:text-[var(--mc-ink)]"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <span className="mb-1 block text-[11px] font-medium text-[var(--mc-ink-muted)]">
              字幕输出
            </span>
            <div className="grid grid-cols-3 gap-1 rounded-xl bg-[var(--mc-surface-muted)] p-1 text-[11px]">
              {(
                [
                  { id: "default", label: "默认" },
                  { id: "on", label: "开启字幕" },
                  { id: "off", label: "干净底片" },
                ] as Array<{ id: TargetCaptions; label: string }>
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() =>
                    setConfig((prev) => ({ ...prev, captions: opt.id }))
                  }
                  className={`cursor-pointer rounded-lg py-1 font-medium transition ${
                    config.captions === opt.id
                      ? "bg-[var(--mc-ink)] text-[var(--mc-surface)]"
                      : "text-[var(--mc-ink-muted)] hover:text-[var(--mc-ink)]"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* ② 品牌配色 */}
      <div className="space-y-2.5 border-t border-[var(--mc-border)] pt-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-bold">
            <Palette className="h-3.5 w-3.5 text-[var(--mc-ink-muted)]" />
            ② 品牌配色
          </span>
          <div className="flex flex-wrap gap-1">
            {COLOR_PRESETS.map((preset) => {
              const active =
                preset.useCustom === config.useCustomColors &&
                (!preset.useCustom ||
                  (config.primaryColor === preset.primary &&
                    config.accentColor === preset.accent));
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() =>
                    setConfig((prev) => ({
                      ...prev,
                      useCustomColors: preset.useCustom,
                      primaryColor: preset.primary || prev.primaryColor,
                      accentColor: preset.accent || prev.accentColor,
                    }))
                  }
                  className={`cursor-pointer rounded-full px-2.5 py-0.5 text-[11px] font-medium transition ${
                    active
                      ? "bg-[var(--mc-accent)] text-[var(--mc-accent-ink)]"
                      : "bg-[var(--mc-surface-muted)] text-[var(--mc-ink-muted)] hover:text-[var(--mc-ink)]"
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        </div>

        {config.useCustomColors && (
          <div className="grid grid-cols-2 gap-2.5 pt-1">
            <label className="flex items-center justify-between rounded-xl border border-[var(--mc-border)] bg-[var(--mc-bg)] px-3 py-1.5 text-xs">
              <span className="text-[var(--mc-ink-muted)]">主色</span>
              <span className="flex items-center gap-2 font-mono text-[11px]">
                {config.primaryColor}
                <input
                  type="color"
                  value={config.primaryColor}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      primaryColor: e.target.value,
                    }))
                  }
                  className="h-5 w-5 cursor-pointer border-0 bg-transparent"
                />
              </span>
            </label>
            <label className="flex items-center justify-between rounded-xl border border-[var(--mc-border)] bg-[var(--mc-bg)] px-3 py-1.5 text-xs">
              <span className="text-[var(--mc-ink-muted)]">强调色</span>
              <span className="flex items-center gap-2 font-mono text-[11px]">
                {config.accentColor}
                <input
                  type="color"
                  value={config.accentColor}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      accentColor: e.target.value,
                    }))
                  }
                  className="h-5 w-5 cursor-pointer border-0 bg-transparent"
                />
              </span>
            </label>
          </div>
        )}
      </div>

      {/* ③ 模板参数 */}
      <div className="space-y-2.5 border-t border-[var(--mc-border)] pt-3.5">
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 text-xs font-bold">
            <SlidersHorizontal className="h-3.5 w-3.5 text-[var(--mc-ink-muted)]" />
            ③ 模板可调参数（{template.variables.length} 项）
          </span>
          {diffs.length > 0 && (
            <span className="font-mono text-[10px] text-[var(--mc-ink-muted)]">
              已写入 {diffs.length} 项参数 Diff
            </span>
          )}
        </div>

        {template.variables.length === 0 ? (
          <p className="rounded-xl bg-[var(--mc-bg)] px-3 py-2 text-[11px] text-[var(--mc-ink-muted)]">
            该仓库未声明显式变量 Schema，AI 将根据主题与配色直接修改核心动效组件。
          </p>
        ) : (
          <div className="max-h-56 space-y-2 overflow-y-auto pr-1">
            {template.variables.map((v) => {
              const val = config.variableOverrides[v.id];
              const isChanged =
                val !== undefined && String(val) !== String(v.defaultValue ?? "");
              return (
                <div
                  key={v.id}
                  className={`rounded-xl border px-3 py-2 text-xs transition ${
                    isChanged
                      ? "border-[var(--mc-ink)] bg-[var(--mc-surface-muted)]"
                      : "border-[var(--mc-border)] bg-[var(--mc-bg)]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="font-mono font-semibold">{v.id}</span>
                      <span className="ml-1.5 text-[11px] text-[var(--mc-ink-muted)]">
                        {v.label}
                      </span>
                    </div>

                    {v.type === "boolean" && (
                      <button
                        type="button"
                        role="switch"
                        aria-checked={Boolean(val)}
                        aria-label={`切换 ${v.label}`}
                        onClick={() => updateVar(v.id, !val)}
                        className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition ${
                          val ? "bg-[var(--mc-ink)]" : "bg-[var(--mc-border)]"
                        }`}
                      >
                        <span
                          className={`inline-block h-3.5 w-3.5 rounded-full transition ${
                            val
                              ? "translate-x-4.5 bg-[var(--mc-accent)]"
                              : "translate-x-1 bg-[var(--mc-surface)]"
                          }`}
                        />
                      </button>
                    )}

                    {v.type === "number" && (
                      <span className="tabular-nums font-mono text-[11px] font-semibold">
                        {String(val ?? v.defaultValue ?? 0)}
                      </span>
                    )}
                  </div>

                  {v.type === "enum" && v.options && v.options.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1">
                      {v.options.map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => updateVar(v.id, opt.value)}
                          className={`cursor-pointer rounded-lg px-2.5 py-1 text-[11px] font-medium transition ${
                            String(val) === opt.value
                              ? "bg-[var(--mc-ink)] text-[var(--mc-surface)]"
                              : "bg-[var(--mc-surface)] text-[var(--mc-ink-muted)] hover:text-[var(--mc-ink)]"
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  )}

                  {v.type === "number" && (
                    <div className="mt-1.5 flex items-center gap-2">
                      <span className="font-mono text-[10px] text-[var(--mc-ink-muted)]">
                        {v.min ?? 0}
                      </span>
                      <input
                        type="range"
                        min={v.min ?? 0}
                        max={v.max ?? 10}
                        step={v.step ?? 0.1}
                        value={Number(val ?? v.defaultValue ?? 0)}
                        onChange={(e) => updateVar(v.id, Number(e.target.value))}
                        aria-label={v.label}
                        className="mc-slider flex-1"
                      />
                      <span className="font-mono text-[10px] text-[var(--mc-ink-muted)]">
                        {v.max ?? 10}
                      </span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* ④ 目标 AI 工具 */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--mc-border)] pt-3.5">
        <span className="inline-flex items-center gap-1.5 text-xs font-bold">
          <Terminal className="h-3.5 w-3.5 text-[var(--mc-ink-muted)]" />
          ④ 目标 AI 工具
        </span>
        <div className="inline-flex rounded-full bg-[var(--mc-surface-muted)] p-0.5 text-[11px]">
          {(
            [
              { id: "claude-code", label: "Claude Code" },
              { id: "cursor", label: "Cursor" },
              { id: "generic", label: "通用 AI" },
            ] as Array<{ id: TargetAiTool; label: string }>
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() =>
                setConfig((prev) => ({ ...prev, tool: item.id }))
              }
              className={`cursor-pointer rounded-full px-3 py-1 font-medium transition ${
                config.tool === item.id
                  ? "bg-[var(--mc-ink)] text-[var(--mc-surface)]"
                  : "text-[var(--mc-ink-muted)] hover:text-[var(--mc-ink)]"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* 成品 Prompt 预览 + 复制 + 保存草稿 */}
      <div className="space-y-2.5 border-t border-[var(--mc-border)] pt-3.5">
        <div className="flex items-center justify-between text-[11px] text-[var(--mc-ink-muted)]">
          <span className="font-semibold text-[var(--mc-ink)]">
            成品 Prompt 实时预览
          </span>
          <span className="font-mono">{prompt.length} 字符</span>
        </div>

        <pre className="max-h-44 overflow-auto whitespace-pre-wrap rounded-2xl border border-[var(--mc-border)] bg-[var(--mc-bg)] p-3 font-mono text-[11px] leading-relaxed">
          {prompt}
        </pre>

        <div className="flex flex-col gap-2">
          <button
            type="button"
            onClick={handleCopyPrompt}
            className={`flex w-full cursor-pointer items-center justify-center gap-2 rounded-full py-2.5 text-xs font-bold transition ${
              copied
                ? "bg-[var(--mc-accent)] text-[var(--mc-accent-ink)]"
                : "bg-[var(--mc-ink)] text-[var(--mc-surface)] hover:opacity-90"
            }`}
          >
            {copied ? (
              <>
                <Check className="h-4 w-4" />
                已复制成品 Prompt
              </>
            ) : (
              <>
                <Copy className="h-4 w-4" />
                一键复制成品 Remix Prompt
              </>
            )}
          </button>

          {onSaveDraft && (
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                placeholder="草稿名称（选填，默认按主题命名）"
                className="flex-1 rounded-full border border-[var(--mc-border)] bg-[var(--mc-bg)] px-3.5 py-1.5 text-xs text-[var(--mc-ink)] placeholder:text-[var(--mc-ink-muted)] focus:border-[var(--mc-ink)] focus:outline-none"
              />
              <button
                type="button"
                disabled={savingDraft}
                onClick={() => void handleSaveDraft()}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[var(--mc-border)] bg-[var(--mc-surface-muted)] px-4 py-1.5 text-xs font-semibold text-[var(--mc-ink)] transition hover:border-[var(--mc-ink)] disabled:opacity-50"
              >
                <BookmarkPlus className="h-3.5 w-3.5" />
                {savingDraft ? "保存中..." : "保存到我的草稿"}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
