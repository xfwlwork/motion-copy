"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Bookmark,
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
import { apiFetch } from "@/lib/api-client";
import { AdminPagination } from "@/components/AdminPagination";
import { WorkbenchJobModal } from "@/components/WorkbenchJobModal";
import { WorkbenchThumbPreview } from "@/components/WorkbenchThumbPreview";
import {
  formatElapsedDuration,
  formatFullDateTime,
  formatRelativeTime,
} from "@/lib/time-format";
import type {
  CreditLogRecord,
  RemixDraftRecord,
  SpeedTier,
  TemplateRecord,
  WorkbenchJobListResponse,
  WorkbenchJobRecord,
  WorkbenchTemplatePreset,
} from "@/types/template";

type MeTab = "works" | "credits" | "favorites" | "drafts" | "profile";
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
  const { user, setLoginModalOpen, logout } = useAuth();
  const [tab, setTab] = useState<MeTab>("works");
  const [favItems, setFavItems] = useState<TemplateRecord[]>([]);
  const [drafts, setDrafts] = useState<RemixDraftRecord[]>([]);
  const [creditLogs, setCreditLogs] = useState<CreditLogRecord[]>([]);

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

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((c) => (c === msg ? null : c)), 2200);
  }, []);

  // 支持通过 /me?tab=works 等 URL 参数定位 Tab
  useEffect(() => {
    if (typeof window === "undefined") return;
    const t = new URLSearchParams(window.location.search).get("tab");
    if (
      t === "works" ||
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
    apiFetch<{ templates: WorkbenchTemplatePreset[] }>("/workbench/presets")
      .then((res) => setTemplates(res.templates))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!user) return;
    apiFetch<{ items: TemplateRecord[] }>("/me/favorites")
      .then((res) => setFavItems(res.items))
      .catch(() => {});
    apiFetch<RemixDraftRecord[]>("/me/drafts")
      .then(setDrafts)
      .catch(() => {});
    apiFetch<{ logs: CreditLogRecord[] }>("/workbench/credits")
      .then((res) => setCreditLogs(res.logs))
      .catch(() => {});
  }, [user]);

  const loadWorks = useCallback(async () => {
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
        `/workbench/jobs?${params.toString()}`
      );
      setWorks(res.items);
      setWorksTotal(res.total);
      setWorksTotalPages(res.total_pages);
      if (res.page !== worksPage) {
        setWorksPage(res.page);
      }
    } catch {
      // 忽略异常
    } finally {
      setWorksLoading(false);
    }
  }, [user, worksPage, worksPageSize, worksStatus, worksTemplate, worksQuery]);

  useEffect(() => {
    void loadWorks();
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
                  user.membership_tier === "svip"
                    ? "bg-[var(--mc-ink)] text-[var(--mc-surface)]"
                    : "bg-[var(--mc-surface-muted)] text-[var(--mc-ink-muted)]"
                }`}
              >
                <Crown className="h-3 w-3 text-amber-400" />
                {user.membership_tier === "svip" ? "SVIP" : "Free"}
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-[var(--mc-surface-muted)] px-2.5 py-0.5 font-mono text-[11px] font-bold tabular-nums">
                <Coins className="h-3 w-3 text-amber-500" />
                {user.credits}
              </span>
            </div>
            <div className="mt-0.5 font-mono text-[11px] text-[var(--mc-ink-muted)]">
              {user.email}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={logout}
          className="cursor-pointer rounded-full border border-[var(--mc-border)] px-4 py-1.5 text-xs font-medium text-[var(--mc-ink-muted)] hover:text-[var(--mc-ink)]"
        >
          退出
        </button>
      </section>

      {/* Tabs */}
      <div className="mt-6 flex flex-wrap gap-2">
        {[
          { id: "works", label: `作品 ${worksTotal}`, icon: Film },
          { id: "credits", label: `积分 ${creditLogs.length}`, icon: Coins },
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
              <select
                value={worksTemplate}
                onChange={(e) => {
                  setWorksTemplate(e.target.value);
                  setWorksPage(1);
                }}
                aria-label="按模板筛选"
                className="cursor-pointer rounded-full border border-[var(--mc-border)] bg-[var(--mc-surface)] px-3 py-1.5 text-xs text-[var(--mc-ink)] focus:outline-none"
              >
                <option value="all">全部模板</option>
                {templates.map((tpl) => (
                  <option key={tpl.id} value={tpl.id}>
                    {tpl.name}
                  </option>
                ))}
              </select>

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

      {/* 积分流水 */}
      {tab === "credits" && (
        <section className="mc-card mt-5 overflow-hidden rounded-[22px]">
          {creditLogs.length === 0 ? (
            <div className="py-12 text-center text-xs text-[var(--mc-ink-muted)]">
              暂无流水
            </div>
          ) : (
            <div className="divide-y divide-[var(--mc-border)]/70 text-xs">
              {creditLogs.map((lg) => (
                <div
                  key={lg.id}
                  className="flex items-center justify-between gap-2 px-5 py-3.5"
                >
                  <div>
                    <div className="font-semibold">{lg.reason}</div>
                    <div className="mt-0.5 font-mono text-[10px] text-[var(--mc-ink-muted)]">
                      {new Date(lg.created_at).toLocaleString("zh-CN", {
                        hour12: false,
                      })}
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

      {/* 作品预览与局部改字弹窗 */}
      <WorkbenchJobModal
        jobId={viewingWork?.id ?? null}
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
    </main>
  );
}
