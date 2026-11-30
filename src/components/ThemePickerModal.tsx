"use client";

import { Check, Palette, RotateCcw, X } from "lucide-react";
import { THEME_PRESETS, useTheme } from "@/contexts/ThemeContext";
import { useAuth } from "@/contexts/AuthContext";

interface ThemePickerModalProps {
  open: boolean;
  onClose: () => void;
}

const QUICK_ACCENTS = [
  "#C5F038",
  "#F59E0B",
  "#0284C7",
  "#A855F7",
  "#10B981",
  "#F43F5E",
];

export function ThemePickerModal({ open, onClose }: ThemePickerModalProps) {
  const { presetId, preset, customAccent, setPreset, setCustomAccent } = useTheme();
  const { syncThemePreferences } = useAuth();

  if (!open) return null;

  function handleSelectPreset(id: (typeof THEME_PRESETS)[number]["id"]) {
    setPreset(id);
    void syncThemePreferences(id, null);
  }

  function handleSelectAccent(hex: string | null) {
    setCustomAccent(hex);
    void syncThemePreferences(presetId, hex);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="配置颜色主题"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-3xl border border-[var(--mc-border)] bg-[var(--mc-surface)] p-6 text-[var(--mc-ink)] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-xl bg-[var(--mc-accent)] text-[var(--mc-accent-ink)]">
              <Palette className="h-4 w-4" />
            </span>
            <div>
              <h3 className="text-base font-bold">外观与颜色主题</h3>
              <p className="text-[11px] text-[var(--mc-ink-muted)]">
                切换预设皮肤或自定义强调色，实时全站生效
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭主题面板"
            className="cursor-pointer rounded-full p-1.5 text-[var(--mc-ink-muted)] hover:bg-[var(--mc-surface-muted)] hover:text-[var(--mc-ink)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* 4 套内置主题预设 */}
        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          {THEME_PRESETS.map((item) => {
            const active = item.id === presetId;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectPreset(item.id)}
                className={`flex cursor-pointer flex-col gap-2.5 rounded-2xl border p-3.5 text-left transition ${
                  active
                    ? "border-[var(--mc-ink)] ring-2 ring-[var(--mc-accent)]"
                    : "border-[var(--mc-border)] hover:border-[var(--mc-ink-muted)]"
                }`}
                style={{ backgroundColor: item.bg, color: item.ink }}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold">{item.name}</span>
                  {active ? (
                    <span
                      className="flex h-5 w-5 items-center justify-center rounded-full"
                      style={{ backgroundColor: item.accent, color: item.accentInk }}
                    >
                      <Check className="h-3 w-3" />
                    </span>
                  ) : (
                    <span
                      className="h-4 w-4 rounded-full border border-black/15"
                      style={{ backgroundColor: item.accent }}
                    />
                  )}
                </div>
                <p className="text-[11px]" style={{ color: item.inkMuted }}>
                  {item.desc}
                </p>
                {/* 色板预览条 */}
                <div className="flex items-center gap-1.5 pt-0.5">
                  <span
                    className="h-3.5 w-8 rounded-full border border-black/10"
                    style={{ backgroundColor: item.surface }}
                  />
                  <span
                    className="h-3.5 w-8 rounded-full border border-black/10"
                    style={{ backgroundColor: item.sidebar }}
                  />
                  <span
                    className="h-3.5 flex-1 rounded-full"
                    style={{ backgroundColor: item.accent }}
                  />
                </div>
              </button>
            );
          })}
        </div>

        {/* 自定义强调色 */}
        <div className="mt-5 rounded-2xl border border-[var(--mc-border)] bg-[var(--mc-surface-muted)] p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold">自定义主强调色</span>
            {customAccent && (
              <button
                type="button"
                onClick={() => handleSelectAccent(null)}
                className="inline-flex cursor-pointer items-center gap-1 text-[11px] text-[var(--mc-ink-muted)] hover:text-[var(--mc-ink)]"
              >
                <RotateCcw className="h-3 w-3" />
                恢复主题默认
              </button>
            )}
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            {QUICK_ACCENTS.map((hex) => {
              const current = (customAccent || preset.accent).toUpperCase();
              const selected = current === hex.toUpperCase();
              return (
                <button
                  key={hex}
                  type="button"
                  onClick={() => handleSelectAccent(hex)}
                  aria-label={`选择强调色 ${hex}`}
                  className={`h-7 w-7 cursor-pointer rounded-full border-2 transition ${
                    selected
                      ? "scale-110 border-[var(--mc-ink)]"
                      : "border-transparent hover:scale-105"
                  }`}
                  style={{ backgroundColor: hex }}
                />
              );
            })}

            <label className="ml-auto inline-flex cursor-pointer items-center gap-2 rounded-full border border-[var(--mc-border)] bg-[var(--mc-surface)] px-3 py-1 font-mono text-[11px]">
              <span>取色器</span>
              <input
                type="color"
                value={customAccent || preset.accent}
                onChange={(e) => handleSelectAccent(e.target.value)}
                className="h-5 w-5 cursor-pointer border-0 bg-transparent"
              />
            </label>
          </div>
        </div>
      </div>
    </div>
  );
}
