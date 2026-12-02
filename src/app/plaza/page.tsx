"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, Search, X } from "lucide-react";
import { MOTION_CATEGORIES, type TemplateRecord } from "@/types/template";
import { apiFetch } from "@/lib/api-client";
import { useAuth } from "@/contexts/AuthContext";
import { useFavorites } from "@/lib/use-favorites";
import { TemplateCard } from "@/components/TemplateCard";
import { TemplateDrawer } from "@/components/TemplateDrawer";

type SortOption = "recommended" | "stars" | "variables" | "latest";

const FRAMEWORK_OPTIONS = [
  { id: "all", label: "全部框架" },
  { id: "hyperframes", label: "HyperFrames" },
  { id: "remotion", label: "Remotion" },
  { id: "motion-canvas", label: "Motion Canvas" },
  { id: "web-animation", label: "Web Motion" },
];

export default function PlazaPage() {
  const { user } = useAuth();
  const { toggleFavorite, isFavorite } = useFavorites();

  const [templates, setTemplates] = useState<TemplateRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [remoteFavs, setRemoteFavs] = useState<string[]>([]);

  const [queryInput, setQueryInput] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [category, setCategory] = useState("全部");
  const [framework, setFramework] = useState("all");
  const [sortBy, setSortBy] = useState<SortOption>("recommended");
  const [activeSlug, setActiveSlug] = useState<string | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const searchRef = useRef<HTMLInputElement>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 2200);
  }, []);

  useEffect(() => {
    apiFetch<{ total: number; items: TemplateRecord[] }>("/templates")
      .then((res) => setTemplates(res.items))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!user) {
      setRemoteFavs([]);
      return;
    }
    apiFetch<{ slugs: string[] }>("/me/favorites")
      .then((res) => setRemoteFavs(res.slugs))
      .catch(() => {});
  }, [user]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const q = params.get("q") ?? "";
    const cat = params.get("cat") ?? "全部";
    const fw = params.get("fw") ?? "all";
    const sort = (params.get("sort") as SortOption) || "recommended";
    const t = params.get("t");

    setQueryInput(q);
    setDebouncedQuery(q);
    if (
      cat === "全部" ||
      (MOTION_CATEGORIES as readonly string[]).includes(cat)
    ) {
      setCategory(cat);
    }
    setFramework(fw);
    if (["recommended", "stars", "variables", "latest"].includes(sort)) {
      setSortBy(sort);
    }
    if (t) setActiveSlug(t);
    setHydrated(true);
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(queryInput), 180);
    return () => clearTimeout(timer);
  }, [queryInput]);

  useEffect(() => {
    if (!hydrated) return;
    const params = new URLSearchParams();
    if (debouncedQuery.trim()) params.set("q", debouncedQuery.trim());
    if (category !== "全部") params.set("cat", category);
    if (framework !== "all") params.set("fw", framework);
    if (sortBy !== "recommended") params.set("sort", sortBy);
    if (activeSlug) params.set("t", activeSlug);
    const qs = params.toString();
    window.history.replaceState(
      null,
      "",
      qs ? `${window.location.pathname}?${qs}` : window.location.pathname
    );
  }, [hydrated, debouncedQuery, category, framework, sortBy, activeSlug]);

  const checkIsFavorite = useCallback(
    (slug: string) => (user ? remoteFavs.includes(slug) : isFavorite(slug)),
    [user, remoteFavs, isFavorite]
  );

  const handleToggleFavorite = useCallback(
    async (slug: string) => {
      if (!user) {
        const willAdd = !isFavorite(slug);
        toggleFavorite(slug);
        showToast(willAdd ? "已收藏" : "已取消");
        return;
      }
      const currentlyFav = remoteFavs.includes(slug);
      try {
        if (currentlyFav) {
          await apiFetch(`/me/favorites/${slug}`, { method: "DELETE" });
          setRemoteFavs((prev) => prev.filter((s) => s !== slug));
          showToast("已取消收藏");
        } else {
          await apiFetch(`/me/favorites/${slug}`, { method: "POST" });
          setRemoteFavs((prev) => [slug, ...prev]);
          showToast("已收藏");
        }
      } catch {
        showToast("同步失败");
      }
    },
    [user, remoteFavs, isFavorite, toggleFavorite, showToast]
  );

  const filtered = useMemo(() => {
    const q = debouncedQuery.trim().toLowerCase();
    const list = templates.filter((item) => {
      if (category !== "全部" && !item.categories.includes(category)) return false;
      if (framework !== "all" && item.framework !== framework) return false;
      if (!q) return true;
      return `${item.title} ${item.repoFullName} ${item.summary} ${item.categories.join(" ")} ${item.variables.map((v) => v.id).join(" ")}`
        .toLowerCase()
        .includes(q);
    });
    if (sortBy === "stars") return [...list].sort((a, b) => b.stars - a.stars);
    if (sortBy === "variables") {
      return [...list].sort((a, b) => b.variables.length - a.variables.length);
    }
    if (sortBy === "latest") {
      return [...list].sort(
        (a, b) =>
          new Date(b.repoUpdatedAt).getTime() -
          new Date(a.repoUpdatedAt).getTime()
      );
    }
    return list;
  }, [templates, debouncedQuery, category, framework, sortBy]);

  const activeTemplate = useMemo(
    () =>
      activeSlug
        ? filtered.find((t) => t.slug === activeSlug) ??
          templates.find((t) => t.slug === activeSlug) ??
          null
        : null,
    [activeSlug, filtered, templates]
  );

  const drawerList = filtered.length > 0 ? filtered : templates;
  const activeIdx = activeTemplate
    ? Math.max(0, drawerList.findIndex((t) => t.slug === activeTemplate.slug))
    : 0;

  return (
    <main className="mx-auto max-w-[1160px] px-5 pb-16 pt-8 sm:px-8">
      {toast && (
        <div className="fixed left-1/2 top-5 z-[60] flex -translate-x-1/2 items-center gap-2 rounded-full bg-[var(--mc-ink)] px-4 py-2 text-xs font-medium text-[var(--mc-surface)] shadow-xl">
          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
          <span>{toast}</span>
        </div>
      )}

      {/* 极简大数字页头 */}
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex items-end gap-3">
          <span className="font-mono text-4xl font-black leading-none tracking-tighter tabular-nums sm:text-5xl">
            {String(filtered.length).padStart(2, "0")}
          </span>
          <div className="pb-0.5">
            <div className="font-mono text-[10px] font-semibold uppercase tracking-widest text-[var(--mc-ink-muted)]">
              UI MOTION
            </div>
            <h1 className="text-xl font-extrabold leading-tight tracking-tight sm:text-2xl">
              动效广场
            </h1>
          </div>
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--mc-ink-muted)]" />
          <input
            ref={searchRef}
            type="text"
            value={queryInput}
            onChange={(e) => setQueryInput(e.target.value)}
            placeholder="搜索…"
            className="mc-card w-full rounded-full py-2 pl-10 pr-8 text-xs text-[var(--mc-ink)] placeholder:text-[var(--mc-ink-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--mc-ink)]"
          />
          {queryInput && (
            <button
              type="button"
              onClick={() => {
                setQueryInput("");
                setDebouncedQuery("");
              }}
              aria-label="清空"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer rounded-full p-1 text-[var(--mc-ink-muted)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </header>

      {/* 极简筛选栏 */}
      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {["全部", ...MOTION_CATEGORIES].map((cat) => {
            const active = category === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`cursor-pointer rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
                  active
                    ? "bg-[var(--mc-ink)] font-semibold text-[var(--mc-surface)]"
                    : "mc-card text-[var(--mc-ink-muted)] hover:text-[var(--mc-ink)]"
                }`}
              >
                {cat}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <select
            value={framework}
            onChange={(e) => setFramework(e.target.value)}
            aria-label="框架"
            className="mc-card cursor-pointer rounded-full px-3 py-1.5 text-xs font-medium text-[var(--mc-ink)] focus:outline-none"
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
            aria-label="排序"
            className="mc-card cursor-pointer rounded-full px-3 py-1.5 text-xs font-medium text-[var(--mc-ink)] focus:outline-none"
          >
            <option value="recommended">推荐</option>
            <option value="stars">Star</option>
            <option value="variables">参数</option>
            <option value="latest">最新</option>
          </select>
        </div>
      </div>

      {/* 规整 4 列 Bento 标本矩阵 */}
      <div className="mt-6">
        {loading ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
              <div
                key={i}
                className="h-52 animate-pulse rounded-[22px] bg-[var(--mc-surface)]"
              />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="mc-card rounded-[24px] py-16 text-center">
            <p className="text-xs text-[var(--mc-ink-muted)]">暂无匹配模板</p>
            <button
              type="button"
              onClick={() => {
                setQueryInput("");
                setDebouncedQuery("");
                setCategory("全部");
                setFramework("all");
              }}
              className="mt-3 cursor-pointer rounded-full bg-[var(--mc-ink)] px-4 py-1.5 text-xs font-semibold text-[var(--mc-surface)]"
            >
              重置
            </button>
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {filtered.map((tpl, idx) => (
              <TemplateCard
                key={tpl.slug}
                template={tpl}
                indexNumber={idx + 1}
                highlightQuery={debouncedQuery}
                isFavorite={checkIsFavorite(tpl.slug)}
                onToggleFavorite={(s) => void handleToggleFavorite(s)}
                onOpenDrawer={(s) => setActiveSlug(s)}
                onSelectCategory={(cat) => setCategory(cat)}
                onToast={showToast}
              />
            ))}
          </div>
        )}
      </div>

      <TemplateDrawer
        template={activeTemplate}
        allTemplates={templates}
        currentIndex={activeIdx}
        totalCount={drawerList.length}
        isFavorite={
          activeTemplate ? checkIsFavorite(activeTemplate.slug) : false
        }
        onToggleFavorite={(s) => void handleToggleFavorite(s)}
        onClose={() => setActiveSlug(null)}
        onNavigate={(dir) => {
          if (drawerList.length <= 1) return;
          const next = (activeIdx + dir + drawerList.length) % drawerList.length;
          setActiveSlug(drawerList[next].slug);
        }}
        onSelectTemplate={(s) => setActiveSlug(s)}
        onToast={showToast}
      />
    </main>
  );
}
