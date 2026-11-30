"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, Search, X } from "lucide-react";
import { MOTION_CATEGORIES, type TemplateRecord } from "@/types/template";
import { apiFetch } from "@/lib/api-client";
import { useAuth } from "@/contexts/AuthContext";
import { useFavorites } from "@/lib/use-favorites";
import { MasonryGrid } from "@/components/MasonryGrid";
import { TemplateCard } from "@/components/TemplateCard";
import { TemplateDrawer } from "@/components/TemplateDrawer";

type DurationFilter = "all" | "long";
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
  const { favorites, toggleFavorite, isFavorite } = useFavorites();

  const [templates, setTemplates] = useState<TemplateRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [remoteFavs, setRemoteFavs] = useState<string[]>([]);

  const [queryInput, setQueryInput] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [category, setCategory] = useState("全部");
  const [durationFilter, setDurationFilter] = useState<DurationFilter>("all");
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
    const dur = params.get("dur") === "long" ? "long" : "all";
    const fw = params.get("fw") ?? "all";
    const sort = (params.get("sort") as SortOption) || "recommended";
    const t = params.get("t");

    setQueryInput(q);
    setDebouncedQuery(q);
    if (cat === "全部" || (MOTION_CATEGORIES as readonly string[]).includes(cat)) {
      setCategory(cat);
    }
    setDurationFilter(dur);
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
    if (durationFilter !== "all") params.set("dur", durationFilter);
    if (framework !== "all") params.set("fw", framework);
    if (sortBy !== "recommended") params.set("sort", sortBy);
    if (activeSlug) params.set("t", activeSlug);
    const qs = params.toString();
    window.history.replaceState(
      null,
      "",
      qs ? `${window.location.pathname}?${qs}` : window.location.pathname
    );
  }, [hydrated, debouncedQuery, category, durationFilter, framework, sortBy, activeSlug]);

  const checkIsFavorite = useCallback(
    (slug: string) => (user ? remoteFavs.includes(slug) : isFavorite(slug)),
    [user, remoteFavs, isFavorite]
  );

  const handleToggleFavorite = useCallback(
    async (slug: string) => {
      if (!user) {
        const willAdd = !isFavorite(slug);
        toggleFavorite(slug);
        showToast(willAdd ? "已收藏到本地" : "已取消本地收藏");
        return;
      }
      const currentlyFav = remoteFavs.includes(slug);
      try {
        if (currentlyFav) {
          await apiFetch(`/me/favorites/${slug}`, { method: "DELETE" });
          setRemoteFavs((prev) => prev.filter((s) => s !== slug));
          showToast("已取消云端收藏");
        } else {
          await apiFetch(`/me/favorites/${slug}`, { method: "POST" });
          setRemoteFavs((prev) => [slug, ...prev]);
          showToast("已保存到云端收藏");
        }
      } catch {
        showToast("收藏状态同步失败");
      }
    },
    [user, remoteFavs, isFavorite, toggleFavorite, showToast]
  );

  const categoryCounts = useMemo(() => {
    const q = debouncedQuery.trim().toLowerCase();
    const base = templates.filter((item) => {
      if (framework !== "all" && item.framework !== framework) return false;
      if (durationFilter === "long" && (!item.durationSec || item.durationSec < 30)) {
        return false;
      }
      if (!q) return true;
      return `${item.title} ${item.repoFullName} ${item.summary} ${item.categories.join(" ")}`
        .toLowerCase()
        .includes(q);
    });
    const counts: Record<string, number> = { 全部: base.length };
    for (const c of MOTION_CATEGORIES) {
      counts[c] = base.filter((t) => t.categories.includes(c)).length;
    }
    return counts;
  }, [templates, debouncedQuery, framework, durationFilter]);

  const filtered = useMemo(() => {
    const q = debouncedQuery.trim().toLowerCase();
    const list = templates.filter((item) => {
      if (category !== "全部" && !item.categories.includes(category)) return false;
      if (framework !== "all" && item.framework !== framework) return false;
      if (durationFilter === "long" && (!item.durationSec || item.durationSec < 30)) {
        return false;
      }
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
          new Date(b.repoUpdatedAt).getTime() - new Date(a.repoUpdatedAt).getTime()
      );
    }
    return list;
  }, [templates, debouncedQuery, category, framework, durationFilter, sortBy]);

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
    <main className="mx-auto max-w-[1240px] px-5 pb-16 pt-6 sm:px-8">
      {toast && (
        <div className="fixed left-1/2 top-5 z-[60] flex -translate-x-1/2 items-center gap-2 rounded-full bg-[var(--mc-ink)] px-4 py-2 text-xs font-medium text-[var(--mc-surface)] shadow-xl">
          <CheckCircle2 className="h-3.5 w-3.5 text-[var(--mc-accent)]" />
          <span>{toast}</span>
        </div>
      )}

      {/* 顶部标题 + 搜索 */}
      <div className="flex flex-col gap-4 border-b border-[var(--mc-border)] pb-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2.5">
          <h1 className="text-2xl font-extrabold tracking-tight">开源动效广场</h1>
          <span className="tabular-nums rounded-full bg-[var(--mc-surface-muted)] px-2.5 py-0.5 font-mono text-xs font-semibold text-[var(--mc-ink-muted)]">
            {filtered.length}
          </span>
        </div>

        <div className="relative w-full sm:w-80">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--mc-ink-muted)]" />
          <input
            ref={searchRef}
            type="text"
            value={queryInput}
            onChange={(e) => setQueryInput(e.target.value)}
            placeholder="搜索标题、场景或参数…"
            className="w-full rounded-full border border-[var(--mc-border)] bg-[var(--mc-surface)] py-2 pl-10 pr-8 text-xs text-[var(--mc-ink)] placeholder:text-[var(--mc-ink-muted)] focus:border-[var(--mc-ink)] focus:outline-none"
          />
          {queryInput && (
            <button
              type="button"
              onClick={() => {
                setQueryInput("");
                setDebouncedQuery("");
              }}
              aria-label="清空搜索"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer rounded-full p-1 text-[var(--mc-ink-muted)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* 筛选栏 */}
      <div className="mt-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-1.5">
          {["全部", ...MOTION_CATEGORIES].map((cat) => {
            const count = categoryCounts[cat] ?? 0;
            const active = category === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
                  active
                    ? "bg-[var(--mc-accent)] font-semibold text-[var(--mc-accent-ink)]"
                    : "text-[var(--mc-ink-muted)] hover:bg-[var(--mc-surface-muted)] hover:text-[var(--mc-ink)]"
                }`}
              >
                <span>{cat}</span>
                <span className="tabular-nums font-mono text-[10px] opacity-80">
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-full border border-[var(--mc-border)] bg-[var(--mc-surface)] p-0.5 text-xs">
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
                    ? "bg-[var(--mc-ink)] text-[var(--mc-surface)]"
                    : "text-[var(--mc-ink-muted)]"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <select
            value={framework}
            onChange={(e) => setFramework(e.target.value)}
            aria-label="技术框架"
            className="cursor-pointer rounded-full border border-[var(--mc-border)] bg-[var(--mc-surface)] px-3 py-1.5 text-xs font-medium text-[var(--mc-ink)]"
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
            className="cursor-pointer rounded-full border border-[var(--mc-border)] bg-[var(--mc-surface)] px-3 py-1.5 text-xs font-medium text-[var(--mc-ink)]"
          >
            <option value="recommended">默认推荐</option>
            <option value="stars">Star 最多</option>
            <option value="variables">参数最全</option>
            <option value="latest">最近更新</option>
          </select>
        </div>
      </div>

      {/* 瀑布流画廊 */}
      <div className="mt-6">
        {loading ? (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-64 animate-pulse rounded-2xl bg-[var(--mc-surface-muted)]"
              />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="rounded-3xl border border-dashed border-[var(--mc-border)] bg-[var(--mc-surface)] py-16 text-center">
            <p className="text-sm text-[var(--mc-ink-muted)]">
              暂无符合筛选条件的已上架模板。
            </p>
            <button
              type="button"
              onClick={() => {
                setQueryInput("");
                setDebouncedQuery("");
                setCategory("全部");
                setDurationFilter("all");
                setFramework("all");
              }}
              className="mt-3 cursor-pointer rounded-full bg-[var(--mc-ink)] px-4 py-1.5 text-xs font-semibold text-[var(--mc-surface)]"
            >
              清空筛选
            </button>
          </div>
        ) : (
          <MasonryGrid
            items={filtered}
            renderItem={(tpl) => (
              <TemplateCard
                template={tpl}
                highlightQuery={debouncedQuery}
                isFavorite={checkIsFavorite(tpl.slug)}
                onToggleFavorite={(s) => void handleToggleFavorite(s)}
                onOpenDrawer={(s) => setActiveSlug(s)}
                onSelectCategory={(cat) => setCategory(cat)}
                onToast={showToast}
              />
            )}
          />
        )}
      </div>

      <TemplateDrawer
        template={activeTemplate}
        allTemplates={templates}
        currentIndex={activeIdx}
        totalCount={drawerList.length}
        isFavorite={activeTemplate ? checkIsFavorite(activeTemplate.slug) : false}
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
