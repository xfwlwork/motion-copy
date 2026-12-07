"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  Activity,
  CalendarClock,
  CheckCircle2,
  Clock,
  ExternalLink,
  ListChecks,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  ScrollText,
  Square,
  Trash2,
} from "lucide-react";
import type {
  CrawlJobDetailRecord,
  CrawlJobRecord,
  CrawlerRuleRecord,
  CrawlerScheduleRecord,
} from "@/types/template";
import { apiFetch, getStoredToken } from "@/lib/api-client";
import { AdminPagination } from "@/components/AdminPagination";
import { ThemedSelect } from "@/components/ThemedSelect";

interface PaginatedResponse<T> {
  total: number;
  page: number;
  page_size: number;
  total_pages: number;
  items: T[];
}

const TERMINAL_STATUSES = new Set([
  "success",
  "partial",
  "failed",
  "cancelled",
  "interrupted",
]);

const STATUS_META: Record<string, { label: string; cls: string }> = {
  queued: { label: "排队中", cls: "bg-sky-500/15 text-sky-600" },
  running: { label: "采集中", cls: "bg-amber-500/15 text-amber-600" },
  success: { label: "全部成功", cls: "bg-emerald-500/15 text-emerald-600" },
  partial: { label: "部分成功", cls: "bg-amber-500/15 text-amber-600" },
  failed: { label: "失败", cls: "bg-rose-500/15 text-rose-600" },
  cancelled: { label: "已取消", cls: "bg-zinc-500/15 text-zinc-500" },
  interrupted: { label: "已中断", cls: "bg-zinc-500/15 text-zinc-500" },
};

const OUTCOME_META: Record<string, { label: string; cls: string }> = {
  created: { label: "新增入库", cls: "bg-emerald-500/15 text-emerald-600" },
  updated: { label: "更新已有", cls: "bg-sky-500/15 text-sky-600" },
  skipped: { label: "过滤跳过", cls: "bg-amber-500/15 text-amber-600" },
  failed: { label: "采集失败", cls: "bg-rose-500/15 text-rose-600" },
};

const LEVEL_CLS: Record<string, string> = {
  INFO: "text-sky-600",
  SUCCESS: "text-emerald-600",
  WARN: "text-amber-600",
  ERROR: "text-rose-600",
};

function formatInterval(minutes: number): string {
  if (minutes < 60) return `每 ${minutes} 分钟`;
  if (minutes % 1440 === 0) return `每 ${minutes / 1440} 天`;
  if (minutes % 60 === 0) return `每 ${minutes / 60} 小时`;
  return `每 ${minutes} 分钟`;
}

function formatTime(iso: string | null): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("zh-CN", { hour12: false });
  } catch {
    return iso;
  }
}

export default function AdminCrawlerPage() {
  const [rules, setRules] = useState<CrawlerRuleRecord[]>([]);
  const [rulesTotal, setRulesTotal] = useState(0);
  const [rulesPage, setRulesPage] = useState(1);
  const [rulesPageSize, setRulesPageSize] = useState(10);
  const [rulesTotalPages, setRulesTotalPages] = useState(1);
  const [rulesTypeFilter, setRulesTypeFilter] = useState("all");
  const [rulesQ, setRulesQ] = useState("");

  const [jobs, setJobs] = useState<CrawlJobRecord[]>([]);
  const [jobsTotal, setJobsTotal] = useState(0);
  const [jobsPage, setJobsPage] = useState(1);
  const [jobsPageSize, setJobsPageSize] = useState(8);
  const [jobsTotalPages, setJobsTotalPages] = useState(1);
  const [jobsStatusFilter, setJobsStatusFilter] = useState("all");

  const [schedules, setSchedules] = useState<CrawlerScheduleRecord[]>([]);

  // 实时观测的选中任务
  const [selectedJobId, setSelectedJobId] = useState<number | null>(null);
  const [selectedDetail, setSelectedDetail] =
    useState<CrawlJobDetailRecord | null>(null);
  const [detailTab, setDetailTab] = useState<"logs" | "items">("logs");
  const [logLevelFilter, setLogLevelFilter] = useState<string>("ALL");

  // 单仓与批量异步提交表单
  const [singleRepo, setSingleRepo] = useState("");
  const [singleAutoPublish, setSingleAutoPublish] = useState(false);
  const [batchLimit, setBatchLimit] = useState(20);
  const [batchAutoPublish, setBatchAutoPublish] = useState(false);
  const [batchSkipExisting, setBatchSkipExisting] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  // 新增定时计划表单
  const [schedName, setSchedName] = useState("");
  const [schedInterval, setSchedInterval] = useState(360);
  const [schedLimit, setSchedLimit] = useState(20);
  const [schedAutoPublish, setSchedAutoPublish] = useState(false);
  const [schedSkipExisting, setSchedSkipExisting] = useState(true);

  // 新增规则表单
  const [ruleType, setRuleType] = useState<"seed_repo" | "search_query">(
    "search_query"
  );
  const [ruleValue, setRuleValue] = useState("");
  const [ruleAutoPublish, setRuleAutoPublish] = useState(false);
  const [ruleNote, setRuleNote] = useState("");

  const [toast, setToast] = useState<string | null>(null);
  const [debouncedRulesQ, setDebouncedRulesQ] = useState("");
  const logsEndRef = useRef<HTMLDivElement>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedRulesQ(rulesQ.trim()), 250);
    return () => clearTimeout(timer);
  }, [rulesQ]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(
      () => setToast((c) => (c === msg ? null : c)),
      2800
    );
  }, []);

  const loadRules = useCallback(
    async (signal?: AbortSignal) => {
      const params = new URLSearchParams({
        page: String(rulesPage),
        page_size: String(rulesPageSize),
        rule_type: rulesTypeFilter,
      });
      if (debouncedRulesQ) params.set("q", debouncedRulesQ);
      const res = await apiFetch<PaginatedResponse<CrawlerRuleRecord>>(
        `/admin/crawler/rules?${params.toString()}`,
        { signal }
      );
      setRules(res.items);
      setRulesTotal(res.total);
      setRulesTotalPages(res.total_pages);
    },
    [rulesPage, rulesPageSize, rulesTypeFilter, debouncedRulesQ]
  );

  const loadJobs = useCallback(
    async (signal?: AbortSignal) => {
      const params = new URLSearchParams({
        page: String(jobsPage),
        page_size: String(jobsPageSize),
        status: jobsStatusFilter,
      });
      const res = await apiFetch<PaginatedResponse<CrawlJobRecord>>(
        `/admin/crawler/jobs?${params.toString()}`,
        { signal }
      );
      setJobs(res.items);
      setJobsTotal(res.total);
      setJobsTotalPages(res.total_pages);
      setSelectedJobId((prev) => {
        if (prev !== null && res.items.some((j) => j.id === prev)) return prev;
        return res.items[0]?.id ?? prev;
      });
    },
    [jobsPage, jobsPageSize, jobsStatusFilter]
  );

  const loadSchedules = useCallback(async (signal?: AbortSignal) => {
    const sList = await apiFetch<CrawlerScheduleRecord[]>(
      "/admin/crawler/schedules",
      { signal }
    );
    setSchedules(sList);
  }, []);

  const loadAll = useCallback(async () => {
    await Promise.all([loadRules(), loadJobs(), loadSchedules()]);
  }, [loadRules, loadJobs, loadSchedules]);

  const loadAllRef = useRef(loadAll);
  loadAllRef.current = loadAll;

  useEffect(() => {
    const ctrl = new AbortController();
    void loadRules(ctrl.signal).catch(() => {});
    return () => ctrl.abort();
  }, [loadRules]);

  useEffect(() => {
    const ctrl = new AbortController();
    void loadJobs(ctrl.signal).catch(() => {});
    return () => ctrl.abort();
  }, [loadJobs]);

  useEffect(() => {
    const ctrl = new AbortController();
    void loadSchedules(ctrl.signal).catch(() => {});
    return () => ctrl.abort();
  }, [loadSchedules]);

  // 加载选中任务详情，若未结束则自动通过 SSE 实时订阅进度（依赖收敛为 [selectedJobId]，彻底消除翻页/搜规则断开 SSE）
  useEffect(() => {
    if (!selectedJobId) {
      setSelectedDetail(null);
      return;
    }

    let cancelled = false;
    const abortCtrl = new AbortController();
    let pollTimer: ReturnType<typeof setInterval> | null = null;

    const syncDetailOnce = async (): Promise<CrawlJobDetailRecord | null> => {
      try {
        const d = await apiFetch<CrawlJobDetailRecord>(
          `/admin/crawler/jobs/${selectedJobId}`,
          { signal: abortCtrl.signal }
        );
        if (cancelled) return null;
        setSelectedDetail(d);
        setJobs((prev) =>
          prev.map((j) => (j.id === d.id ? { ...j, ...d } : j))
        );
        return d;
      } catch {
        return null;
      }
    };

    const startPollingFallback = () => {
      if (pollTimer || cancelled) return;
      pollTimer = setInterval(async () => {
        if (document.hidden) return;
        const d = await syncDetailOnce();
        if (d && TERMINAL_STATUSES.has(d.status)) {
          if (pollTimer) clearInterval(pollTimer);
          void loadAllRef.current();
        }
      }, 1500);
    };

    const connectStream = async () => {
      const initial = await syncDetailOnce();
      if (cancelled || !initial || TERMINAL_STATUSES.has(initial.status)) {
        return;
      }

      const token = getStoredToken();
      try {
        const res = await fetch(`/api/v1/admin/crawler/jobs/${selectedJobId}/stream`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          signal: abortCtrl.signal,
        });
        if (!res.ok || !res.body) {
          startPollingFallback();
          return;
        }
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";

        while (!cancelled) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split("\n\n");
          buffer = frames.pop() ?? "";
          for (const frame of frames) {
            const dataLine = frame
              .split("\n")
              .find((line) => line.startsWith("data:"));
            if (!dataLine) continue;
            try {
              const payload = JSON.parse(
                dataLine.slice(5).trim()
              ) as CrawlJobDetailRecord;
              if (payload && typeof payload.id === "number") {
                setSelectedDetail(payload);
                setJobs((prev) =>
                  prev.map((j) =>
                    j.id === payload.id ? { ...j, ...payload } : j
                  )
                );
                if (TERMINAL_STATUSES.has(payload.status)) {
                  void loadAllRef.current();
                  return;
                }
              }
            } catch {
              // 忽略心跳或非 JSON 片段
            }
          }
        }
      } catch {
        if (!cancelled) {
          startPollingFallback();
        }
      }
    };

    void connectStream();

    return () => {
      cancelled = true;
      abortCtrl.abort();
      if (pollTimer) clearInterval(pollTimer);
    };
  }, [selectedJobId]);

  // 有活跃任务时后台轻刷新列表，切到后台标签页时暂停轮询
  const hasActiveJobs = useMemo(
    () => jobs.some((j) => !TERMINAL_STATUSES.has(j.status)),
    [jobs]
  );

  useEffect(() => {
    if (!hasActiveJobs) return;
    const t = setInterval(() => {
      if (!document.hidden) void loadJobs();
    }, 3000);
    const onVisible = () => {
      if (!document.hidden) void loadJobs();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [hasActiveJobs, loadJobs]);

  async function submitAsyncCrawl(mode: "single" | "batch") {
    if (mode === "single" && !singleRepo.trim()) return;
    setSubmitting(true);
    try {
      const job = await apiFetch<CrawlJobRecord>("/admin/crawler/run", {
        method: "POST",
        body: JSON.stringify({
          mode,
          repo_url: mode === "single" ? singleRepo.trim() : undefined,
          auto_publish:
            mode === "single" ? singleAutoPublish : batchAutoPublish,
          skip_existing: mode === "single" ? false : batchSkipExisting,
          limit: mode === "single" ? 1 : batchLimit,
        }),
      });
      setJobs((prev) => [job, ...prev.filter((j) => j.id !== job.id)]);
      setSelectedJobId(job.id);
      setDetailTab("logs");
      if (mode === "single") setSingleRepo("");
      showToast(`已创建异步采集任务 #${job.id}，后台运行中`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "提交采集任务失败");
    } finally {
      setSubmitting(false);
    }
  }

  async function cancelJob(jobId: number) {
    try {
      await apiFetch(`/admin/crawler/jobs/${jobId}/cancel`, { method: "POST" });
      showToast(`已发送取消信号给任务 #${jobId}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "取消失败");
    }
  }

  async function createSchedule(e: React.FormEvent) {
    e.preventDefault();
    if (!schedName.trim()) return;
    try {
      await apiFetch("/admin/crawler/schedules", {
        method: "POST",
        body: JSON.stringify({
          name: schedName.trim(),
          enabled: true,
          interval_minutes: schedInterval,
          max_limit: schedLimit,
          auto_publish: schedAutoPublish,
          skip_existing: schedSkipExisting,
        }),
      });
      setSchedName("");
      showToast("已创建定时采集计划");
      await loadAll();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "创建计划失败");
    }
  }

  async function toggleSchedule(
    s: CrawlerScheduleRecord,
    field: "enabled" | "auto_publish"
  ) {
    await apiFetch(`/admin/crawler/schedules/${s.id}`, {
      method: "PATCH",
      body: JSON.stringify({ [field]: !s[field] }),
    });
    await loadAll();
  }

  async function triggerScheduleNow(s: CrawlerScheduleRecord) {
    try {
      const job = await apiFetch<CrawlJobRecord>(
        `/admin/crawler/schedules/${s.id}/trigger`,
        { method: "POST" }
      );
      setJobs((prev) => [job, ...prev.filter((j) => j.id !== job.id)]);
      setSelectedJobId(job.id);
      setDetailTab("logs");
      showToast(`已触发定时计划「${s.name}」→ 任务 #${job.id}`);
      await loadAll();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "触发失败");
    }
  }

  async function deleteSchedule(id: number) {
    await apiFetch(`/admin/crawler/schedules/${id}`, { method: "DELETE" });
    showToast("已删除定时采集计划");
    await loadAll();
  }

  async function addRule(e: React.FormEvent) {
    e.preventDefault();
    if (!ruleValue.trim()) return;
    await apiFetch("/admin/crawler/rules", {
      method: "POST",
      body: JSON.stringify({
        rule_type: ruleType,
        value: ruleValue.trim(),
        enabled: true,
        auto_publish: ruleAutoPublish,
        note: ruleNote.trim() || null,
      }),
    });
    setRuleValue("");
    setRuleNote("");
    showToast("已新增采集规则");
    await loadAll();
  }

  async function toggleRule(
    rule: CrawlerRuleRecord,
    field: "enabled" | "auto_publish"
  ) {
    await apiFetch(`/admin/crawler/rules/${rule.id}`, {
      method: "PATCH",
      body: JSON.stringify({ [field]: !rule[field] }),
    });
    await loadAll();
  }

  async function deleteRule(id: number) {
    await apiFetch(`/admin/crawler/rules/${id}`, { method: "DELETE" });
    showToast("已删除采集规则");
    await loadAll();
  }

  const visibleLogs = useMemo(() => {
    const all = selectedDetail?.logs ?? [];
    if (logLevelFilter === "ALL") return all;
    return all.filter((l) => l.level === logLevelFilter);
  }, [selectedDetail, logLevelFilter]);

  const activeStatusMeta = selectedDetail
    ? STATUS_META[selectedDetail.status] ?? {
        label: selectedDetail.status,
        cls: "bg-[var(--mc-surface-muted)]",
      }
    : null;

  return (
    <div className="space-y-6">
      {toast && (
        <div className="fixed left-1/2 top-5 z-[60] flex -translate-x-1/2 items-center gap-2 rounded-full bg-[var(--mc-ink)] px-4 py-2 text-xs font-medium text-[var(--mc-surface)] shadow-xl">
          <CheckCircle2 className="h-3.5 w-3.5 text-[var(--mc-accent)]" />
          <span>{toast}</span>
        </div>
      )}

      {/* 区域 1：异步创建采集任务（单仓 & 批量） */}
      <section className="grid gap-4 lg:grid-cols-12">
        <div className="rounded-3xl border border-[var(--mc-border)] bg-[var(--mc-surface)] p-5 lg:col-span-7">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold">单仓异步采集</h2>
            <span className="rounded-full bg-[var(--mc-surface-muted)] px-2.5 py-0.5 font-mono text-[10px] text-[var(--mc-ink-muted)]">
              POST 202 非阻塞
            </span>
          </div>
          <p className="mt-1 text-xs text-[var(--mc-ink-muted)]">
            提交后立即返回任务编号并在下方实时推送解析进度、过程日志与结果明细，无需同步等待。
          </p>
          <div className="mt-3 flex flex-col gap-2.5 sm:flex-row">
            <input
              type="text"
              value={singleRepo}
              onChange={(e) => setSingleRepo(e.target.value)}
              placeholder="https://github.com/nolangz/popup-book-constraints"
              className="flex-1 rounded-full border border-[var(--mc-border)] bg-[var(--mc-bg)] px-4 py-2 text-xs text-[var(--mc-ink)]"
              disabled={submitting}
            />
            <button
              type="button"
              disabled={submitting || !singleRepo.trim()}
              onClick={() => void submitAsyncCrawl("single")}
              className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-full bg-[var(--mc-ink)] px-5 py-2 text-xs font-semibold text-[var(--mc-surface)] disabled:opacity-50"
            >
              {submitting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Play className="h-3.5 w-3.5 text-[var(--mc-accent)]" />
              )}
              创建单仓任务
            </button>
          </div>
          <label className="mt-2.5 inline-flex cursor-pointer items-center gap-2 text-xs text-[var(--mc-ink-muted)]">
            <input
              type="checkbox"
              checked={singleAutoPublish}
              onChange={(e) => setSingleAutoPublish(e.target.checked)}
            />
            跳过审核直接上架广场（默认进入待审核）
          </label>
        </div>

        <div className="flex flex-col justify-between rounded-3xl border border-[var(--mc-border)] bg-[var(--mc-surface)] p-5 lg:col-span-5">
          <div className="space-y-2.5">
            <h2 className="text-sm font-bold">批量规则异步扩量采集</h2>
            <div className="flex items-center justify-between text-xs">
              <span className="text-[var(--mc-ink-muted)]">单次最多发现新仓数</span>
              <span className="font-mono font-bold">{batchLimit} 个</span>
            </div>
            <input
              type="range"
              min={6}
              max={40}
              step={2}
              value={batchLimit}
              onChange={(e) => setBatchLimit(Number(e.target.value))}
              className="mc-slider w-full"
            />
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-[var(--mc-ink-muted)]">
              <label className="inline-flex cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={batchSkipExisting}
                  onChange={(e) => setBatchSkipExisting(e.target.checked)}
                />
                跳过已收录仓库（自动翻页挖新内容）
              </label>
              <label className="inline-flex cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={batchAutoPublish}
                  onChange={(e) => setBatchAutoPublish(e.target.checked)}
                />
                直接上架广场
              </label>
            </div>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={() => void submitAsyncCrawl("batch")}
            className="mt-4 inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-full bg-[var(--mc-accent)] py-2.5 text-xs font-bold text-[var(--mc-accent-ink)] disabled:opacity-50"
          >
            {submitting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
            创建批量异步采集任务
          </button>
        </div>
      </section>

      {/* 区域 2：实时采集进度看板 + 任务历史与过程/结果观测 */}
      <section className="grid gap-4 lg:grid-cols-12">
        {/* 左侧任务队列与历史分页列表 */}
        <div className="mc-card flex flex-col justify-between overflow-hidden rounded-[22px] lg:col-span-4">
          <div className="p-4">
          <div className="flex items-center justify-between gap-2 px-1">
            <h2 className="inline-flex items-center gap-1.5 text-sm font-bold">
              <Activity className="h-4 w-4 text-[var(--mc-ink-muted)]" />
              采集任务（{jobsTotal}）
            </h2>
            <div className="flex items-center gap-1.5">
              <ThemedSelect
                value={jobsStatusFilter}
                onChange={(v) => {
                  setJobsStatusFilter(v);
                  setJobsPage(1);
                }}
                ariaLabel="任务状态筛选"
                size="xs"
                options={[
                  { value: "all", label: "全部状态" },
                  { value: "running", label: "采集中" },
                  { value: "success", label: "成功" },
                  { value: "partial", label: "部分成功" },
                  { value: "failed", label: "失败" },
                ]}
              />
              <button
                type="button"
                onClick={() => void loadAll()}
                className="cursor-pointer rounded-full p-1.5 text-[var(--mc-ink-muted)] hover:bg-[var(--mc-surface-muted)]"
                title="刷新"
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="mt-3 max-h-[520px] space-y-2 overflow-y-auto pr-1">
            {jobs.length === 0 ? (
              <p className="py-10 text-center text-xs text-[var(--mc-ink-muted)]">
                暂无采集任务，请在上方创建一个异步任务。
              </p>
            ) : (
              jobs.map((j) => {
                const sm = STATUS_META[j.status] ?? {
                  label: j.status,
                  cls: "bg-[var(--mc-surface-muted)]",
                };
                const selected = j.id === selectedJobId;
                const isRunning = !TERMINAL_STATUSES.has(j.status);
                return (
                  <button
                    key={j.id}
                    type="button"
                    onClick={() => setSelectedJobId(j.id)}
                    className={`w-full cursor-pointer rounded-2xl border p-3 text-left text-xs transition ${
                      selected
                        ? "border-[var(--mc-ink)] bg-[var(--mc-surface-muted)]"
                        : "border-[var(--mc-border)] bg-[var(--mc-bg)] hover:border-[var(--mc-ink-muted)]"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-bold">#{j.id}</span>
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${sm.cls}`}
                      >
                        {isRunning && (
                          <Loader2 className="h-2.5 w-2.5 animate-spin" />
                        )}
                        {sm.label} · {j.progress_percent}%
                      </span>
                    </div>
                    <div className="mt-1 truncate font-mono text-[11px] font-medium">
                      {j.target}
                    </div>
                    {/* 迷你进度条 */}
                    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[var(--mc-border)]">
                      <div
                        className="h-full rounded-full bg-[var(--mc-accent)] transition-all duration-300"
                        style={{ width: `${Math.max(4, j.progress_percent)}%` }}
                      />
                    </div>
                    <div className="mt-1.5 flex items-center justify-between font-mono text-[10px] text-[var(--mc-ink-muted)]">
                      <span>
                        +{j.created_count} / ~{j.updated_count} / ✗{j.failed_count}
                      </span>
                      <span>{j.trigger_type}</span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
          </div>
          <AdminPagination
            page={jobsPage}
            pageSize={jobsPageSize}
            total={jobsTotal}
            totalPages={jobsTotalPages}
            pageSizeOptions={[8, 15, 30]}
            onPageChange={setJobsPage}
            onPageSizeChange={(n) => {
              setJobsPageSize(n);
              setJobsPage(1);
            }}
          />
        </div>

        {/* 右侧实时进度详情 + 过程日志 & 结果明细双 Tab */}
        <div className="flex flex-col rounded-3xl border border-[var(--mc-border)] bg-[var(--mc-surface)] p-5 lg:col-span-8">
          {!selectedDetail ? (
            <div className="flex flex-1 items-center justify-center py-20 text-xs text-[var(--mc-ink-muted)]">
              在左侧选择任意采集任务，即可实时查看进度、采集过程日志与结果明细。
            </div>
          ) : (
            <div className="space-y-4">
              {/* 顶部任务状态与取消操作 */}
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-base font-extrabold">
                      任务 #{selectedDetail.id}
                    </span>
                    {activeStatusMeta && (
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${activeStatusMeta.cls}`}
                      >
                        {!TERMINAL_STATUSES.has(selectedDetail.status) && (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        )}
                        {activeStatusMeta.label}
                      </span>
                    )}
                    <span className="rounded-full bg-[var(--mc-surface-muted)] px-2.5 py-0.5 font-mono text-[10px] text-[var(--mc-ink-muted)]">
                      触发人：{selectedDetail.triggered_by}
                    </span>
                  </div>
                  <div className="mt-1 font-mono text-xs text-[var(--mc-ink-muted)]">
                    目标：{selectedDetail.target} · 开始：{formatTime(selectedDetail.started_at)}
                    {selectedDetail.finished_at
                      ? ` · 结束：${formatTime(selectedDetail.finished_at)}`
                      : ""}
                  </div>
                </div>

                {!TERMINAL_STATUSES.has(selectedDetail.status) && (
                  <button
                    type="button"
                    onClick={() => void cancelJob(selectedDetail.id)}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-rose-300 px-3.5 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-50"
                  >
                    <Square className="h-3 w-3 fill-rose-600" />
                    取消任务
                  </button>
                )}
              </div>

              {/* 实时进度条 + 当前阶段 */}
              <div className="rounded-2xl border border-[var(--mc-border)] bg-[var(--mc-bg)] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-medium">
                    当前阶段：
                    <strong className="font-mono">{selectedDetail.current_stage}</strong>
                    {selectedDetail.current_target ? (
                      <span className="ml-2 font-mono text-[var(--mc-ink-muted)]">
                        → {selectedDetail.current_target}
                      </span>
                    ) : null}
                  </span>
                  <span className="tabular-nums font-mono font-bold">
                    {selectedDetail.processed_count} / {selectedDetail.total_found}（
                    {selectedDetail.progress_percent}%）
                  </span>
                </div>
                <div className="mt-2.5 h-2.5 w-full overflow-hidden rounded-full bg-[var(--mc-border)]">
                  <div
                    className="h-full rounded-full bg-[var(--mc-accent)] transition-all duration-300"
                    style={{ width: `${Math.max(2, selectedDetail.progress_percent)}%` }}
                  />
                </div>

                {/* 4 格计数 */}
                <div className="mt-3.5 grid grid-cols-4 gap-2 text-center text-xs">
                  <div className="rounded-xl bg-[var(--mc-surface)] py-2">
                    <div className="font-mono text-base font-extrabold text-emerald-600">
                      {selectedDetail.created_count}
                    </div>
                    <div className="text-[10px] text-[var(--mc-ink-muted)]">新增入库</div>
                  </div>
                  <div className="rounded-xl bg-[var(--mc-surface)] py-2">
                    <div className="font-mono text-base font-extrabold text-sky-600">
                      {selectedDetail.updated_count}
                    </div>
                    <div className="text-[10px] text-[var(--mc-ink-muted)]">更新已有</div>
                  </div>
                  <div className="rounded-xl bg-[var(--mc-surface)] py-2">
                    <div className="font-mono text-base font-extrabold text-amber-600">
                      {selectedDetail.skipped_count}
                    </div>
                    <div className="text-[10px] text-[var(--mc-ink-muted)]">过滤跳过</div>
                  </div>
                  <div className="rounded-xl bg-[var(--mc-surface)] py-2">
                    <div className="font-mono text-base font-extrabold text-rose-600">
                      {selectedDetail.failed_count}
                    </div>
                    <div className="text-[10px] text-[var(--mc-ink-muted)]">采集失败</div>
                  </div>
                </div>
              </div>

              {/* 过程日志 / 结果明细 切换栏 */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex rounded-full bg-[var(--mc-surface-muted)] p-1 text-xs">
                  <button
                    type="button"
                    onClick={() => setDetailTab("logs")}
                    className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-1 font-semibold transition ${
                      detailTab === "logs"
                        ? "bg-[var(--mc-ink)] text-[var(--mc-surface)]"
                        : "text-[var(--mc-ink-muted)]"
                    }`}
                  >
                    <ScrollText className="h-3.5 w-3.5" />
                    采集过程日志 ({selectedDetail.logs.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setDetailTab("items")}
                    className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-1 font-semibold transition ${
                      detailTab === "items"
                        ? "bg-[var(--mc-ink)] text-[var(--mc-surface)]"
                        : "text-[var(--mc-ink-muted)]"
                    }`}
                  >
                    <ListChecks className="h-3.5 w-3.5" />
                    采集结果明细 ({selectedDetail.items.length})
                  </button>
                </div>

                {detailTab === "logs" && (
                  <div className="flex gap-1 text-[11px]">
                    {["ALL", "INFO", "SUCCESS", "WARN", "ERROR"].map((lvl) => (
                      <button
                        key={lvl}
                        type="button"
                        onClick={() => setLogLevelFilter(lvl)}
                        className={`cursor-pointer rounded-full px-2.5 py-0.5 font-mono font-semibold ${
                          logLevelFilter === lvl
                            ? "bg-[var(--mc-accent)] text-[var(--mc-accent-ink)]"
                            : "bg-[var(--mc-surface-muted)] text-[var(--mc-ink-muted)]"
                        }`}
                      >
                        {lvl}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Tab A: 过程日志流 */}
              {detailTab === "logs" ? (
                <div className="max-h-72 overflow-y-auto rounded-2xl border border-[var(--mc-border)] bg-[var(--mc-bg)] p-3 font-mono text-[11px]">
                  {visibleLogs.length === 0 ? (
                    <div className="py-6 text-center text-[var(--mc-ink-muted)]">
                      {selectedDetail.log_text ? (
                        <pre className="whitespace-pre-wrap text-left">
                          {selectedDetail.log_text}
                        </pre>
                      ) : (
                        "暂无过程日志记录"
                      )}
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      {visibleLogs.map((lg) => (
                        <div
                          key={lg.id}
                          className="flex flex-wrap items-baseline gap-2 border-b border-[var(--mc-border)]/50 pb-1 last:border-0"
                        >
                          <span className="shrink-0 text-[10px] text-[var(--mc-ink-muted)]">
                            {new Date(lg.created_at).toLocaleTimeString("zh-CN", {
                              hour12: false,
                            })}
                          </span>
                          <span
                            className={`w-14 shrink-0 font-bold ${
                              LEVEL_CLS[lg.level] ?? "text-[var(--mc-ink)]"
                            }`}
                          >
                            {lg.level}
                          </span>
                          <span className="rounded bg-[var(--mc-surface)] px-1.5 py-0.2 text-[10px] text-[var(--mc-ink-muted)]">
                            {lg.stage}
                          </span>
                          <span className="min-w-0 flex-1 break-all text-[var(--mc-ink)]">
                            {lg.message}
                          </span>
                        </div>
                      ))}
                      <div ref={logsEndRef} />
                    </div>
                  )}
                </div>
              ) : (
                /* Tab B: 采集结果明细表 */
                <div className="max-h-72 overflow-auto rounded-2xl border border-[var(--mc-border)]">
                  {selectedDetail.items.length === 0 ? (
                    <div className="py-10 text-center text-xs text-[var(--mc-ink-muted)]">
                      尚无已落盘的仓库结果明细。
                    </div>
                  ) : (
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-[var(--mc-border)] bg-[var(--mc-surface-muted)] text-[11px] text-[var(--mc-ink-muted)]">
                          <th className="px-3 py-2 font-semibold">仓库 / 标题</th>
                          <th className="px-3 py-2 font-semibold">结果</th>
                          <th className="px-3 py-2 font-semibold">框架 / 媒体</th>
                          <th className="px-3 py-2 font-semibold">耗时</th>
                          <th className="px-3 py-2 font-semibold">说明</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--mc-border)]">
                        {selectedDetail.items.map((it) => {
                          const om = OUTCOME_META[it.outcome] ?? {
                            label: it.outcome,
                            cls: "bg-[var(--mc-surface-muted)]",
                          };
                          return (
                            <tr key={it.id} className="hover:bg-[var(--mc-bg)]/60">
                              <td className="px-3 py-2">
                                <div className="font-semibold">
                                  {it.template_title || it.repo_full_name}
                                </div>
                                <div className="font-mono text-[10px] text-[var(--mc-ink-muted)]">
                                  {it.repo_full_name}
                                </div>
                              </td>
                              <td className="px-3 py-2">
                                <span
                                  className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-bold ${om.cls}`}
                                >
                                  {om.label}
                                </span>
                                {it.review_status && (
                                  <div className="mt-0.5 font-mono text-[10px] text-[var(--mc-ink-muted)]">
                                    {it.review_status}
                                  </div>
                                )}
                              </td>
                              <td className="px-3 py-2 font-mono text-[10px] text-[var(--mc-ink-muted)]">
                                <div>{it.framework || "—"}</div>
                                <div>{it.media_status || "—"}</div>
                              </td>
                              <td className="px-3 py-2 font-mono text-[10px] tabular-nums text-[var(--mc-ink-muted)]">
                                {(it.duration_ms / 1000).toFixed(1)}s
                              </td>
                              <td className="max-w-[220px] px-3 py-2 text-[11px] text-[var(--mc-ink-muted)]">
                                <div className="line-clamp-2">{it.message}</div>
                                {it.template_slug && (
                                  <Link
                                    href="/admin/templates"
                                    className="mt-0.5 inline-flex items-center gap-0.5 text-[10px] font-semibold text-[var(--mc-ink)] underline"
                                  >
                                    去审核 <ExternalLink className="h-2.5 w-2.5" />
                                  </Link>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      {/* 区域 3：定时采集调度计划管理 */}
      <section className="rounded-3xl border border-[var(--mc-border)] bg-[var(--mc-surface)] p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="inline-flex items-center gap-2 text-sm font-bold">
            <CalendarClock className="h-4 w-4 text-[var(--mc-ink-muted)]" />
            定时采集计划（{schedules.length}）
          </h2>
          <span className="text-[11px] text-[var(--mc-ink-muted)]">
            FastAPI 内置异步调度器每 30 秒检查到期计划并防重入执行
          </span>
        </div>

        <form onSubmit={createSchedule} className="mt-3 grid gap-2 sm:grid-cols-12">
          <input
            type="text"
            value={schedName}
            onChange={(e) => setSchedName(e.target.value)}
            placeholder="定时计划名称，如：凌晨 3 点全网增量巡检"
            className="rounded-full border border-[var(--mc-border)] bg-[var(--mc-bg)] px-4 py-2 text-xs sm:col-span-4"
          />
          <ThemedSelect
            value={String(schedInterval)}
            onChange={(v) => setSchedInterval(Number(v))}
            ariaLabel="调度周期"
            size="md"
            className="sm:col-span-2"
            options={[
              { value: "30", label: "每 30 分钟" },
              { value: "120", label: "每 2 小时" },
              { value: "360", label: "每 6 小时" },
              { value: "720", label: "每 12 小时" },
              { value: "1440", label: "每 24 小时" },
            ]}
          />
          <ThemedSelect
            value={String(schedLimit)}
            onChange={(v) => setSchedLimit(Number(v))}
            ariaLabel="每次采集数量"
            size="md"
            className="sm:col-span-2"
            options={[
              { value: "10", label: "每次 10 个" },
              { value: "20", label: "每次 20 个" },
              { value: "30", label: "每次 30 个" },
              { value: "40", label: "每次 40 个" },
            ]}
          />
          <label className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-full border border-[var(--mc-border)] bg-[var(--mc-bg)] px-3 py-2 text-[11px] text-[var(--mc-ink-muted)] sm:col-span-2">
            <input
              type="checkbox"
              checked={schedAutoPublish}
              onChange={(e) => setSchedAutoPublish(e.target.checked)}
            />
            自动上架
          </label>
          <button
            type="submit"
            disabled={!schedName.trim()}
            className="inline-flex cursor-pointer items-center justify-center gap-1 rounded-full bg-[var(--mc-ink)] px-4 py-2 text-xs font-semibold text-[var(--mc-surface)] disabled:opacity-50 sm:col-span-2"
          >
            <Plus className="h-3.5 w-3.5" />
            添加定时计划
          </button>
        </form>

        <div className="mt-4 divide-y divide-[var(--mc-border)] text-xs">
          {schedules.map((s) => (
            <div
              key={s.id}
              className="flex flex-wrap items-center justify-between gap-3 py-3.5"
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-bold">{s.name}</span>
                  <span className="rounded-full bg-[var(--mc-surface-muted)] px-2.5 py-0.5 font-mono text-[10px]">
                    {formatInterval(s.interval_minutes)} · 最多 {s.max_limit} 个
                  </span>
                  {s.skip_existing && (
                    <span className="rounded-full border border-[var(--mc-border)] px-2 py-0.5 text-[10px] text-[var(--mc-ink-muted)]">
                      跳过已收录
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] text-[var(--mc-ink-muted)]">
                  <span className="inline-flex items-center gap-1">
                    <Clock className="h-3 w-3" />
                    下次运行：{s.enabled ? formatTime(s.next_run_at) : "已暂停"}
                  </span>
                  <span>上次运行：{formatTime(s.last_run_at)}</span>
                  {s.last_job_id && (
                    <button
                      type="button"
                      onClick={() => setSelectedJobId(s.last_job_id)}
                      className="cursor-pointer font-semibold text-[var(--mc-ink)] underline"
                    >
                      查看任务 #{s.last_job_id}
                    </button>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void triggerScheduleNow(s)}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-[var(--mc-accent)] px-3 py-1 text-[11px] font-bold text-[var(--mc-accent-ink)]"
                >
                  <Play className="h-3 w-3" />
                  立即触发
                </button>
                <button
                  type="button"
                  onClick={() => void toggleSchedule(s, "auto_publish")}
                  className="cursor-pointer rounded-full border border-[var(--mc-border)] px-2.5 py-1 text-[11px] text-[var(--mc-ink-muted)]"
                >
                  {s.auto_publish ? "自动上架" : "先审后发"}
                </button>
                <button
                  type="button"
                  onClick={() => void toggleSchedule(s, "enabled")}
                  className={`cursor-pointer rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                    s.enabled
                      ? "bg-emerald-500/15 text-emerald-600"
                      : "bg-[var(--mc-surface-muted)] text-[var(--mc-ink-muted)]"
                  }`}
                >
                  {s.enabled ? "已启用" : "已暂停"}
                </button>
                <button
                  type="button"
                  onClick={() => void deleteSchedule(s.id)}
                  aria-label="删除定时计划"
                  className="cursor-pointer rounded-full p-1.5 text-[var(--mc-ink-muted)] hover:bg-rose-50 hover:text-rose-600"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 区域 4：采集规则与种子仓库分页管理表 */}
      <section className="mc-card overflow-hidden rounded-[22px]">
        <div className="p-5 pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold">
            采集规则管理（{rulesTotal}）
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <ThemedSelect
              value={rulesTypeFilter}
              onChange={(v) => {
                setRulesTypeFilter(v);
                setRulesPage(1);
              }}
              ariaLabel="规则类型"
              size="xs"
              options={[
                { value: "all", label: "全部类型" },
                { value: "search_query", label: "搜索词" },
                { value: "seed_repo", label: "种子仓库" },
              ]}
            />
            <input
              type="text"
              value={rulesQ}
              onChange={(e) => {
                setRulesQ(e.target.value);
                setRulesPage(1);
              }}
              placeholder="筛选规则关键词…"
              className="w-44 rounded-full border border-[var(--mc-border)] bg-[var(--mc-surface)] px-3 py-1 text-xs"
            />
          </div>
        </div>

        <form onSubmit={addRule} className="mt-3 grid gap-2 sm:grid-cols-12">
          <ThemedSelect
            value={ruleType}
            onChange={(v) => setRuleType(v as typeof ruleType)}
            ariaLabel="新增规则类型"
            size="md"
            className="sm:col-span-2"
            options={[
              { value: "search_query", label: "搜索关键词" },
              { value: "seed_repo", label: "种子仓库" },
            ]}
          />
          <input
            type="text"
            value={ruleValue}
            onChange={(e) => setRuleValue(e.target.value)}
            placeholder={
              ruleType === "seed_repo"
                ? "owner/repo"
                : "例如：topic:remotion stars:>15"
            }
            className="rounded-full border border-[var(--mc-border)] bg-[var(--mc-bg)] px-4 py-2 text-xs sm:col-span-5"
          />
          <input
            type="text"
            value={ruleNote}
            onChange={(e) => setRuleNote(e.target.value)}
            placeholder="备注（选填）"
            className="rounded-full border border-[var(--mc-border)] bg-[var(--mc-bg)] px-4 py-2 text-xs sm:col-span-3"
          />
          <button
            type="submit"
            className="inline-flex cursor-pointer items-center justify-center gap-1 rounded-full bg-[var(--mc-ink)] px-4 py-2 text-xs font-semibold text-[var(--mc-surface)] sm:col-span-2"
          >
            <Plus className="h-3.5 w-3.5" />
            添加规则
          </button>
        </form>
        </div>

        <div className="overflow-x-auto border-t border-[var(--mc-border)]/70">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--mc-border)] bg-[var(--mc-surface-muted)] text-[var(--mc-ink-muted)]">
                <th className="px-4 py-2.5 font-semibold">类型</th>
                <th className="px-4 py-2.5 font-semibold">规则表达式 / 仓库</th>
                <th className="px-4 py-2.5 font-semibold">策略</th>
                <th className="px-4 py-2.5 font-semibold">状态</th>
                <th className="px-4 py-2.5 text-right font-semibold">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--mc-border)]">
              {rules.map((r) => (
                <tr key={r.id} className="hover:bg-[var(--mc-bg)]/40">
                  <td className="px-4 py-2.5">
                    <span className="rounded-md bg-[var(--mc-surface-muted)] px-2 py-0.5 font-mono text-[10px]">
                      {r.rule_type === "seed_repo" ? "种子仓" : "搜索词"}
                    </span>
                  </td>
                  <td className="px-4 py-2.5">
                    <div className="font-mono font-semibold">{r.value}</div>
                    {r.note && (
                      <div className="mt-0.5 text-[11px] text-[var(--mc-ink-muted)]">
                        {r.note}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-2.5">
                    <button
                      type="button"
                      onClick={() => void toggleRule(r, "auto_publish")}
                      className={`cursor-pointer rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                        r.auto_publish
                          ? "bg-[var(--mc-ink)] text-[var(--mc-surface)]"
                          : "border border-[var(--mc-border)] text-[var(--mc-ink-muted)]"
                      }`}
                    >
                      {r.auto_publish ? "自动上架" : "先审后发"}
                    </button>
                  </td>
                  <td className="px-4 py-2.5">
                    <button
                      type="button"
                      onClick={() => void toggleRule(r, "enabled")}
                      className={`cursor-pointer rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                        r.enabled
                          ? "bg-emerald-500/15 text-emerald-600"
                          : "bg-[var(--mc-surface-muted)] text-[var(--mc-ink-muted)]"
                      }`}
                    >
                      {r.enabled ? "已启用" : "已暂停"}
                    </button>
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <button
                      type="button"
                      onClick={() => void deleteRule(r.id)}
                      aria-label="删除规则"
                      className="cursor-pointer rounded-full p-1.5 text-[var(--mc-ink-muted)] hover:bg-rose-50 hover:text-rose-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
              {rules.length === 0 && (
                <tr>
                  <td
                    colSpan={5}
                    className="px-4 py-8 text-center text-xs text-[var(--mc-ink-muted)]"
                  >
                    暂无匹配规则
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <AdminPagination
          page={rulesPage}
          pageSize={rulesPageSize}
          total={rulesTotal}
          totalPages={rulesTotalPages}
          onPageChange={setRulesPage}
          onPageSizeChange={(n) => {
            setRulesPageSize(n);
            setRulesPage(1);
          }}
        />
      </section>
    </div>
  );
}
