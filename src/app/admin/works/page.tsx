"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import {
  CheckCircle2,
  Crown,
  EyeOff,
  Image as ImageIcon,
  Play,
  RotateCcw,
  Save,
  Search,
  ShieldAlert,
  Star,
  Trash2,
  X,
} from "lucide-react";
import type {
  AdminWorkRecord,
  SpeedTier,
  WorkModerationStatus,
} from "@/types/template";
import { apiFetch, isAbortError } from "@/lib/api-client";
import { useAuth } from "@/contexts/AuthContext";
import { AdminPagination } from "@/components/AdminPagination";
import { ThemedSelect } from "@/components/ThemedSelect";

const MotionCanvasPlayer = dynamic(
  () => import("@/components/MotionCanvasPlayer").then((m) => m.MotionCanvasPlayer),
  { ssr: false }
);

interface AdminWorksResponse {
  counts: {
    all: number;
    completed: number;
    working: number;
    failed: number;
    featured: number;
    hidden: number;
  };
  total: number;
  page: number;
  page_size: number;
  total_pages: number;
  items: AdminWorkRecord[];
}

const JOB_STATUS_META: Record<string, { label: string; dot: string }> = {
  queued: { label: "等待中", dot: "bg-sky-500" },
  processing: { label: "制作中", dot: "bg-amber-500 animate-pulse" },
  completed: { label: "制作成功", dot: "bg-emerald-500" },
  failed: { label: "失败", dot: "bg-rose-500" },
};

const MOD_STATUS_META: Record<
  WorkModerationStatus,
  { label: string; cls: string }
> = {
  normal: {
    label: "正常",
    cls: "bg-[var(--mc-surface-muted)] text-[var(--mc-ink-muted)]",
  },
  featured: {
    label: "精选",
    cls: "bg-[var(--mc-ink)] text-[var(--mc-surface)]",
  },
  hidden: {
    label: "已屏蔽",
    cls: "bg-rose-500/15 text-rose-600",
  },
};

const TIER_LABELS: Record<SpeedTier, string> = {
  fast: "快速",
  svip: "SVIP",
  turbo: "极速",
};

type QuickFilterKey = "all" | "completed" | "working" | "failed" | "featured" | "hidden";

export default function AdminWorksPage() {
  const { hasPermission } = useAuth();

  const [quickFilter, setQuickFilter] = useState<QuickFilterKey>("all");
  const [templateFilter, setTemplateFilter] = useState("all");
  const [tierFilter, setTierFilter] = useState("all");
  const [q, setQ] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [data, setData] = useState<AdminWorksResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // 在线预览与管控弹窗
  const [previewWork, setPreviewWork] = useState<AdminWorkRecord | null>(null);
  const [editModStatus, setEditModStatus] =
    useState<WorkModerationStatus>("normal");
  const [editNote, setEditNote] = useState("");
  const [saving, setSaving] = useState(false);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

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

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQ(q);
      setPage(1);
    }, 220);
    return () => clearTimeout(timer);
  }, [q]);

  const loadWorks = useCallback(
    async (signal?: AbortSignal) => {
      if (!hasPermission("works:manage")) return;
      try {
        const params = new URLSearchParams({
          page: String(page),
          page_size: String(pageSize),
          template_id: templateFilter,
          speed_tier: tierFilter,
          include_spec: "false",
        });
        if (quickFilter === "featured" || quickFilter === "hidden") {
          params.set("moderation_status", quickFilter);
        } else if (quickFilter !== "all") {
          params.set("status", quickFilter);
        }
        if (debouncedQ.trim()) params.set("q", debouncedQ.trim());

        const res = await apiFetch<AdminWorksResponse>(
          `/admin/works?${params.toString()}`,
          { signal }
        );
        setData(res);
        if (res.page !== page) setPage(res.page);
        setError(null);
      } catch (err) {
        if (isAbortError(err)) return;
        setError(err instanceof Error ? err.message : "加载作品失败");
      }
    },
    [hasPermission, page, pageSize, templateFilter, tierFilter, quickFilter, debouncedQ]
  );

  useEffect(() => {
    const ctrl = new AbortController();
    void loadWorks(ctrl.signal);
    return () => ctrl.abort();
  }, [loadWorks]);

  if (!hasPermission("works:manage")) {
    return (
      <div className="mc-card rounded-[22px] p-8 text-center text-xs text-[var(--mc-ink-muted)]">
        <ShieldAlert className="mx-auto mb-2 h-7 w-7 text-amber-500" />
        无作品管理权限
      </div>
    );
  }

  async function patchWork(
    jobId: number,
    patch: { moderation_status?: WorkModerationStatus; admin_note?: string },
    msg: string
  ) {
    try {
      const updated = await apiFetch<AdminWorkRecord>(`/admin/works/${jobId}`, {
        method: "PATCH",
        body: JSON.stringify(patch),
      });
      showToast(msg);
      if (previewWork?.id === jobId) {
        setPreviewWork(updated);
      }
      await loadWorks();
    } catch (err) {
      setError(err instanceof Error ? err.message : "更新失败");
    }
  }

  async function handleRefund(work: AdminWorkRecord) {
    if (work.credits_refunded) return;
    if (
      !window.confirm(
        `确定退还作品 #${work.id}（${work.author_username}）的 ${work.credits_cost} 积分吗？`
      )
    ) {
      return;
    }
    try {
      const res = await apiFetch<{ work: AdminWorkRecord; refunded: number }>(
        `/admin/works/${work.id}/refund`,
        {
          method: "POST",
          body: JSON.stringify({ reason: "管理员后台退还作品积分" }),
        }
      );
      showToast(`已退还 ${res.refunded} 积分`);
      if (previewWork?.id === work.id) {
        setPreviewWork(res.work);
      }
      await loadWorks();
    } catch (err) {
      setError(err instanceof Error ? err.message : "退积分失败");
    }
  }

  async function handleDelete(work: AdminWorkRecord) {
    if (!window.confirm(`确定彻底删除作品 #${work.id} 吗？`)) return;
    try {
      await apiFetch(`/admin/works/${work.id}`, { method: "DELETE" });
      showToast(`已删除 #${work.id}`);
      if (previewWork?.id === work.id) {
        setPreviewWork(null);
      }
      await loadWorks();
    } catch (err) {
      setError(err instanceof Error ? err.message : "删除失败");
    }
  }

  function openPreview(work: AdminWorkRecord) {
    setPreviewWork(work);
    setEditModStatus(work.moderation_status);
    setEditNote(work.admin_note ?? "");
    if (!work.scene_spec && work.status === "completed") {
      apiFetch<AdminWorkRecord>(`/admin/works/${work.id}`)
        .then((full) => {
          setPreviewWork((cur) => (cur?.id === full.id ? full : cur));
        })
        .catch(() => {});
    }
  }

  async function handleSavePreviewMod(e: React.FormEvent) {
    e.preventDefault();
    if (!previewWork) return;
    setSaving(true);
    try {
      await patchWork(
        previewWork.id,
        { moderation_status: editModStatus, admin_note: editNote },
        "已保存管控状态"
      );
    } finally {
      setSaving(false);
    }
  }

  const counts = data?.counts;

  return (
    <div className="space-y-4">
      {toast && (
        <div className="fixed left-1/2 top-5 z-[60] flex -translate-x-1/2 items-center gap-2 rounded-full bg-[var(--mc-ink)] px-4 py-2 text-xs font-medium text-[var(--mc-surface)] shadow-xl">
          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
          <span>{toast}</span>
        </div>
      )}

      {error && (
        <div className="rounded-2xl bg-rose-50 px-4 py-2.5 text-xs text-rose-600">
          {error}
        </div>
      )}

      {/* 顶部状态切分与多维筛选 */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { id: "all", label: `全部 (${counts?.all ?? 0})` },
              { id: "completed", label: `成功 (${counts?.completed ?? 0})` },
              { id: "working", label: `制作中 (${counts?.working ?? 0})` },
              { id: "failed", label: `失败 (${counts?.failed ?? 0})` },
              { id: "featured", label: `精选 (${counts?.featured ?? 0})` },
              { id: "hidden", label: `屏蔽 (${counts?.hidden ?? 0})` },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setQuickFilter(item.id);
                setPage(1);
              }}
              className={`cursor-pointer rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                quickFilter === item.id
                  ? "bg-[var(--mc-ink)] text-[var(--mc-surface)]"
                  : "mc-card text-[var(--mc-ink-muted)] hover:text-[var(--mc-ink)]"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <ThemedSelect
            value={templateFilter}
            onChange={(v) => {
              setTemplateFilter(v);
              setPage(1);
            }}
            ariaLabel="模板筛选"
            size="sm"
            options={[
              { value: "all", label: "全部模板" },
              { value: "popup-quote", label: "纸艺金句卡" },
              { value: "data-pulse", label: "数据增长卡" },
              { value: "tiktok-kinetic", label: "竖屏字幕" },
              { value: "split-comparison", label: "双栏对比卡" },
              { value: "story-timeline", label: "演进时间轴" },
              { value: "audiogram-wave", label: "播客声波卡" },
              { value: "pixel-dialogue", label: "像素对话框" },
            ]}
          />

          <ThemedSelect
            value={tierFilter}
            onChange={(v) => {
              setTierFilter(v);
              setPage(1);
            }}
            ariaLabel="通道筛选"
            size="sm"
            options={[
              { value: "all", label: "全部通道" },
              { value: "fast", label: "快速" },
              { value: "svip", label: "SVIP" },
              { value: "turbo", label: "极速" },
            ]}
          />

          <div className="relative w-full sm:w-56">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--mc-ink-muted)]" />
            <input
              type="text"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="搜 #ID / 作者 / 文案…"
              className="mc-card w-full rounded-full py-1.5 pl-9 pr-3 text-xs text-[var(--mc-ink)] focus:outline-none"
            />
          </div>
        </div>
      </div>

      {/* 用户作品分页表格 */}
      <div className="mc-card overflow-hidden rounded-[22px]">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--mc-border)] bg-[var(--mc-surface-muted)] text-[var(--mc-ink-muted)]">
                <th className="px-4 py-3 font-semibold">作品</th>
                <th className="px-4 py-3 font-semibold">作者</th>
                <th className="px-4 py-3 font-semibold">通道 / 积分</th>
                <th className="px-4 py-3 font-semibold">生成状态</th>
                <th className="px-4 py-3 font-semibold">管控</th>
                <th className="px-4 py-3 text-right font-semibold">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--mc-border)]">
              {(data?.items ?? []).map((work) => {
                const jMeta = JOB_STATUS_META[work.status] ?? {
                  label: work.status,
                  dot: "bg-zinc-400",
                };
                const mMeta =
                  MOD_STATUS_META[work.moderation_status] ??
                  MOD_STATUS_META.normal;
                return (
                  <tr key={work.id} className="hover:bg-[var(--mc-bg)]/40">
                    <td className="max-w-xs px-4 py-3.5">
                      <div className="flex items-center gap-2">
                        <span className="mc-index-badge shrink-0">
                          {String(work.id).padStart(2, "0")}
                        </span>
                        <span className="truncate font-bold">
                          {work.template_name}
                        </span>
                        {work.reference_image_url && (
                          <ImageIcon
                            className="h-3.5 w-3.5 shrink-0 text-[var(--mc-ink-muted)]"
                            aria-label="含参考图"
                          />
                        )}
                      </div>
                      <p className="mt-1 line-clamp-1 text-[11px] text-[var(--mc-ink-muted)]">
                        {work.script_text}
                      </p>
                    </td>

                    <td className="px-4 py-3.5">
                      <div className="flex items-center gap-1 font-semibold">
                        <span>{work.author_username}</span>
                        {work.author_tier === "svip" && (
                          <Crown className="h-3 w-3 text-amber-500" />
                        )}
                        {work.author_tier === "pro" && (
                          <span className="rounded bg-indigo-600 px-1 py-0.2 font-mono text-[9px] font-bold text-white">
                            PRO
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 font-mono text-[10px] text-[var(--mc-ink-muted)]">
                        {new Date(work.created_at).toLocaleString("zh-CN", {
                          hour12: false,
                        })}
                      </div>
                    </td>

                    <td className="px-4 py-3.5 font-mono">
                      <div>
                        {TIER_LABELS[work.speed_tier]} · -{work.credits_cost}
                      </div>
                      {work.credits_refunded && (
                        <span className="mt-0.5 inline-block rounded-full bg-emerald-500/15 px-2 py-0.2 text-[10px] font-semibold text-emerald-600">
                          已退分
                        </span>
                      )}
                    </td>

                    <td className="px-4 py-3.5">
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--mc-surface-muted)] px-2.5 py-0.5 text-[11px] font-medium">
                        <span className={`h-1.5 w-1.5 rounded-full ${jMeta.dot}`} />
                        {jMeta.label}
                        {(work.status === "queued" ||
                          work.status === "processing") &&
                          ` ${work.progress_percent}%`}
                      </span>
                    </td>

                    <td className="px-4 py-3.5">
                      <span
                        className={`inline-block rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${mMeta.cls}`}
                      >
                        {mMeta.label}
                      </span>
                      {work.admin_note && (
                        <div className="mt-0.5 max-w-[120px] truncate text-[10px] text-[var(--mc-ink-muted)]">
                          {work.admin_note}
                        </div>
                      )}
                    </td>

                    <td className="px-4 py-3.5 text-right">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => openPreview(work)}
                          className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-[var(--mc-ink)] px-2.5 py-1 text-[11px] font-semibold text-[var(--mc-surface)]"
                        >
                          <Play className="h-3 w-3 fill-current" />
                          预览
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            void patchWork(
                              work.id,
                              {
                                moderation_status:
                                  work.moderation_status === "featured"
                                    ? "normal"
                                    : "featured",
                              },
                              work.moderation_status === "featured"
                                ? "已取消精选"
                                : "已设为精选"
                            )
                          }
                          title="精选"
                          className={`cursor-pointer rounded-full p-1.5 transition ${
                            work.moderation_status === "featured"
                              ? "bg-amber-500/20 text-amber-600"
                              : "border border-[var(--mc-border)] text-[var(--mc-ink-muted)] hover:text-[var(--mc-ink)]"
                          }`}
                        >
                          <Star className="h-3.5 w-3.5" />
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            void patchWork(
                              work.id,
                              {
                                moderation_status:
                                  work.moderation_status === "hidden"
                                    ? "normal"
                                    : "hidden",
                              },
                              work.moderation_status === "hidden"
                                ? "已恢复正常"
                                : "已屏蔽作品"
                            )
                          }
                          title={
                            work.moderation_status === "hidden"
                              ? "恢复"
                              : "屏蔽"
                          }
                          className={`cursor-pointer rounded-full p-1.5 transition ${
                            work.moderation_status === "hidden"
                              ? "bg-rose-500/15 text-rose-600"
                              : "border border-[var(--mc-border)] text-[var(--mc-ink-muted)] hover:text-rose-600"
                          }`}
                        >
                          <EyeOff className="h-3.5 w-3.5" />
                        </button>

                        {!work.credits_refunded && work.credits_cost > 0 && (
                          <button
                            type="button"
                            onClick={() => void handleRefund(work)}
                            title="退还积分"
                            className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[var(--mc-border)] px-2.5 py-1 text-[11px] font-medium text-[var(--mc-ink-muted)] hover:border-[var(--mc-ink)] hover:text-[var(--mc-ink)]"
                          >
                            <RotateCcw className="h-3 w-3" />
                            退分
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => void handleDelete(work)}
                          aria-label="删除作品"
                          className="cursor-pointer rounded-full p-1.5 text-[var(--mc-ink-muted)] hover:bg-rose-50 hover:text-rose-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}

              {(data?.items ?? []).length === 0 && (
                <tr>
                  <td
                    colSpan={6}
                    className="px-4 py-12 text-center text-xs text-[var(--mc-ink-muted)]"
                  >
                    暂无用户作品
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <AdminPagination
          page={data?.page ?? page}
          pageSize={data?.page_size ?? pageSize}
          total={data?.total ?? 0}
          totalPages={data?.total_pages ?? 1}
          onPageChange={setPage}
          onPageSizeChange={(n) => {
            setPageSize(n);
            setPage(1);
          }}
        />
      </div>

      {/* 作品在线预览与管控弹窗 */}
      {previewWork && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label="作品在线预览"
          onClick={() => setPreviewWork(null)}
        >
          <div
            className="mc-card flex max-h-[92vh] w-full max-w-[1040px] flex-col overflow-hidden rounded-[26px] text-[var(--mc-ink)] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[var(--mc-border)]/70 px-6 py-4">
              <div className="flex items-center gap-2.5">
                <span className="mc-index-badge">
                  {String(previewWork.id).padStart(2, "0")}
                </span>
                <span className="text-sm font-bold">
                  {previewWork.template_name}
                </span>
                <span className="font-mono text-xs text-[var(--mc-ink-muted)]">
                  · {previewWork.author_username}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setPreviewWork(null)}
                aria-label="关闭"
                className="cursor-pointer rounded-full p-1.5 text-[var(--mc-ink-muted)] hover:bg-[var(--mc-surface-muted)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid flex-1 gap-6 overflow-y-auto p-6 lg:grid-cols-12">
              <div className="lg:col-span-7">
                {previewWork.scene_spec ? (
                  <MotionCanvasPlayer spec={previewWork.scene_spec} />
                ) : (
                  <div className="flex h-64 items-center justify-center rounded-[20px] bg-[var(--mc-surface-muted)] text-xs text-[var(--mc-ink-muted)]">
                    {previewWork.error_message || "暂无可播放成片"}
                  </div>
                )}
              </div>

              <form
                onSubmit={handleSavePreviewMod}
                className="space-y-4 text-xs lg:col-span-5"
              >
                <div className="rounded-2xl bg-[var(--mc-surface-muted)] p-3.5">
                  <div className="font-mono text-[10px] text-[var(--mc-ink-muted)]">
                    口播文本
                  </div>
                  <p className="mt-1 whitespace-pre-wrap leading-relaxed">
                    {previewWork.script_text}
                  </p>
                </div>

                {previewWork.reference_image_url && (
                  <div className="overflow-hidden rounded-2xl border border-[var(--mc-border)]">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={previewWork.reference_image_url}
                      alt="参考图"
                      className="max-h-36 w-full object-cover"
                    />
                  </div>
                )}

                <div>
                  <label className="mb-1.5 block font-semibold">管控状态</label>
                  <div className="grid grid-cols-3 gap-1.5 rounded-2xl bg-[var(--mc-surface-muted)] p-1">
                    {(
                      [
                        { id: "normal", label: "正常" },
                        { id: "featured", label: "精选" },
                        { id: "hidden", label: "屏蔽" },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setEditModStatus(opt.id)}
                        className={`cursor-pointer rounded-xl py-1.5 font-semibold transition ${
                          editModStatus === opt.id
                            ? "bg-[var(--mc-ink)] text-[var(--mc-surface)]"
                            : "text-[var(--mc-ink-muted)]"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block font-semibold">备注</label>
                  <input
                    type="text"
                    value={editNote}
                    onChange={(e) => setEditNote(e.target.value)}
                    placeholder="审核备注（选填）"
                    className="w-full rounded-xl border border-[var(--mc-border)] bg-[var(--mc-surface)] px-3 py-2 focus:border-[var(--mc-ink)] focus:outline-none"
                  />
                </div>

                <div className="flex items-center justify-between pt-2">
                  {!previewWork.credits_refunded && previewWork.credits_cost > 0 ? (
                    <button
                      type="button"
                      onClick={() => void handleRefund(previewWork)}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[var(--mc-border)] px-3.5 py-2 font-medium hover:border-[var(--mc-ink)]"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      退还 {previewWork.credits_cost} 分
                    </button>
                  ) : (
                    <span className="font-mono text-[11px] text-emerald-600">
                      {previewWork.credits_refunded ? "已退积分" : ""}
                    </span>
                  )}

                  <button
                    type="submit"
                    disabled={saving}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[var(--mc-ink)] px-5 py-2 font-semibold text-[var(--mc-surface)] disabled:opacity-50"
                  >
                    <Save className="h-3.5 w-3.5" />
                    {saving ? "保存中…" : "保存"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
