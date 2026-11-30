"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  GitBranch,
  Heart,
  LayoutGrid,
  Plus,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import { MOTION_CATEGORIES, type TemplateRecord } from "@/types/template";
import { TemplateCard } from "./TemplateCard";
import { HeroFlowDiagram } from "./HeroFlowDiagram";
import { MasonryGrid } from "./MasonryGrid";
import { TemplateDrawer } from "./TemplateDrawer";
import { IngestWizard } from "./IngestWizard";
import { useFavorites } from "@/lib/use-favorites";

interface CatalogClientProps {
  initialTemplates: TemplateRecord[];
  updatedAt: string;
}

type DurationFilter = "all" | "long";
type SortOption = "recommended" | "stars" | "variables" | "latest";

const VISITED_KEY = "motioncopy_has_visited_v3";

const FRAMEWORK_OPTIONS = [
  { id: "all", label: "全部框架" },
  { id: "hyperframes", label: "HyperFrames" },
  { id: "remotion", label: "Remotion" },
  { id: "motion-canvas", label: "Motion Canvas" },
  { id: "web-animation", label: "Web Motion" },
];

export function CatalogClient({
  initialTemplates,
  updatedAt,
}: CatalogClientProps) {
  const [templates, setTemplates] = useState<TemplateRecord[]>(initialTemplates);

  // URL 同步筛选与抽屉状态
  const [queryInput, setQueryInput] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [category, setCategory] = useState<string>("全部");
  const [durationFilter, setDurationFilter] = useState<DurationFilter>("all");
  const [framework, setFramework] = useState<string>("all");
  const [sortBy, setSortBy] = useState<SortOption>("recommended");
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [activeSlug, setActiveSlug] = useState<string | null>(null);
  const [urlHydrated, setUrlHydrated] = useState(false);

  // Hero 回访折叠状态（首次展示紧凑 Hero，回访默认收成一行横幅）
  const [heroCollapsed, setHeroCollapsed] = useState(false);

  // 弹窗与 Toast
  const [ingestOpen, setIngestOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const { favorites, toggleFavorite, isFavorite } = useFavorites();

  const showToast = useCallback((message: string) => {
    setToast(message);
    setTimeout(() => {
      setToast((current) => (current === message ? null : current));
    }, 2400);
  }, []);

  // 初次挂载：从 URL 还原筛选与抽屉状态 + 判断回访折叠 Hero
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const qParam = params.get("q") ?? "";
    const catParam = params.get("cat") ?? "全部";
    const durParam = params.get("dur") === "long" ? "long" : "all";
    const fwParam = params.get("fw") ?? "all";
    const sortParam = (params.get("sort") as SortOption) || "recommended";
    const favParam = params.get("fav") === "1";
    const tParam = params.get("t");

    setQueryInput(qParam);
    setDebouncedQuery(qParam);
    if (catParam === "全部" || (MOTION_CATEGORIES as readonly string[]).includes(catParam)) {
      setCategory(catParam);
    }
    setDurationFilter(durParam);
    setFramework(fwParam);
    if (["recommended", "stars", "variables", "latest"].includes(sortParam)) {
      setSortBy(sortParam);
    }
    setOnlyFavorites(favParam);
    if (tParam) {
      setActiveSlug(tParam);
    }
    setUrlHydrated(true);

    try {
      const visited = window.localStorage.getItem(VISITED_KEY);
      if (visited === "1") {
        setHeroCollapsed(true);
      } else {
        window.localStorage.setItem(VISITED_KEY, "1");
      }
    } catch {
      // 忽略异常
    }
  }, []);

  // 搜索输入防抖（180ms）
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(queryInput), 180);
    return () => clearTimeout(timer);
  }, [queryInput]);

  // 将当前筛选与抽屉状态同步到 URL（不刷新页面，支持分享与刷新还原）
  useEffect(() => {
    if (!urlHydrated) return;
    const params = new URLSearchParams();
    if (debouncedQuery.trim()) params.set("q", debouncedQuery.trim());
    if (category !== "全部") params.set("cat", category);
    if (durationFilter !== "all") params.set("dur", durationFilter);
    if (framework !== "all") params.set("fw", framework);
    if (sortBy !== "recommended") params.set("sort", sortBy);
    if (onlyFavorites) params.set("fav", "1");
    if (activeSlug) params.set("t", activeSlug);

    const qs = params.toString();
    const nextUrl = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
    window.history.replaceState(null, "", nextUrl);
  }, [
    urlHydrated,
    debouncedQuery,
    category,
    durationFilter,
    framework,
    sortBy,
    onlyFavorites,
    activeSlug,
  ]);

  // 全局快捷键：按 "/" 聚焦搜索框
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey || activeSlug) {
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
      e.preventDefault();
      searchInputRef.current?.focus();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeSlug]);

  // 真实可核实的站点统计数字
  const siteStats = useMemo(() => {
    const totalVars = templates.reduce((sum, t) => sum + t.variables.length, 0);
    return {
      totalTemplates: templates.length,
      totalVars,
    };
  }, [templates]);

  // 统计每个分类胶囊的实时数量（基于当前收藏/搜索/框架/时长条件）
  const categoryCounts = useMemo(() => {
    const q = debouncedQuery.trim().toLowerCase();
    const base = templates.filter((item) => {
      if (onlyFavorites && !favorites.includes(item.slug)) return false;
      if (framework !== "all" && item.framework !== framework) return false;
      if (durationFilter === "long" && (!item.durationSec || item.durationSec < 30)) {
        return false;
      }
      if (!q) return true;
      const hay = [
        item.title,
        item.originalName,
        item.repoFullName,
        item.summary,
        item.creativeIntent ?? "",
        ...item.categories,
        ...item.styleTags,
        ...item.techStack,
        ...item.variables.map((v) => `${v.id} ${v.label}`),
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });

    const counts: Record<string, number> = { 全部: base.length };
    for (const cat of MOTION_CATEGORIES) {
      counts[cat] = base.filter((t) => t.categories.includes(cat)).length;
    }
    return counts;
  }, [templates, debouncedQuery, framework, durationFilter, onlyFavorites, favorites]);

  const filtered = useMemo(() => {
    const q = debouncedQuery.trim().toLowerCase();
    const list = templates.filter((item) => {
      if (onlyFavorites && !favorites.includes(item.slug)) return false;
      if (category !== "全部" && !item.categories.includes(category)) return false;
      if (framework !== "all" && item.framework !== framework) return false;
      if (durationFilter === "long" && (!item.durationSec || item.durationSec < 30)) {
        return false;
      }
      if (!q) return true;

      const haystack = [
        item.title,
        item.originalName,
        item.repoFullName,
        item.summary,
        item.creativeIntent ?? "",
        ...item.categories,
        ...item.styleTags,
        ...item.techStack,
        ...item.variables.map((v) => `${v.id} ${v.label}`),
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });

    if (sortBy === "stars") {
      return [...list].sort((a, b) => b.stars - a.stars);
    }
    if (sortBy === "variables") {
      return [...list].sort((a, b) => b.variables.length - a.variables.length);
    }
    if (sortBy === "latest") {
      return [...list].sort(
        (a, b) =>
          new Date(b.repoUpdatedAt).getTime() - new Date(a.repoUpdatedAt).getTime()
      );
    }
    return list;
  }, [
    templates,
    debouncedQuery,
    category,
    framework,
    durationFilter,
    sortBy,
    onlyFavorites,
    favorites,
  ]);

  const activeFilters = useMemo(() => {
    const chips: Array<{ id: string; label: string; clear: () => void }> = [];
    if (onlyFavorites) {
      chips.push({
        id: "fav",
        label: "仅看我的收藏",
        clear: () => setOnlyFavorites(false),
      });
    }
    if (category !== "全部") {
      chips.push({
        id: "cat",
        label: `分类：${category}`,
        clear: () => setCategory("全部"),
      });
    }
    if (durationFilter === "long") {
      chips.push({
        id: "dur",
        label: "时长：超过 30 秒",
        clear: () => setDurationFilter("all"),
      });
    }
    if (framework !== "all") {
      chips.push({
        id: "fw",
        label: `框架：${framework}`,
        clear: () => setFramework("all"),
      });
    }
    if (debouncedQuery.trim()) {
      chips.push({
        id: "q",
        label: `关键词：“${debouncedQuery.trim()}”`,
        clear: () => {
          setQueryInput("");
          setDebouncedQuery("");
        },
      });
    }
    return chips;
  }, [onlyFavorites, category, durationFilter, framework, debouncedQuery]);

  function clearAllFilters() {
    setQueryInput("");
    setDebouncedQuery("");
    setCategory("全部");
    setDurationFilter("all");
    setFramework("all");
    setOnlyFavorites(false);
  }

  // 抽屉当前选中模板与上下切换
  const activeDrawerTemplate = useMemo(() => {
    if (!activeSlug) return null;
    return (
      filtered.find((t) => t.slug === activeSlug) ??
      templates.find((t) => t.slug === activeSlug) ??
      null
    );
  }, [activeSlug, filtered, templates]);

  const drawerList = filtered.length > 0 ? filtered : templates;
  const activeDrawerIndex = activeDrawerTemplate
    ? Math.max(
        0,
        drawerList.findIndex((t) => t.slug === activeDrawerTemplate.slug)
      )
    : 0;

  const handleNavigateDrawer = useCallback(
    (direction: -1 | 1) => {
      if (drawerList.length <= 1) return;
      const nextIdx =
        (activeDrawerIndex + direction + drawerList.length) % drawerList.length;
      setActiveSlug(drawerList[nextIdx].slug);
    },
    [drawerList, activeDrawerIndex]
  );

  return (
    <div className="min-h-screen bg-[#F7F5F0] text-[#181818]">
      {/* 全局轻提示 Toast */}
      {toast && (
        <div className="fixed left-1/2 top-5 z-[60] flex -translate-x-1/2 items-center gap-2 rounded-full bg-[#181818] px-4 py-2 text-xs font-medium text-white shadow-xl">
          <CheckCircle2 className="h-3.5 w-3.5 text-[#C5F038]" />
          <span>{toast}</span>
        </div>
      )}

      {/* 顶部导航 Header */}
      <header className="sticky top-0 z-30 border-b border-[#E8E4DB] bg-[#F7F5F0]/92 backdrop-blur-md">
        <div className="mx-auto flex h-[64px] max-w-[1200px] items-center justify-between gap-3 px-4 sm:px-8">
          <div className="flex items-center gap-5">
            <a href="#top" className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#181818] text-sm font-black tracking-tighter text-[#C5F038]">
                M
              </span>
              <span className="text-lg font-bold tracking-tight text-[#181818]">
                motion<span className="font-normal text-[#6B6860]">copy</span>
              </span>
            </a>

            <nav className="hidden items-center gap-1.5 sm:flex">
              <button
                type="button"
                onClick={() => setOnlyFavorites(false)}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                  !onlyFavorites
                    ? "bg-[#C5F038] text-[#181818]"
                    : "text-[#6B6860] hover:bg-[#EAE6DC] hover:text-[#181818]"
                }`}
              >
                <LayoutGrid className="h-3.5 w-3.5" />
                动效广场
              </button>

              <button
                type="button"
                onClick={() => setOnlyFavorites((prev) => !prev)}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
                  onlyFavorites
                    ? "bg-[#181818] text-white"
                    : "text-[#6B6860] hover:bg-[#EAE6DC] hover:text-[#181818]"
                }`}
              >
                <Heart
                  className={`h-3.5 w-3.5 ${
                    onlyFavorites ? "fill-[#C5F038] text-[#C5F038]" : ""
                  }`}
                />
                我的收藏
                {favorites.length > 0 && (
                  <span
                    className={`rounded-full px-1.5 py-0.2 font-mono text-[10px] ${
                      onlyFavorites
                        ? "bg-[#C5F038] text-[#181818]"
                        : "bg-[#E5E1D8] text-[#181818]"
                    }`}
                  >
                    {favorites.length}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => setGuideOpen(true)}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium text-[#6B6860] transition hover:bg-[#EAE6DC] hover:text-[#181818]"
              >
                <GitBranch className="h-3.5 w-3.5" />
                采集规则
              </button>
            </nav>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setHeroCollapsed((c) => !c)}
              className="hidden cursor-pointer items-center gap-1 rounded-full border border-[#DFDAD0] bg-white px-3 py-1.5 text-[11px] font-medium text-[#6B6860] transition hover:border-[#181818] hover:text-[#181818] md:inline-flex"
            >
              {heroCollapsed ? (
                <>
                  展开简介 <ChevronDown className="h-3.5 w-3.5" />
                </>
              ) : (
                <>
                  收起简介 <ChevronUp className="h-3.5 w-3.5" />
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => setIngestOpen(true)}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[#181818] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#2E2E2E]"
            >
              <Plus className="h-3.5 w-3.5 text-[#C5F038]" />
              收录模板
            </button>
          </div>
        </div>
      </header>

      <main id="top" className="mx-auto max-w-[1200px] px-4 pb-24 sm:px-8">
        {/* 压缩版 Hero（约 260px，让首屏即露出模板；回访自动折叠为一行横幅） */}
        {heroCollapsed ? (
          <section className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E5E1D8] bg-white px-4 py-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-2 text-[#524F48]">
              <span className="rounded-full bg-[#C5F038] px-2.5 py-0.5 font-semibold text-[#181818]">
                开源直取
              </span>
              <span>
                已收录 <strong className="font-mono text-[#181818]">{siteStats.totalTemplates}</strong> 个开源模板 · 自动抽取{" "}
                <strong className="font-mono text-[#181818]">{siteStats.totalVars}</strong> 项可调参数 · 全部免登录直达源码
              </span>
            </div>
            <button
              type="button"
              onClick={() => setHeroCollapsed(false)}
              className="cursor-pointer font-medium text-[#181818] underline decoration-[#C5F038] decoration-2 underline-offset-2"
            >
              展开工作流演示
            </button>
          </section>
        ) : (
          <section className="grid items-center gap-6 border-b border-[#E5E1D8] py-6 lg:grid-cols-12 lg:py-7">
            <div className="space-y-3.5 lg:col-span-7">
              <div className="inline-flex flex-wrap items-center gap-2 rounded-full border border-[#E5E1D8] bg-white px-3 py-1 text-[11px] text-[#524F48]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#7FA800]" />
                <span>
                  已收录 <strong className="font-mono text-[#181818]">{siteStats.totalTemplates}</strong> 个开源模板 · 自动抽取{" "}
                  <strong className="font-mono text-[#181818]">{siteStats.totalVars}</strong> 项可调参数 · 全部免登录直达源码
                </span>
              </div>

              <h1 className="text-3xl font-extrabold leading-[1.15] tracking-tight text-[#181818] sm:text-[38px]">
                一人开源，<span className="lime-highlight">万人直接 Remix</span>
              </h1>

              {/* 精简双行流程对比卡 */}
              <div className="max-w-[500px] overflow-hidden rounded-2xl border border-[#E5E1D8] bg-white shadow-xs">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-[#F0ECE4] bg-[#FBF9F5] px-3.5 py-2 text-xs text-[#6B6860]">
                  <span className="w-[104px] shrink-0 font-medium">
                    传统 vibe motion
                  </span>
                  <span>找参考</span>
                  <ArrowRight className="h-3 w-3" />
                  <span className="text-[#9E4738] line-through decoration-[#C9523F] decoration-2">
                    AI 从零复刻
                  </span>
                  <ArrowRight className="h-3 w-3" />
                  <span>remix 内容</span>
                </div>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 bg-white px-3.5 py-2.5 text-xs font-semibold text-[#181818]">
                  <span className="w-[104px] shrink-0">MotionCopy</span>
                  <span>找参考</span>
                  <ArrowRight className="h-3 w-3 text-[#6B6860]" />
                  <span className="rounded bg-[#C5F038]/60 px-1.5 py-0.5">
                    侧滑调参数 → 复制成品 Prompt
                  </span>
                  <ArrowRight className="h-3 w-3 text-[#6B6860]" />
                  <span>直接出片</span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 pt-0.5">
                <button
                  type="button"
                  onClick={() => setIngestOpen(true)}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[#181818] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#2E2E2E]"
                >
                  收录开源动效仓库
                  <ArrowUpRight className="h-3.5 w-3.5 text-[#C5F038]" />
                </button>
                <button
                  type="button"
                  onClick={() => setGuideOpen(true)}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[#D8D3C8] bg-white px-4 py-2 text-xs font-semibold text-[#181818] transition hover:border-[#181818]"
                >
                  查看自动采集原理
                </button>
              </div>
            </div>

            <div className="lg:col-span-5">
              <div className="origin-center lg:scale-[0.92]">
                <HeroFlowDiagram />
              </div>
            </div>
          </section>
        )}

        {/* 吸顶筛选与搜索栏 */}
        <section
          id="plaza"
          className="sticky top-[64px] z-20 -mx-4 border-b border-[#E8E4DB]/80 bg-[#F7F5F0]/95 px-4 pb-3.5 pt-5 backdrop-blur-md sm:-mx-8 sm:px-8"
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2.5">
              <h2 className="text-xl font-bold tracking-tight text-[#181818]">
                {onlyFavorites ? "我的收藏动效" : "探索动效广场"}
              </h2>
              <span className="tabular-nums rounded-full bg-[#EAE6DC] px-2.5 py-0.5 font-mono text-xs font-semibold text-[#524F48]">
                {filtered.length}
              </span>
            </div>

            <div className="relative w-full sm:w-80">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6B6860]" />
              <input
                ref={searchInputRef}
                type="text"
                value={queryInput}
                onChange={(e) => setQueryInput(e.target.value)}
                placeholder="搜索标题、场景或参数…（按 / 聚焦）"
                className="w-full rounded-full border border-[#DFDAD0] bg-white py-2 pl-10 pr-8 text-xs text-[#181818] placeholder:text-[#6B6860] focus:border-[#181818] focus:outline-none"
              />
              {queryInput && (
                <button
                  type="button"
                  onClick={() => {
                    setQueryInput("");
                    setDebouncedQuery("");
                  }}
                  aria-label="清空搜索词"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer rounded-full p-1 text-[#6B6860] hover:bg-[#EFECE6]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* 5 大场景分类（带数量）+ 时长 + 框架 + 排序 */}
          <div className="mt-3.5 flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-1.5">
              {["全部", ...MOTION_CATEGORIES].map((cat) => {
                const count = categoryCounts[cat] ?? 0;
                const active = category === cat;
                const disabled = cat !== "全部" && count === 0 && !active;
                return (
                  <button
                    key={cat}
                    type="button"
                    disabled={disabled}
                    onClick={() => setCategory(cat)}
                    className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition ${
                      active
                        ? "bg-[#C5F038] font-semibold text-[#181818]"
                        : disabled
                          ? "cursor-not-allowed text-[#A8A399] opacity-65"
                          : "text-[#524F48] hover:bg-[#EAE6DC] hover:text-[#181818]"
                    }`}
                  >
                    <span>{cat}</span>
                    <span
                      className={`tabular-nums font-mono text-[10px] ${
                        active ? "text-[#181818]/80" : "text-[#6B6860]"
                      }`}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-full border border-[#DFDAD0] bg-white p-0.5 text-xs">
                {[
                  { id: "all", label: "不限时长" },
                  { id: "long", label: "超过 30 秒" },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setDurationFilter(opt.id as DurationFilter)}
                    className={`cursor-pointer rounded-full px-3 py-1 font-medium transition ${
                      durationFilter === opt.id
                        ? "bg-[#181818] text-white"
                        : "text-[#6B6860] hover:text-[#181818]"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <select
                value={framework}
                onChange={(e) => setFramework(e.target.value)}
                aria-label="按技术框架筛选"
                className="cursor-pointer rounded-full border border-[#DFDAD0] bg-white px-3 py-1.5 text-xs font-medium text-[#181818] focus:border-[#181818] focus:outline-none"
              >
                {FRAMEWORK_OPTIONS.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.label}
                  </option>
                ))}
              </select>

              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortOption)}
                aria-label="排序方式"
                className="cursor-pointer rounded-full border border-[#DFDAD0] bg-white px-3 py-1.5 text-xs font-medium text-[#181818] focus:border-[#181818] focus:outline-none"
              >
                <option value="recommended">默认推荐</option>
                <option value="stars">Star 最多</option>
                <option value="variables">可调参数最全</option>
                <option value="latest">最近更新</option>
              </select>
            </div>
          </div>

          {/* 当前激活的筛选条件标签栏 */}
          {activeFilters.length > 0 && (
            <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="text-[#6B6860]">当前筛选：</span>
              {activeFilters.map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  onClick={chip.clear}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[#D8D3C8] bg-white px-2.5 py-0.5 font-medium text-[#181818] hover:border-[#181818]"
                >
                  {chip.label}
                  <X className="h-3 w-3 text-[#6B6860]" />
                </button>
              ))}
              <button
                type="button"
                onClick={clearAllFilters}
                className="ml-1 cursor-pointer font-medium text-[#6B6860] underline hover:text-[#181818]"
              >
                一键清空
              </button>
            </div>
          )}
        </section>

        {/* 行优先多比例 Masonry 瀑布流 */}
        <section className="mt-6">
          {filtered.length === 0 ? (
            <div className="rounded-3xl border border-dashed border-[#D8D3C8] bg-white/75 px-6 py-16 text-center">
              <p className="text-sm font-medium text-[#181818]">
                {onlyFavorites
                  ? "你的收藏夹还是空的，点击任意卡片右上角心形即可收藏。"
                  : "当前筛选条件下暂无匹配的开源动效模板。"}
              </p>
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                <button
                  type="button"
                  onClick={clearAllFilters}
                  className="cursor-pointer rounded-full bg-[#181818] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#2E2E2E]"
                >
                  查看全部模板
                </button>
                {MOTION_CATEGORIES.filter((c) => (categoryCounts[c] ?? 0) > 0)
                  .slice(0, 3)
                  .map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => {
                        setOnlyFavorites(false);
                        setQueryInput("");
                        setDebouncedQuery("");
                        setCategory(c);
                      }}
                      className="cursor-pointer rounded-full border border-[#DFDAD0] bg-white px-3.5 py-1.5 text-xs text-[#181818] hover:border-[#181818]"
                    >
                      逛逛「{c}」
                    </button>
                  ))}
              </div>
            </div>
          ) : (
            <MasonryGrid
              items={filtered}
              renderItem={(template) => (
                <TemplateCard
                  template={template}
                  highlightQuery={debouncedQuery}
                  isFavorite={isFavorite(template.slug)}
                  onToggleFavorite={(slug) => {
                    const willFav = !isFavorite(slug);
                    toggleFavorite(slug);
                    showToast(willFav ? "已添加到我的收藏" : "已从收藏夹移除");
                  }}
                  onOpenDrawer={(slug) => setActiveSlug(slug)}
                  onSelectCategory={(cat) => setCategory(cat)}
                  onToast={showToast}
                />
              )}
            />
          )}
        </section>
      </main>

      {/* 移动端底部快捷 Tab 栏 */}
      <nav className="fixed inset-x-0 bottom-0 z-30 flex items-center justify-around border-t border-[#E5E1D8] bg-[#FCFBF8]/95 py-2 backdrop-blur-md sm:hidden">
        <button
          type="button"
          onClick={() => setOnlyFavorites(false)}
          className={`flex flex-col items-center gap-0.5 text-[11px] font-medium ${
            !onlyFavorites ? "text-[#181818]" : "text-[#6B6860]"
          }`}
        >
          <LayoutGrid className="h-4 w-4" />
          广场
        </button>
        <button
          type="button"
          onClick={() => setOnlyFavorites(true)}
          className={`flex flex-col items-center gap-0.5 text-[11px] font-medium ${
            onlyFavorites ? "text-[#181818]" : "text-[#6B6860]"
          }`}
        >
          <Heart className="h-4 w-4" />
          收藏 ({favorites.length})
        </button>
        <button
          type="button"
          onClick={() => setIngestOpen(true)}
          className="flex flex-col items-center gap-0.5 text-[11px] font-semibold text-[#181818]"
        >
          <Plus className="h-4 w-4" />
          收录
        </button>
      </nav>

      {/* 页脚 */}
      <footer className="border-t border-[#E5E1D8] bg-[#F2EFE8]">
        <div className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-3 px-4 py-6 text-xs text-[#6B6860] sm:px-8">
          <div className="flex items-center gap-2">
            <span className="font-bold text-[#181818]">MotionCopy</span>
            <span>· 开源 Vibe Motion 模板自动聚合与 Remix 工作台</span>
          </div>
          <div className="font-mono text-[11px]">
            最近同步：{new Date(updatedAt).toLocaleString("zh-CN", { hour12: false })}
          </div>
        </div>
      </footer>

      {/* 侧滑预览 + Remix 工作台抽屉（不跳页） */}
      <TemplateDrawer
        template={activeDrawerTemplate}
        allTemplates={templates}
        currentIndex={activeDrawerIndex}
        totalCount={drawerList.length}
        isFavorite={
          activeDrawerTemplate ? isFavorite(activeDrawerTemplate.slug) : false
        }
        onToggleFavorite={(slug) => {
          const willFav = !isFavorite(slug);
          toggleFavorite(slug);
          showToast(willFav ? "已添加到我的收藏" : "已从收藏夹移除");
        }}
        onClose={() => setActiveSlug(null)}
        onNavigate={handleNavigateDrawer}
        onSelectTemplate={(slug) => setActiveSlug(slug)}
        onToast={showToast}
      />

      {/* 3 步可视化收录向导 */}
      <IngestWizard
        open={ingestOpen}
        onClose={() => setIngestOpen(false)}
        onCommitted={(incoming) => {
          setTemplates((prev) => [
            incoming,
            ...prev.filter((item) => item.slug !== incoming.slug),
          ]);
          showToast(`已上架新模板：${incoming.title}`);
        }}
      />

      {/* 自动采集原理说明弹窗 */}
      {guideOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#181818]/45 p-4 backdrop-blur-xs"
          onClick={() => setGuideOpen(false)}
        >
          <div
            className="w-full max-w-lg rounded-3xl border border-[#E5E1D8] bg-[#FCFBF8] p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#181818]">
                MotionCopy 自动化采集与 Remix 工作台原理
              </h3>
              <button
                type="button"
                onClick={() => setGuideOpen(false)}
                aria-label="关闭说明弹窗"
                className="cursor-pointer rounded-full p-1.5 text-[#6B6860] hover:bg-[#EFECE6] hover:text-[#181818]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <ol className="mt-4 space-y-3 text-xs leading-relaxed text-[#4A4741]">
              <li className="flex items-start gap-3 rounded-2xl border border-[#ECE8DF] bg-white p-3.5">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#C5F038] font-mono text-[11px] font-bold text-[#181818]">
                  1
                </span>
                <div>
                  <div className="font-semibold text-[#181818]">
                    GitHub 定时搜索 + 媒体去重
                  </div>
                  <p className="mt-0.5 text-[#6B6860]">
                    每日自动发现 HyperFrames / Remotion / Motion Canvas 公开仓库，自动拦截框架官方通用 Logo 动图，并读取真实宽高比供瀑布流排版。
                  </p>
                </div>
              </li>
              <li className="flex items-start gap-3 rounded-2xl border border-[#ECE8DF] bg-white p-3.5">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#C5F038] font-mono text-[11px] font-bold text-[#181818]">
                  2
                </span>
                <div>
                  <div className="font-semibold text-[#181818]">
                    侧滑预览抽屉 + 自动生成可调控件
                  </div>
                  <p className="mt-0.5 text-[#6B6860]">
                    点击卡片不跳页直接滑出预览抽屉，按源码抽离出的变量 Schema 自动渲染开关、分段与滑块，支持 ← → 键盘连续翻阅。
                  </p>
                </div>
              </li>
              <li className="flex items-start gap-3 rounded-2xl border border-[#ECE8DF] bg-white p-3.5">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#C5F038] font-mono text-[11px] font-bold text-[#181818]">
                  3
                </span>
                <div>
                  <div className="font-semibold text-[#181818]">
                    成品级 Diff Prompt（0 占位符）
                  </div>
                  <p className="mt-0.5 text-[#6B6860]">
                    只把用户修改过的参数差量写入 Prompt，并按 Claude Code / Cursor / 通用 AI 定制执行步骤，复制即可直接用。
                  </p>
                </div>
              </li>
            </ol>

            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={() => setGuideOpen(false)}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[#181818] px-5 py-2 text-xs font-semibold text-white hover:bg-[#2E2E2E]"
              >
                <Sparkles className="h-3.5 w-3.5 text-[#C5F038]" />
                我知道了
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
