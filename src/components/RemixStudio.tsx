"use client";

import { useEffect, useMemo, useState } from "react";
import {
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
  onCopied?: (message: string) => void;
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
  onCopied,
  enableCopyShortcut = false,
}: RemixStudioProps) {
  const [config, setConfig] = useState<RemixConfig>(() =>
    createDefaultRemixConfig(template, loadSavedPrefs())
  );
  const [copied, setCopied] = useState(false);

  // 切换模板时重置该模板的专属变量与主题，但保留用户的工具与配色偏好
  useEffect(() => {
    setConfig(createDefaultRemixConfig(template, loadSavedPrefs()));
    setCopied(false);
  }, [template]);

  // 持久化用户的工具与配色偏好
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
      // 忽略隐私模式写入异常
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
      setTimeout(() => setCopied(false), 1800);
    } catch {
      onCopied?.("复制失败，请检查浏览器剪贴板权限");
    }
  }

  // 可选快捷键 C 复制成品 Prompt（输入框聚焦时不触发）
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
        void handleCopyPrompt();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  function updateVar(id: string, value: string | number | boolean) {
    setConfig((prev) => ({
      ...prev,
      variableOverrides: {
        ...prev.variableOverrides,
        [id]: value,
      },
    }));
  }

  function resetAll() {
    setConfig(createDefaultRemixConfig(template, { tool: config.tool }));
  }

  return (
    <div className="flex flex-col gap-4 rounded-3xl border-2 border-[#181818] bg-white p-5 shadow-[0_14px_36px_-24px_rgba(24,24,24,0.35)]">
      {/* 标题栏 */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EFECE6] pb-3.5">
        <div className="flex items-center gap-2">
          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#C5F038]">
            <Sparkles className="h-3.5 w-3.5 text-[#181818]" />
          </span>
          <div>
            <h2 className="text-sm font-bold text-[#181818]">Remix 工作台</h2>
            <p className="text-[11px] text-[#6B6860]">
              调好参数直接复制成品 Prompt，0 占位符
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {changedCount > 0 && (
            <span className="rounded-full bg-[#C5F038]/65 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[#181818]">
              已定制 {changedCount} 项
            </span>
          )}
          <button
            type="button"
            onClick={resetAll}
            className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[#DFDAD0] px-2.5 py-1 text-[11px] font-medium text-[#6B6860] transition hover:border-[#181818] hover:text-[#181818]"
            title="重置为模板默认参数"
          >
            <RotateCcw className="h-3 w-3" />
            重置
          </button>
        </div>
      </div>

      {/* ① 你的内容 */}
      <div className="space-y-3">
        <div className="text-xs font-bold text-[#181818]">① 你的内容</div>
        <div>
          <label
            htmlFor={`topic-${template.slug}`}
            className="mb-1 block text-[11px] font-medium text-[#6B6860]"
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
            placeholder="例如：用 5 个步骤讲透 AI Agent 记忆架构，节奏明快"
            className="w-full rounded-xl border border-[#DFDAD0] bg-[#FAF8F4] px-3 py-2 text-xs text-[#181818] placeholder:text-[#8E897F] focus:border-[#181818] focus:bg-white focus:outline-none"
          />
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <span className="mb-1 block text-[11px] font-medium text-[#6B6860]">
              输出画幅
            </span>
            <div className="grid grid-cols-4 gap-1 rounded-xl bg-[#F2EFE8] p-1 text-[11px]">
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
                      ? "bg-[#181818] text-white"
                      : "text-[#6B6860] hover:text-[#181818]"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <span className="mb-1 block text-[11px] font-medium text-[#6B6860]">
              字幕输出
            </span>
            <div className="grid grid-cols-3 gap-1 rounded-xl bg-[#F2EFE8] p-1 text-[11px]">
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
                      ? "bg-[#181818] text-white"
                      : "text-[#6B6860] hover:text-[#181818]"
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
      <div className="space-y-2.5 border-t border-[#F0ECE4] pt-3.5">
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#181818]">
            <Palette className="h-3.5 w-3.5 text-[#6B6860]" />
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
                      ? "bg-[#C5F038] text-[#181818]"
                      : "bg-[#F2EFE8] text-[#6B6860] hover:text-[#181818]"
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
            <label className="flex items-center justify-between rounded-xl border border-[#E5E1D8] bg-[#FAF8F4] px-3 py-1.5 text-xs">
              <span className="text-[#6B6860]">主色</span>
              <span className="flex items-center gap-2 font-mono text-[11px] text-[#181818]">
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
                  className="h-5 w-5 cursor-pointer rounded border-0 bg-transparent"
                />
              </span>
            </label>
            <label className="flex items-center justify-between rounded-xl border border-[#E5E1D8] bg-[#FAF8F4] px-3 py-1.5 text-xs">
              <span className="text-[#6B6860]">强调色</span>
              <span className="flex items-center gap-2 font-mono text-[11px] text-[#181818]">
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
                  className="h-5 w-5 cursor-pointer rounded border-0 bg-transparent"
                />
              </span>
            </label>
          </div>
        )}
      </div>

      {/* ③ 模板参数（按 Schema 自动生成交互控件） */}
      <div className="space-y-2.5 border-t border-[#F0ECE4] pt-3.5">
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#181818]">
            <SlidersHorizontal className="h-3.5 w-3.5 text-[#6B6860]" />
            ③ 模板可调参数（{template.variables.length} 项）
          </span>
          {diffs.length > 0 && (
            <span className="font-mono text-[10px] text-[#6B6860]">
              仅将 {diffs.length} 项改动写入 Prompt
            </span>
          )}
        </div>

        {template.variables.length === 0 ? (
          <p className="rounded-xl bg-[#FAF8F4] px-3 py-2 text-[11px] text-[#6B6860]">
            该仓库未声明显式 Composition Variables，AI 将按上述主题与配色直接定位核心组件修改。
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
                      ? "border-[#181818]/40 bg-[#F9FCE8]"
                      : "border-[#ECE8DF] bg-[#FAF8F4]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="font-mono font-semibold text-[#181818]">
                        {v.id}
                      </span>
                      <span className="ml-1.5 text-[11px] text-[#6B6860]">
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
                          val ? "bg-[#181818]" : "bg-[#D8D3C8]"
                        }`}
                      >
                        <span
                          className={`inline-block h-3.5 w-3.5 rounded-full transition ${
                            val
                              ? "translate-x-4.5 bg-[#C5F038]"
                              : "translate-x-1 bg-white"
                          }`}
                        />
                      </button>
                    )}

                    {v.type === "number" && (
                      <span className="tabular-nums font-mono text-[11px] font-semibold text-[#181818]">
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
                              ? "bg-[#181818] text-white"
                              : "bg-white text-[#6B6860] hover:text-[#181818]"
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  )}

                  {v.type === "number" && (
                    <div className="mt-1.5 flex items-center gap-2">
                      <span className="font-mono text-[10px] text-[#6B6860]">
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
                      <span className="font-mono text-[10px] text-[#6B6860]">
                        {v.max ?? 10}
                      </span>
                    </div>
                  )}

                  {v.type === "color" && (
                    <div className="mt-1.5 flex items-center gap-2">
                      <input
                        type="color"
                        value={String(val || "#181818")}
                        onChange={(e) => updateVar(v.id, e.target.value)}
                        className="h-5 w-6 cursor-pointer rounded border-0 bg-transparent"
                      />
                      <input
                        type="text"
                        value={String(val ?? "")}
                        onChange={(e) => updateVar(v.id, e.target.value)}
                        className="w-28 rounded-lg border border-[#DFDAD0] bg-white px-2 py-0.5 font-mono text-[11px] text-[#181818]"
                      />
                    </div>
                  )}

                  {(v.type === "string" || v.type === "unknown") && (
                    <input
                      type="text"
                      value={String(val ?? "")}
                      onChange={(e) => updateVar(v.id, e.target.value)}
                      className="mt-1.5 w-full rounded-lg border border-[#DFDAD0] bg-white px-2.5 py-1 text-[11px] text-[#181818] focus:border-[#181818] focus:outline-none"
                    />
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* ④ 目标 AI 工具 */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#F0ECE4] pt-3.5">
        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#181818]">
          <Terminal className="h-3.5 w-3.5 text-[#6B6860]" />
          ④ 目标 AI 工具
        </span>
        <div className="inline-flex rounded-full bg-[#F2EFE8] p-0.5 text-[11px]">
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
                  ? "bg-[#181818] text-white"
                  : "text-[#6B6860] hover:text-[#181818]"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* 成品 Prompt 实时预览 + 主复制 CTA */}
      <div className="space-y-2.5 border-t border-[#F0ECE4] pt-3.5">
        <div className="flex items-center justify-between text-[11px] text-[#6B6860]">
          <span className="font-semibold text-[#181818]">
            成品 Prompt 实时预览
          </span>
          <span className="font-mono">
            {prompt.length} 字符{enableCopyShortcut ? " · 按 C 快捷复制" : ""}
          </span>
        </div>

        <pre className="max-h-48 overflow-auto whitespace-pre-wrap rounded-2xl border border-[#E5E1D8] bg-[#F7F5F0] p-3 font-mono text-[11px] leading-relaxed text-[#2A2926]">
          {prompt}
        </pre>

        <button
          type="button"
          onClick={handleCopyPrompt}
          className={`flex w-full cursor-pointer items-center justify-center gap-2 rounded-full py-2.5 text-xs font-bold transition ${
            copied
              ? "bg-[#C5F038] text-[#181818]"
              : "bg-[#181818] text-white hover:bg-[#2E2E2E]"
          }`}
        >
          {copied ? (
            <>
              <Check className="h-4 w-4" />
              已复制成品 Prompt，直接粘贴到 AI 工具即可
            </>
          ) : (
            <>
              <Copy className="h-4 w-4 text-[#C5F038]" />
              一键复制成品 Remix Prompt
            </>
          )}
        </button>
      </div>
    </div>
  );
}
