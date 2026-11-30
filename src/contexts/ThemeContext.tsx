"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";

export type ThemePresetId =
  | "paper-lime"
  | "obsidian-amber"
  | "nordic-sky"
  | "midnight-violet";

export interface ThemePreset {
  id: ThemePresetId;
  name: string;
  desc: string;
  isDark: boolean;
  bg: string;
  surface: string;
  surfaceMuted: string;
  sidebar: string;
  ink: string;
  inkMuted: string;
  border: string;
  accent: string;
  accentInk: string;
}

export const THEME_PRESETS: ThemePreset[] = [
  {
    id: "paper-lime",
    name: "暖纸酸橙",
    desc: "温润纸感米白 + 高辨识酸橙绿",
    isDark: false,
    bg: "#F7F5F0",
    surface: "#FFFFFF",
    surfaceMuted: "#EFECE6",
    sidebar: "#F2EFE8",
    ink: "#181818",
    inkMuted: "#6B6860",
    border: "#E5E1D8",
    accent: "#C5F038",
    accentInk: "#181818",
  },
  {
    id: "obsidian-amber",
    name: "暗夜胶片",
    desc: "电影剪辑台暗黑 + 暖琥珀金",
    isDark: true,
    bg: "#0C0C0E",
    surface: "#16161A",
    surfaceMuted: "#222228",
    sidebar: "#111114",
    ink: "#F4F4F5",
    inkMuted: "#A1A1AA",
    border: "#27272E",
    accent: "#F59E0B",
    accentInk: "#181818",
  },
  {
    id: "nordic-sky",
    name: "极昼青瓷",
    desc: "通透浅灰白 + 冷静冰川蓝",
    isDark: false,
    bg: "#F4F7FA",
    surface: "#FFFFFF",
    surfaceMuted: "#E9EFF5",
    sidebar: "#EDF2F7",
    ink: "#0F172A",
    inkMuted: "#475569",
    border: "#DCE4EE",
    accent: "#0284C7",
    accentInk: "#FFFFFF",
  },
  {
    id: "midnight-violet",
    name: "午夜霓虹",
    desc: "深空暗紫底色 + 电光紫高光",
    isDark: true,
    bg: "#0B0A14",
    surface: "#151326",
    surfaceMuted: "#1F1C36",
    sidebar: "#100E1D",
    ink: "#F5F3FF",
    inkMuted: "#A5A1C2",
    border: "#2B264A",
    accent: "#A855F7",
    accentInk: "#FFFFFF",
  },
];

const THEME_STORAGE_KEY = "motioncopy_theme_v1";

function computeContrastInk(hexColor: string): string {
  const clean = hexColor.replace("#", "");
  if (clean.length !== 6) return "#181818";
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.62 ? "#181818" : "#FFFFFF";
}

function applyThemeToDocument(presetId: ThemePresetId, customAccent: string | null) {
  if (typeof document === "undefined") return;
  const preset =
    THEME_PRESETS.find((p) => p.id === presetId) ?? THEME_PRESETS[0];
  const root = document.documentElement;
  const accent = customAccent || preset.accent;
  const accentInk = customAccent ? computeContrastInk(customAccent) : preset.accentInk;

  root.dataset.theme = preset.id;
  root.style.colorScheme = preset.isDark ? "dark" : "light";
  root.style.setProperty("--mc-bg", preset.bg);
  root.style.setProperty("--mc-surface", preset.surface);
  root.style.setProperty("--mc-surface-muted", preset.surfaceMuted);
  root.style.setProperty("--mc-sidebar", preset.sidebar);
  root.style.setProperty("--mc-ink", preset.ink);
  root.style.setProperty("--mc-ink-muted", preset.inkMuted);
  root.style.setProperty("--mc-border", preset.border);
  root.style.setProperty("--mc-accent", accent);
  root.style.setProperty("--mc-accent-ink", accentInk);
  root.style.setProperty("--mc-lime", accent);
}

interface ThemeContextValue {
  presetId: ThemePresetId;
  preset: ThemePreset;
  customAccent: string | null;
  setPreset: (id: ThemePresetId) => void;
  setCustomAccent: (hex: string | null) => void;
  hydrateFromRemote: (presetId?: string | null, accentColor?: string | null) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [presetId, setPresetId] = useState<ThemePresetId>("paper-lime");
  const [customAccent, setCustomAccentState] = useState<string | null>(null);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as {
          presetId?: ThemePresetId;
          customAccent?: string | null;
        };
        const validPreset = THEME_PRESETS.some((p) => p.id === parsed.presetId)
          ? (parsed.presetId as ThemePresetId)
          : "paper-lime";
        const accent = parsed.customAccent ?? null;
        setPresetId(validPreset);
        setCustomAccentState(accent);
        applyThemeToDocument(validPreset, accent);
        return;
      }
    } catch {
      // 忽略本地存储读取异常
    }
    applyThemeToDocument("paper-lime", null);
  }, []);

  const persist = useCallback((nextPreset: ThemePresetId, nextAccent: string | null) => {
    applyThemeToDocument(nextPreset, nextAccent);
    try {
      window.localStorage.setItem(
        THEME_STORAGE_KEY,
        JSON.stringify({ presetId: nextPreset, customAccent: nextAccent })
      );
    } catch {
      // 忽略异常
    }
  }, []);

  const setPreset = useCallback(
    (id: ThemePresetId) => {
      setPresetId(id);
      setCustomAccentState(null);
      persist(id, null);
    },
    [persist]
  );

  const setCustomAccent = useCallback(
    (hex: string | null) => {
      setCustomAccentState(hex);
      persist(presetId, hex);
    },
    [persist, presetId]
  );

  const hydrateFromRemote = useCallback(
    (remotePreset?: string | null, remoteAccent?: string | null) => {
      const valid = THEME_PRESETS.find((p) => p.id === remotePreset)?.id;
      if (valid) {
        setPresetId(valid);
        setCustomAccentState(remoteAccent ?? null);
        persist(valid, remoteAccent ?? null);
      }
    },
    [persist]
  );

  const preset =
    THEME_PRESETS.find((p) => p.id === presetId) ?? THEME_PRESETS[0];

  return (
    <ThemeContext.Provider
      value={{
        presetId,
        preset,
        customAccent,
        setPreset,
        setCustomAccent,
        hydrateFromRemote,
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error("useTheme must be used inside ThemeProvider");
  return ctx;
}
