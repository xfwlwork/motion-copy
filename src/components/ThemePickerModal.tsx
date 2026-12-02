"use client";

import { Check, RotateCcw, X } from "lucide-react";
import { THEME_PRESETS, useTheme } from "@/contexts/ThemeContext";
import { useAuth } from "@/contexts/AuthContext";

interface ThemePickerModalProps {
  open: boolean;
  onClose: () => void;
}

const QUICK_ACCENTS = [
  "#111111",
  "#2563EB",
  "#10B981",
  "#F59E0B",
  "#A855F7",
  "#F43F5E",
];

export function ThemePickerModal({ open, onClose }: ThemePickerModalProps) {
  const { presetId, preset, customAccent, setPreset, setCustomAccent } =
    useTheme();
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="主题配色"
      onClick={onClose}
    >
      <div
        className="mc-card w-full max-w-md rounded-[24px] p-6 text-[var(--mc-ink)] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h3 className="text-base font-bold">主题</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭"
            className="cursor-pointer rounded-full p-1.5 text-[var(--mc-ink-muted)] hover:bg-[var(--mc-surface-muted)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2.5">
          {THEME_PRESETS.map((item) => {
            const active = item.id === presetId;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectPreset(item.id)}
                className={`flex cursor-pointer flex-col gap-3 rounded-2xl border p-3.5 text-left transition ${
                  active
                    ? "border-[var(--mc-ink)] ring-1 ring-[var(--mc-ink)]"
                    : "border-[var(--mc-border)] hover:border-[var(--mc-ink-muted)]"
                }`}
                style={{ backgroundColor: item.bg, color: item.ink }}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold">{item.name}</span>
                  {active ? (
                    <span
                      className="flex h-4 w-4 items-center justify-center rounded-full"
                      style={{
                        backgroundColor: item.accent,
                        color: item.accentInk,
                      }}
                    >
                      <Check className="h-2.5 w-2.5" />
                    </span>
                  ) : (
                    <span
                      className="h-3.5 w-3.5 rounded-full border border-black/15"
                      style={{ backgroundColor: item.accent }}
                    />
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  <span
                    className="h-3 w-7 rounded-full border border-black/10"
                    style={{ backgroundColor: item.surface }}
                  />
                  <span
                    className="h-3 flex-1 rounded-full"
                    style={{ backgroundColor: item.accent }}
                  />
                </div>
              </button>
            );
          })}
        </div>

        <div className="mt-4 flex items-center justify-between rounded-2xl bg-[var(--mc-surface-muted)] px-3.5 py-3">
          <div className="flex items-center gap-2">
            {QUICK_ACCENTS.map((hex) => {
              const current = (customAccent || preset.accent).toUpperCase();
              const selected = current === hex.toUpperCase();
              return (
                <button
                  key={hex}
                  type="button"
                  onClick={() => handleSelectAccent(hex)}
                  aria-label={hex}
                  className={`h-6 w-6 cursor-pointer rounded-full border-2 transition ${
                    selected
                      ? "scale-110 border-[var(--mc-ink)]"
                      : "border-transparent hover:scale-105"
                  }`}
                  style={{ backgroundColor: hex }}
                />
              );
            })}
          </div>
          {customAccent ? (
            <button
              type="button"
              onClick={() => handleSelectAccent(null)}
              aria-label="重置"
              className="cursor-pointer rounded-lg p-1 text-[var(--mc-ink-muted)] hover:text-[var(--mc-ink)]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          ) : (
            <input
              type="color"
              value={preset.accent}
              onChange={(e) => handleSelectAccent(e.target.value)}
              aria-label="自定义色"
              className="h-6 w-6 cursor-pointer border-0 bg-transparent"
            />
          )}
        </div>
      </div>
    </div>
  );
}
