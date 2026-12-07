"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import {
  Bookmark,
  CalendarCheck2,
  CheckCircle2,
  Clock,
  Coins,
  Copy,
  Crown,
  Film,
  Heart,
  Loader2,
  LogIn,
  Play,
  RotateCcw,
  Search,
  Shield,
  Sparkles,
  Trash2,
} from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { apiFetch, cachedApiFetch, isAbortError } from "@/lib/api-client";
import {
  CREDIT_BIZ_TYPE_LABELS,
  formatMembershipExpiry,
  getTierLabel,
  TIER_META,
} from "@/lib/membership";
import { AdminPagination } from "@/components/AdminPagination";
import { CheckinCalendarCard } from "@/components/CheckinCalendarCard";
import { MembershipCenterPanel } from "@/components/MembershipCenterPanel";
import { ThemedSelect } from "@/components/ThemedSelect";
import { WorkbenchThumbPreview } from "@/components/WorkbenchThumbPreview";

const WorkbenchJobModal = dynamic(
  () => import("@/components/WorkbenchJobModal").then((m) => m.WorkbenchJobModal),
  { ssr: false }
);
import {
  formatElapsedDuration,
  formatFullDateTime,
  formatRelativeTime,
} from "@/lib/time-format";
import type {
  CreditLogRecord,
  CreditLogsPageResponse,
  MembershipOverviewResponse,
  RemixDraftRecord,
  SpeedTier,
  TemplateRecord,
  WorkbenchJobListResponse,
  WorkbenchJobRecord,
  WorkbenchTemplatePreset,
} from "@/types/template";

type MeTab =
  | "works"
  | "checkin"
  | "membership"
  | "credits"
  | "favorites"
  | "drafts"
  | "profile";
type WorkStatusFilter = "all" | "completed" | "active" | "failed";

const STATUS_META: Record<string, { label: string; dot: string }> = {
  queued: { label: "等待中", dot: "bg-sky-500" },
  processing: { label: "制作中", dot: "bg-amber-500 animate-pulse" },
  completed: { label: "已完成", dot: "bg-emerald-500" },
  failed: { label: "失败", dot: "bg-rose-500" },
};

const TIER_LABELS: Record<SpeedTier, string> = {
  fast: "快速",
  svip: "SVIP",
  turbo: "极速",
};

export default function MePage() {
  const { user, setLoginModalOpen, logout, refreshMe } = useAuth();
  const [tab, setTab] = useState<MeTab>("works");
  const [favItems, setFavItems] = useState<TemplateRecord[]>([]);
  const [drafts, setDrafts] = useState<RemixDraftRecord[]>([]);

  // 会员中心与签到总览状态
  const [membershipOverview, setMembershipOverview] =
    useState<MembershipOverviewResponse | null>(null);

  // 积分流水（分页 + 筛选 + 统计）
  const [creditLogs, setCreditLogs] = useState<CreditLogRecord[]>([]);
  const [creditSummary, setCreditSummary] = useState({
    total_earned: 0,
    total_spent: 0,
    month_earned: 0,
    month_spent: 0,
  });
  const [creditPage, setCreditPage] = useState(1);
  const [creditPageSize, setCreditPageSize] = useState(15);
  const [creditTotal, setCreditTotal] = useState(0);
  const [creditTotalPages, setCreditTotalPages] = useState(1);
  const [creditBizType, setCreditBizType] = useState("all");
  const [creditDirection, setCreditDirection] = useState<"all" | "in" | "out">("all");
  const [creditsLoading, setCreditsLoading] = useState(false);

  // 作品库分页与筛选状态
  const [templates, setTemplates] = useState<WorkbenchTemplatePreset[]>([]);
  const [works, setWorks] = useState<WorkbenchJobRecord[]>([]);
  const [worksTotal, setWorksTotal] = useState(0);
  const [worksPage, setWorksPage] = useState(1);
  const [worksPageSize, setWorksPageSize] = useState(9);
  const [worksTotalPages, setWorksTotalPages] = useState(1);
  const [worksStatus, setWorksStatus] = useState<WorkStatusFilter>("all");
  const [worksTemplate, setWorksTemplate] = useState<string>("all");
  const [worksQueryInput, setWorksQueryInput] = useState("");
  const [worksQuery, setWorksQuery] = useState("");
  const [worksLoading, setWorksLoading] = useState(false);
  const [deletingWorkId, setDeletingWorkId] = useState<number | null>(null);
  const [viewingWork, setViewingWork] = useState<WorkbenchJobRecord | null>(
    null
  );

  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const loadedTabsRef = useRef<{
    favorites: boolean;
    drafts: boolean;
    credits: boolean;
  }>({ favorites: false, drafts: false, credits: false });

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(
      () => setToast((c) => (c === msg ? null : c)),
      2200
    );
  }, []);

  // 支持通过 /me?tab=checkin 等 URL 参数定位 Tab
  useEffect(() => {
    if (typeof window === "undefined") return;
    const t = new URLSearchParams(window.location.search).get("tab");
    if (
      t === "works" ||
      t === "checkin" ||
      t === "membership" ||
      t === "credits" ||
      t === "favorites" ||
      t === "drafts" ||
      t === "profile"
    ) {
      setTab(t);
    }
  }, []);

  // 搜索关键字轻防抖
  useEffect(() => {
    const timer = setTimeout(() => {
      setWorksQuery(worksQueryInput.trim());
      setWorksPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [worksQueryInput]);

  useEffect(() => {
    const ctrl = new AbortController();
    cachedApiFetch<{ templates: WorkbenchTemplatePreset[] }>(
      "/workbench/presets",
      300_000,
      { signal: ctrl.signal }
    )
      .then((res) => setTemplates(res.templates))
      .catch(() => {});
    return () => ctrl.abort();
  }, []);

  // 用户切换或退出时重置 Tab 懒加载标记
  useEffect(() => {
    loadedTabsRef.current = { favorites: false, drafts: false, credits: false };
    if (!user) {
      setFavItems([]);
      setDrafts([]);
      setCreditLogs([]);
      setMembershipOverview(null);
    }
  }, [user?.id, user]);

  const loadMembershipOverview = useCallback(async () => {
    if (!user) return;
    try {
      const data = await apiFetch<MembershipOverviewResponse>(
        "/membership/overview"
      );
      setMembershipOverview(data);
    } catch {
      // 忽略静默错误
    }
  }, [user]);

  const loadCreditLogs = useCallback(
    async (signal?: AbortSignal) => {
      if (!user) return;
      setCreditsLoading(true);
      try {
        const params = new URLSearchParams({
          page: String(creditPage),
          page_size: String(creditPageSize),
          biz_type: creditBizType,
          direction: creditDirection,
        });
        const res = await apiFetch<CreditLogsPageResponse>(
          `/credits/logs?${params.toString()}`,
          { signal }
        );
        if (signal?.aborted) return;
        setCreditLogs(res.items);
        setCreditSummary(res.summary);
        setCreditTotal(res.total);
        setCreditTotalPages(res.total_pages);
        if (res.page !== creditPage) setCreditPage(res.page);
      } catch (err) {
        if (!isAbortError(err)) {
          showToast(err instanceof Error ? err.message : "加载积分流水失败");
        }
      } finally {
        if (!signal?.aborted) setCreditsLoading(false);
      }
    },
    [user, creditPage, creditPageSize, creditBizType, creditDirection, showToast]
  );

  // 按需加载非激活 Tab 数据，减少首屏并发请求数，兼容 React StrictMode 双挂载
  useEffect(() => {
    if (!user) return;
    const ctrl = new AbortController();
    if (tab === "favorites" && !loadedTabsRef.current.favorites) {
      apiFetch<{ items: TemplateRecord[] }>("/me/favorites", {
        signal: ctrl.signal,
      })
        .then((res) => {
          if (ctrl.signal.aborted) return;
          loadedTabsRef.current.favorites = true;
          setFavItems(res.items);
        })
        .catch(() => {});
    } else if (tab === "drafts" && !loadedTabsRef.current.drafts) {
      apiFetch<RemixDraftRecord[]>("/me/drafts", { signal: ctrl.signal })
        .then((res) => {
          if (ctrl.signal.aborted) return;
          loadedTabsRef.current.drafts = true;
          setDrafts(res);
        })
        .catch(() => {});
    } else if (tab === "membership" || tab === "checkin") {
      void loadMembershipOverview();
    }
    return () => ctrl.abort();
  }, [user, tab, loadMembershipOverview]);

  useEffect(() => {
    if (!user || tab !== "credits") return;
    const ctrl = new AbortController();
    void loadCreditLogs(ctrl.signal);
    return () => ctrl.abort();
  }, [user, tab, loadCreditLogs]);

  const loadWorks = useCallback(
    async (signal?: AbortSignal) => {
      if (!user) {
        setWorks([]);
        setWorksTotal(0);
        setWorksTotalPages(1);
        return;
      }
      setWorksLoading(true);
      try {
        const params = new URLSearchParams({
          page: String(worksPage),
          page_size: String(worksPageSize),
          status: worksStatus,
          include_spec: "true",
        });
        if (worksTemplate !== "all") {
          params.set("template_id", worksTemplate);
        }
        if (worksQuery) {
          params.set("q", worksQuery);
        }
        const res = await apiFetch<WorkbenchJobListResponse>(
          `/workbench/jobs?${params.toString()}`,
          { signal }
        );
        setWorks(res.items);
        setWorksTotal(res.total);
        setWorksTotalPages(res.total_pages);
        if (res.page !== worksPage) {
          setWorksPage(res.page);
        }
      } catch (err) {
        if (isAbortError(err)) return;
      } finally {
        setWorksLoading(false);
      }
    },
    [user, worksPage, worksPageSize, worksStatus, worksTemplate, worksQuery]
  );

  useEffect(() => {
    const ctrl = new AbortController();
    void loadWorks(ctrl.signal);
    return () => ctrl.abort();
  }, [loadWorks]);

  async function removeFav(slug: string) {
    await apiFetch(`/me/favorites/${slug}`, { method: "DELETE" });
    setFavItems((prev) => prev.filter((t) => t.slug !== slug));
    showToast("已移除");
  }

  async function deleteDraft(id: number) {
    await apiFetch(`/me/drafts/${id}`, { method: "DELETE" });
    setDrafts((prev) => prev.filter((d) => d.id !== id));
    showToast("已删除");
  }

  async function deleteWork(id: number) {
    setDeletingWorkId(id);
    try {
      await apiFetch(`/workbench/jobs/${id}`, { method: "DELETE" });
      showToast(`已删除作品 #${id}`);
      await loadWorks();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "删除失败");
    } finally {
      setDeletingWorkId(null);
    }
  }

  if (!user) {
    return (
      <main className="mx-auto max-w-[600px] px-5 py-20 sm:px-8">
        <div className="mc-card rounded-[24px] p-10 text-center">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--mc-ink)] text-[var(--mc-surface)]">
            <LogIn className="h-5 w-5" />
          </div>
          <h1 className="mt-4 text-lg font-bold">我的空间</h1>
          <button
            type="button"
            onClick={() => setLoginModalOpen(true)}
            className="mt-5 cursor-pointer rounded-full bg-[var(--mc-ink)] px-6 py-2.5 text-xs font-semibold text-[var(--mc-surface)]"
          >
            登录 / 注册
          </button>
        </div>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-[1080px] px-5 pb-16 pt-8 sm:px-8">
      {toast && (
        <div className="fixed left-1/2 top-5 z-[60] flex -translate-x-1/2 items-center gap-2 rounded-full bg-[var(--mc-ink)] px-4 py-2 text-xs font-medium text-[var(--mc-surface)] shadow-xl">
          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
          <span>{toast}</span>
        </div>
      )}

      {/* 极简账号头卡 */}
      <section className="mc-card flex flex-wrap items-center justify-between gap-4 rounded-[24px] p-5">
        <div className="flex items-center gap-3.5">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--mc-ink)] font-mono text-lg font-black text-[var(--mc-surface)]">
            {user.username[0]?.toUpperCase()}
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg font-extrabold">{user.username}</h1>
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-mono text-[11px] font-semibold ${
                  TIER_META[user.membership_tier]?.badgeClass ??
                  "bg-[var(--mc-surface-muted)] text-[var(--mc-ink-muted)]"
                }`}
              >
                <Crown className="h-3 w-3 text-amber-400" />
                {getTierLabel(user.membership_tier)}
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-[var(--mc-surface-muted)] px-2.5 py-0.5 font-mono text-[11px] font-bold tabular-nums">
                <Coins className="h-3 w-3 text-amber-500" />
                {user.credits}
              </span>
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-2 font-mono text-[11px] text-[var(--mc-ink-muted)]">
              <span>{user.email}</span>
              <span>·</span>
              <span>
                {formatMembershipExpiry(
                  user.membership_tier,
                  user.membership_expires_at
                )}
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setTab("checkin")}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[var(--mc-ink)] px-3.5 py-1.5 text-xs font-semibold text-[var(--mc-surface)] transition hover:opacity-90"
          >
            <CalendarCheck2 className="h-3.5 w-3.5 text-amber-400" />
            每日签到
          </button>
          <button
            type="button"
            onClick={logout}
            className="cursor-pointer rounded-full border border-[var(--mc-border)] px-4 py-1.5 text-xs font-medium text-[var(--mc-ink-muted)] hover:text-[var(--mc-ink)]"
          >
            退出
          </button>
        </div>
      </section>

      {/* Tabs */}
      <div className="mt-6 flex flex-wrap gap-2">
        {[
          { id: "works", label: `作品 ${worksTotal}`, icon: Film },
          { id: "checkin", label: "每日签到", icon: CalendarCheck2 },
          { id: "membership", label: "会员与兑换", icon: Crown },
          {
            id: "credits",
            label: creditTotal > 0 ? `积分账本 ${creditTotal}` : "积分账本",
            icon: Coins,
          },
          { id: "favorites", label: `收藏 ${favItems.length}`, icon: Heart },
          { id: "drafts", label: `草稿 ${drafts.length}`, icon: Bookmark },
          { id: "profile", label: "权限", icon: Shield },
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id as MeTab)}
              className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-semibold transition ${
                active
                  ? "bg-[var(--mc-ink)] text-[var(--mc-surface)]"
                  : "mc-card text-[var(--mc-ink-muted)] hover:text-[var(--mc-ink)]"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {item.label}
            </button>
          );
        })}
      </div>

      {/* 我的作品（筛选 + 搜索 + 服务端页码分页） */}
      {tab === "works" && (
        <section className="mc-card mt-5 overflow-hidden rounded-[22px]">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--mc-border)]/70 p-4">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: "all", label: "全部" },
                  { id: "completed", label: "已完成" },
                  { id: "active", label: "制作中" },
                  { id: "failed", label: "失败" },
                ] as const
              ).map((st) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => {
                    setWorksStatus(st.id);
                    setWorksPage(1);
                  }}
                  className={`cursor-pointer rounded-full px-3 py-1 text-xs font-semibold transition ${
                    worksStatus === st.id
                      ? "bg-[var(--mc-ink)] text-[var(--mc-surface)]"
                      : "bg-[var(--mc-surface-muted)] text-[var(--mc-ink-muted)] hover:text-[var(--mc-ink)]"
                  }`}
                >
                  {st.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <ThemedSelect
                value={worksTemplate}
                onChange={(v) => {
                  setWorksTemplate(v);
                  setWorksPage(1);
                }}
                ariaLabel="按模板筛选"
                size="sm"
                options={[
                  { value: "all", label: "全部模板" },
                  ...templates.map((tpl) => ({
                    value: tpl.id,
                    label: tpl.name,
                  })),
                ]}
              />

              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--mc-ink-muted)]" />
                <input
                  type="text"
                  value={worksQueryInput}
                  onChange={(e) => setWorksQueryInput(e.target.value)}
                  placeholder="搜索口播文案…"
                  className="w-44 rounded-full border border-[var(--mc-border)] bg-[var(--mc-surface)] py-1.5 pl-8 pr-3 text-xs text-[var(--mc-ink)] placeholder:text-[var(--mc-ink-muted)] focus:border-[var(--mc-ink)] focus:outline-none sm:w-52"
                />
              </div>
            </div>
          </div>

          <div className="p-4">
            {worksLoading && works.length === 0 ? (
              <div className="flex items-center justify-center gap-2 py-14 text-xs text-[var(--mc-ink-muted)]">
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>正在加载作品…</span>
              </div>
            ) : works.length === 0 ? (
              <div className="py-12 text-center text-xs text-[var(--mc-ink-muted)]">
                <p>暂无符合条件的作品</p>
                <Link
                  href="/workbench"
                  className="mt-3 inline-flex items-center gap-1 rounded-full bg-[var(--mc-ink)] px-4 py-1.5 text-xs font-semibold text-[var(--mc-surface)]"
                >
                  <Sparkles className="h-3 w-3" />
                  前往工作台生成
                </Link>
              </div>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {works.map((job) => {
                  const sm = STATUS_META[job.status] ?? {
                    label: job.status,
                    dot: "bg-zinc-400",
                  };
                  const isWorking =
                    job.status === "queued" || job.status === "processing";
                  const canPlay =
                    job.status === "completed" &&
                    Boolean(job.has_spec || job.scene_spec);
                  return (
                    <div
                      key={job.id}
                      className="flex flex-col justify-between rounded-[22px] border border-[var(--mc-border)] bg-[var(--mc-bg)] p-3 transition hover:border-[var(--mc-ink-muted)]"
                    >
                      <div>
                        <WorkbenchThumbPreview
                          spec={job.scene_spec}
                          status={job.status}
                          accentColor={job.accent_color}
                          progressPercent={job.progress_percent}
                          onClick={
                            canPlay ? () => setViewingWork(job) : undefined
                          }
                        />

                        <div className="mt-3 flex items-center justify-between gap-2 px-1">
                          <div className="flex min-w-0 items-center gap-2">
                            <span className="mc-index-badge shrink-0">
                              {String(job.id).padStart(2, "0")}
                            </span>
                            <span className="truncate text-sm font-bold">
                              {job.template_name}
                            </span>
                          </div>
                          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[var(--mc-surface-muted)] px-2 py-0.5 text-[10px] font-medium">
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${sm.dot}`}
                            />
                            {sm.label}
                          </span>
                        </div>

                        <p className="mt-1.5 line-clamp-2 px-1 text-xs leading-relaxed text-[var(--mc-ink-muted)]">
                          {job.script_text}
                        </p>

                        {isWorking && (
                          <div className="mt-2 px-1">
                            <div className="flex items-center justify-between text-[11px] text-[var(--mc-ink-muted)]">
                              <span className="truncate">
                                {job.stage_label}
                              </span>
                              <span className="font-mono font-bold tabular-nums">
                                {job.progress_percent}%
                              </span>
                            </div>
                            <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-[var(--mc-surface-muted)]">
                              <div
                                className="h-full rounded-full bg-[var(--mc-ink)] transition-all duration-300"
                                style={{
                                  width: `${Math.max(8, job.progress_percent)}%`,
                                }}
                              />
                            </div>
                          </div>
                        )}

                        {job.status === "failed" && job.error_message && (
                          <p className="mt-1.5 line-clamp-1 px-1 text-[11px] text-rose-600">
                            {job.error_message}
                            {job.credits_refunded ? "（积分已退）" : ""}
                          </p>
                        )}
                      </div>

                      <div className="mt-3 space-y-2 border-t border-[var(--mc-border)]/60 px-1 pt-2.5">
                        <div className="flex items-center justify-between gap-2 font-mono text-[10px] text-[var(--mc-ink-muted)] tabular-nums">
                          <span
                            title={`创建：${formatFullDateTime(job.created_at)}${job.finished_at ? `\n完成：${formatFullDateTime(job.finished_at)}` : ""}`}
                            className="inline-flex items-center gap-1 truncate"
                          >
                            <Clock className="h-3 w-3 shrink-0" />
                            {formatRelativeTime(
                              job.finished_at ?? job.created_at
                            )}
                            {(() => {
                              const elapsed = formatElapsedDuration(
                                job.started_at,
                                job.finished_at
                              );
                              return elapsed ? ` · ${elapsed}` : "";
                            })()}
                          </span>
                          <span className="shrink-0">
                            {TIER_LABELS[job.speed_tier]} · -{job.credits_cost}
                          </span>
                        </div>

                        <div className="flex items-center justify-end gap-1.5">
                          {canPlay && (
                            <button
                              type="button"
                              onClick={() => setViewingWork(job)}
                              className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-[var(--mc-ink)] px-3 py-1 text-[11px] font-semibold text-[var(--mc-surface)] transition hover:opacity-90"
                            >
                              <Play className="h-3 w-3 fill-current" />
                              观看 · 改字
                            </button>
                          )}
                          <Link
                            href={`/workbench?reuse=${job.id}`}
                            title="带参回到工作台再生成"
                            className="inline-flex items-center gap-1 rounded-full border border-[var(--mc-border)] px-2.5 py-1 text-[11px] font-medium text-[var(--mc-ink-muted)] transition hover:border-[var(--mc-ink)] hover:text-[var(--mc-ink)]"
                          >
                            <RotateCcw className="h-3 w-3" />
                            复用
                          </Link>
                          {!isWorking && (
                            <button
                              type="button"
                              disabled={deletingWorkId === job.id}
                              onClick={() => void deleteWork(job.id)}
                              aria-label={`删除作品 #${job.id}`}
                              title="删除"
                              className="cursor-pointer rounded-full p-1.5 text-[var(--mc-ink-muted)] transition hover:bg-rose-500/10 hover:text-rose-600 disabled:opacity-40"
                            >
                              {deletingWorkId === job.id ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Trash2 className="h-3.5 w-3.5" />
                              )}
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <AdminPagination
            page={worksPage}
            pageSize={worksPageSize}
            total={worksTotal}
            totalPages={worksTotalPages}
            pageSizeOptions={[6, 9, 18]}
            onPageChange={setWorksPage}
            onPageSizeChange={(n) => {
              setWorksPageSize(n);
              setWorksPage(1);
            }}
          />
        </section>
      )}

      {/* 每日签到（Redis Bitmap 月历 + 连签里程碑 + 本月补签） */}
      {tab === "checkin" && (
        <div className="mt-5 space-y-5">
          <CheckinCalendarCard
            initialCalendar={membershipOverview?.checkin ?? null}
            onNotify={showToast}
            onChanged={async () => {
              await refreshMe();
              await loadMembershipOverview();
            }}
          />
        </div>
      )}

      {/* 会员与卡密兑换中心 */}
      {tab === "membership" && (
        <div className="mt-5">
          <MembershipCenterPanel
            overview={membershipOverview}
            onNotify={showToast}
            onRefresh={async () => {
              await refreshMe();
              await loadMembershipOverview();
            }}
          />
        </div>
      )}

      {/* 积分账本（统计 + 分类筛选 + 服务端分页） */}
      {tab === "credits" && (
        <section className="mt-5 space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="mc-card rounded-2xl p-4">
              <div className="text-[11px] text-[var(--mc-ink-muted)]">当前可用余额</div>
              <div className="mt-1 font-mono text-xl font-black tabular-nums">
                {user.credits}
              </div>
            </div>
            <div className="mc-card rounded-2xl p-4">
              <div className="text-[11px] text-[var(--mc-ink-muted)]">累计获得积分</div>
              <div className="mt-1 font-mono text-xl font-black text-emerald-600 tabular-nums">
                +{creditSummary.total_earned}
              </div>
            </div>
            <div className="mc-card rounded-2xl p-4">
              <div className="text-[11px] text-[var(--mc-ink-muted)]">累计消耗积分</div>
              <div className="mt-1 font-mono text-xl font-black text-rose-600 tabular-nums">
                -{creditSummary.total_spent}
              </div>
            </div>
            <div className="mc-card rounded-2xl p-4">
              <div className="text-[11px] text-[var(--mc-ink-muted)]">本月净收支</div>
              <div className="mt-1 font-mono text-sm font-bold tabular-nums">
                <span className="text-emerald-600">+{creditSummary.month_earned}</span>
                <span className="mx-1 text-[var(--mc-ink-muted)]">/</span>
                <span className="text-rose-600">-{creditSummary.month_spent}</span>
              </div>
            </div>
          </div>

          <div className="mc-card overflow-hidden rounded-[22px]">
            <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[var(--mc-border)]/70 p-4">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: "all", label: "全部" },
                    { id: "in", label: "仅收入" },
                    { id: "out", label: "仅支出" },
                  ] as const
                ).map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => {
                      setCreditDirection(d.id);
                      setCreditPage(1);
                    }}
                    className={`cursor-pointer rounded-full px-3 py-1 text-xs font-semibold transition ${
                      creditDirection === d.id
                        ? "bg-[var(--mc-ink)] text-[var(--mc-surface)]"
                        : "bg-[var(--mc-surface-muted)] text-[var(--mc-ink-muted)] hover:text-[var(--mc-ink)]"
                    }`}
                  >
                    {d.label}
                  </button>
                ))}
              </div>

              <ThemedSelect
                value={creditBizType}
                onChange={(v) => {
                  setCreditBizType(v);
                  setCreditPage(1);
                }}
                ariaLabel="业务类型筛选"
                size="sm"
                options={[
                  { value: "all", label: "全部类型" },
                  { value: "daily_checkin", label: "每日签到" },
                  { value: "streak_bonus", label: "连签奖励" },
                  { value: "makeup_checkin", label: "补签" },
                  { value: "redeem_code", label: "卡密兑换" },
                  { value: "plan_purchase", label: "套餐到账" },
                  { value: "workbench_consume", label: "创作消耗" },
                  { value: "workbench_refund", label: "失败退还" },
                  { value: "register_bonus", label: "注册赠送" },
                  { value: "admin_adjust", label: "后台调整" },
                ]}
              />
            </div>

            {creditsLoading && creditLogs.length === 0 ? (
              <div className="flex items-center justify-center py-12 text-xs text-[var(--mc-ink-muted)]">
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                加载流水中…
              </div>
            ) : creditLogs.length === 0 ? (
              <div className="py-12 text-center text-xs text-[var(--mc-ink-muted)]">
                暂无符合条件的积分流水
              </div>
            ) : (
              <div className="divide-y divide-[var(--mc-border)]/70 text-xs">
                {creditLogs.map((lg) => (
                  <div
                    key={lg.id}
                    className="flex items-center justify-between gap-2 px-5 py-3.5"
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-full bg-[var(--mc-surface-muted)] px-2 py-0.5 text-[10px] font-semibold text-[var(--mc-ink-muted)]">
                          {CREDIT_BIZ_TYPE_LABELS[lg.biz_type ?? "system"] ?? "系统流水"}
                        </span>
                        <span className="font-semibold">{lg.reason}</span>
                      </div>
                      <div className="mt-1 font-mono text-[10px] text-[var(--mc-ink-muted)]">
                        {new Date(lg.created_at).toLocaleString("zh-CN", {
                          hour12: false,
                        })}
                        {" · "}操作人 {lg.operator}
                      </div>
                    </div>
                    <div className="text-right font-mono tabular-nums">
                      <div
                        className={`text-sm font-bold ${
                          lg.delta >= 0 ? "text-emerald-600" : "text-rose-600"
                        }`}
                      >
                        {lg.delta > 0 ? `+${lg.delta}` : lg.delta}
                      </div>
                      <div className="text-[10px] text-[var(--mc-ink-muted)]">
                        余额 {lg.balance_after}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <AdminPagination
              page={creditPage}
              pageSize={creditPageSize}
              total={creditTotal}
              totalPages={creditTotalPages}
              pageSizeOptions={[10, 15, 30]}
              onPageChange={setCreditPage}
              onPageSizeChange={(n) => {
                setCreditPageSize(n);
                setCreditPage(1);
              }}
            />
          </div>
        </section>
      )}

      {/* 收藏 */}
      {tab === "favorites" && (
        <section className="mt-5">
          {favItems.length === 0 ? (
            <div className="mc-card rounded-[22px] py-12 text-center text-xs text-[var(--mc-ink-muted)]">
              暂无收藏
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {favItems.map((tpl, idx) => (
                <div
                  key={tpl.slug}
                  className="mc-card flex flex-col justify-between rounded-[22px] p-4"
                >
                  <div className="flex items-center gap-2">
                    <span className="mc-index-badge">
                      {String(idx + 1).padStart(2, "0")}
                    </span>
                    <span className="truncate text-sm font-bold">
                      {tpl.title}
                    </span>
                  </div>
                  <div className="mt-4 flex items-center justify-between">
                    <Link
                      href={`/studio?t=${tpl.slug}`}
                      className="inline-flex items-center gap-1 rounded-full bg-[var(--mc-ink)] px-3 py-1 text-xs font-semibold text-[var(--mc-surface)]"
                    >
                      <Sparkles className="h-3 w-3" />
                      制作
                    </Link>
                    <button
                      type="button"
                      onClick={() => void removeFav(tpl.slug)}
                      className="cursor-pointer text-xs text-[var(--mc-ink-muted)] hover:text-rose-600"
                    >
                      移除
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* 草稿 */}
      {tab === "drafts" && (
        <section className="mt-5 space-y-3">
          {drafts.length === 0 ? (
            <div className="mc-card rounded-[22px] py-12 text-center text-xs text-[var(--mc-ink-muted)]">
              暂无草稿
            </div>
          ) : (
            drafts.map((d) => (
              <div key={d.id} className="mc-card rounded-[22px] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-sm font-bold">{d.name}</div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        await navigator.clipboard.writeText(d.generated_prompt);
                        showToast("已复制");
                      }}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-[var(--mc-ink)] px-3 py-1.5 text-xs font-semibold text-[var(--mc-surface)]"
                    >
                      <Copy className="h-3 w-3" />
                      复制
                    </button>
                    <Link
                      href={`/studio?t=${d.template_slug}`}
                      className="rounded-full border border-[var(--mc-border)] px-3 py-1.5 text-xs font-medium"
                    >
                      编辑
                    </Link>
                    <button
                      type="button"
                      onClick={() => void deleteDraft(d.id)}
                      aria-label="删除"
                      className="cursor-pointer rounded-full p-1.5 text-[var(--mc-ink-muted)] hover:text-rose-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))
          )}
        </section>
      )}

      {/* 权限 */}
      {tab === "profile" && (
        <section className="mc-card mt-5 rounded-[22px] p-5 text-xs">
          <div className="flex flex-wrap gap-2">
            {user.permissions.length === 0 ? (
              <span className="rounded-full bg-[var(--mc-surface-muted)] px-3 py-1 text-[var(--mc-ink-muted)]">
                user
              </span>
            ) : (
              user.permissions.map((p) => (
                <span key={p} className="mc-index-badge !h-6 !px-2.5">
                  {p}
                </span>
              ))
            )}
          </div>
        </section>
      )}

      {/* 作品预览与局部改字弹窗（按需动态挂载） */}
      {viewingWork && (
        <WorkbenchJobModal
          jobId={viewingWork.id}
          initialJob={viewingWork}
          onClose={() => setViewingWork(null)}
          onSaved={(updated) => {
            setWorks((prev) =>
              prev.map((j) => (j.id === updated.id ? updated : j))
            );
            setViewingWork(updated);
          }}
          onToast={showToast}
        />
      )}
    </main>
  );
}
