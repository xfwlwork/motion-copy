"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Check,
  CheckCircle2,
  Edit3,
  ExternalLink,
  Search,
  Star,
  Trash2,
  X,
  XCircle,
} from "lucide-react";
import { MOTION_CATEGORIES, type TemplateRecord } from "@/types/template";
import { apiFetch } from "@/lib/api-client";
import { AdminPagination } from "@/components/AdminPagination";
import { ThemedSelect } from "@/components/ThemedSelect";

interface AdminTemplatesResponse {
  counts: { all: number; pending: number; published: number; rejected: number };
  total: number;
  page: number;
  page_size: number;
  total_pages: number;
  items: TemplateRecord[];
}

const STATUS_BADGE: Record<string, { label: string; cls: string }> = {
  published: {
    label: "已上架",
    cls: "bg-emerald-500/15 text-emerald-600 border-emerald-500/30",
  },
  pending: {
    label: "待审核",
    cls: "bg-amber-500/15 text-amber-600 border-amber-500/30",
  },
  rejected: {
    label: "已驳回",
    cls: "bg-rose-500/15 text-rose-600 border-rose-500/30",
  },
};

export default function AdminTemplatesPage() {
  const [statusFilter, setStatusFilter] = useState("all");
  const [q, setQ] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [data, setData] = useState<AdminTemplatesResponse | null>(null);
  const [editing, setEditing] = useState<TemplateRecord | null>(null);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  function showToast(msg: string) {
    setToast(msg);
    setTimeout(() => setToast((c) => (c === msg ? null : c)), 2200);
  }

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQ(q);
      setPage(1);
    }, 220);
    return () => clearTimeout(timer);
  }, [q]);

  const loadData = useCallback(async () => {
    const params = new URLSearchParams({
      review_status: statusFilter,
      page: String(page),
      page_size: String(pageSize),
    });
    if (debouncedQ.trim()) params.set("q", debouncedQ.trim());
    const res = await apiFetch<AdminTemplatesResponse>(
      `/admin/templates?${params.toString()}`
    );
    setData(res);
    if (res.page !== page) setPage(res.page);
  }, [statusFilter, debouncedQ, page, pageSize]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  async function quickPatch(
    slug: string,
    body: Record<string, unknown>,
    message: string
  ) {
    await apiFetch(`/admin/templates/${slug}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    });
    showToast(message);
    await loadData();
  }

  async function handleDelete(slug: string, title: string) {
    if (!window.confirm(`确定彻底删除「${title}」吗？此操作不可撤销。`)) return;
    await apiFetch(`/admin/templates/${slug}`, { method: "DELETE" });
    showToast("已删除模板");
    await loadData();
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editing) return;
    setSaving(true);
    try {
      await apiFetch(`/admin/templates/${editing.slug}`, {
        method: "PATCH",
        body: JSON.stringify({
          title: editing.title,
          summary: editing.summary,
          categories: editing.categories,
          review_status: editing.reviewStatus,
          review_note: editing.reviewNote ?? "",
          is_featured: Boolean(editing.isFeatured),
        }),
      });
      setEditing(null);
      showToast("已保存模板编辑与审核状态");
      await loadData();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-5">
      {toast && (
        <div className="fixed left-1/2 top-5 z-[60] flex -translate-x-1/2 items-center gap-2 rounded-full bg-[var(--mc-ink)] px-4 py-2 text-xs font-medium text-[var(--mc-surface)] shadow-xl">
          <CheckCircle2 className="h-3.5 w-3.5 text-[var(--mc-accent)]" />
          <span>{toast}</span>
        </div>
      )}

      {/* 状态统计与搜索栏 */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {[
            { id: "all", label: `全部 (${data?.counts.all ?? 0})` },
            { id: "pending", label: `待审核 (${data?.counts.pending ?? 0})` },
            { id: "published", label: `已上架 (${data?.counts.published ?? 0})` },
            { id: "rejected", label: `已驳回 (${data?.counts.rejected ?? 0})` },
          ].map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => {
                setStatusFilter(s.id);
                setPage(1);
              }}
              className={`cursor-pointer rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                statusFilter === s.id
                  ? "bg-[var(--mc-ink)] text-[var(--mc-surface)]"
                  : "mc-card text-[var(--mc-ink-muted)]"
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--mc-ink-muted)]" />
          <input
            type="text"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="搜索标题或仓库名…"
            className="w-full rounded-full border border-[var(--mc-border)] bg-[var(--mc-surface)] py-1.5 pl-9 pr-3 text-xs text-[var(--mc-ink)]"
          />
        </div>
      </div>

      {/* 内容审核分页表格 */}
      <div className="mc-card overflow-hidden rounded-[22px]">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-[var(--mc-border)] bg-[var(--mc-surface-muted)] text-[var(--mc-ink-muted)]">
              <th className="px-4 py-3 font-semibold">模板与源仓库</th>
              <th className="px-4 py-3 font-semibold">分类 / 框架</th>
              <th className="px-4 py-3 font-semibold">审核状态</th>
              <th className="px-4 py-3 font-semibold">首页精选</th>
              <th className="px-4 py-3 text-right font-semibold">审核与编辑操作</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--mc-border)]">
            {(data?.items ?? []).map((item) => {
              const badge =
                STATUS_BADGE[item.reviewStatus ?? "published"] ??
                STATUS_BADGE.published;
              return (
                <tr key={item.slug} className="hover:bg-[var(--mc-bg)]/50">
                  <td className="max-w-xs px-4 py-3.5">
                    <div className="font-bold">{item.title}</div>
                    <div className="mt-0.5 flex items-center gap-1.5 font-mono text-[11px] text-[var(--mc-ink-muted)]">
                      <span>{item.repoFullName}</span>
                      <a
                        href={item.repoUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="hover:text-[var(--mc-ink)]"
                      >
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                  </td>
                  <td className="px-4 py-3.5">
                    <div className="flex flex-wrap gap-1">
                      <span className="rounded-full bg-[var(--mc-surface-muted)] px-2 py-0.5 text-[11px]">
                        {item.categories[0] ?? "未分类"}
                      </span>
                      <span className="rounded-full border border-[var(--mc-border)] px-2 py-0.5 font-mono text-[10px] text-[var(--mc-ink-muted)]">
                        {item.framework}
                      </span>
                    </div>
                  </td>
                  <td className="px-4 py-3.5">
                    <span
                      className={`inline-block rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${badge.cls}`}
                    >
                      {badge.label}
                    </span>
                    {item.reviewNote && (
                      <div className="mt-1 max-w-[160px] truncate text-[10px] text-[var(--mc-ink-muted)]">
                        备注：{item.reviewNote}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3.5">
                    <button
                      type="button"
                      onClick={() =>
                        void quickPatch(
                          item.slug,
                          { is_featured: !item.isFeatured },
                          item.isFeatured ? "已取消首页精选" : "已设为首页精选"
                        )
                      }
                      className={`inline-flex cursor-pointer items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                        item.isFeatured
                          ? "bg-[var(--mc-accent)] text-[var(--mc-accent-ink)]"
                          : "border border-[var(--mc-border)] text-[var(--mc-ink-muted)]"
                      }`}
                    >
                      <Star className="h-3 w-3" />
                      {item.isFeatured ? "精选" : "普通"}
                    </button>
                  </td>
                  <td className="px-4 py-3.5 text-right">
                    <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                      {item.reviewStatus !== "published" && (
                        <button
                          type="button"
                          onClick={() =>
                            void quickPatch(
                              item.slug,
                              { review_status: "published" },
                              `已审核通过「${item.title}」并上架广场`
                            )
                          }
                          className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-500"
                        >
                          <Check className="h-3 w-3" />
                          通过上架
                        </button>
                      )}
                      {item.reviewStatus !== "rejected" && (
                        <button
                          type="button"
                          onClick={() =>
                            void quickPatch(
                              item.slug,
                              { review_status: "rejected" },
                              `已驳回/下架「${item.title}」`
                            )
                          }
                          className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-rose-300 px-2.5 py-1 text-[11px] font-semibold text-rose-600 hover:bg-rose-50"
                        >
                          <XCircle className="h-3 w-3" />
                          下架
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setEditing({ ...item })}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[var(--mc-border)] px-2.5 py-1 text-[11px] font-medium hover:border-[var(--mc-ink)]"
                      >
                        <Edit3 className="h-3 w-3" />
                        编辑
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(item.slug, item.title)}
                        aria-label="删除模板"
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
                  colSpan={5}
                  className="px-4 py-10 text-center text-xs text-[var(--mc-ink-muted)]"
                >
                  暂无匹配模板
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

      {/* 在线编辑弹窗 */}
      {editing && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
          onClick={() => setEditing(null)}
        >
          <form
            onSubmit={handleSaveEdit}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg space-y-4 rounded-3xl border border-[var(--mc-border)] bg-[var(--mc-surface)] p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">编辑模板与审核状态</h3>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="cursor-pointer rounded-full p-1 text-[var(--mc-ink-muted)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold">展示标题</label>
              <input
                type="text"
                required
                value={editing.title}
                onChange={(e) => setEditing({ ...editing, title: e.target.value })}
                className="w-full rounded-xl border border-[var(--mc-border)] bg-[var(--mc-bg)] px-3 py-2 text-xs"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold">亮点摘要</label>
              <textarea
                rows={3}
                value={editing.summary}
                onChange={(e) => setEditing({ ...editing, summary: e.target.value })}
                className="w-full rounded-xl border border-[var(--mc-border)] bg-[var(--mc-bg)] px-3 py-2 text-xs"
              />
            </div>

            <div>
              <span className="mb-1.5 block text-xs font-semibold">主场景分类</span>
              <div className="flex flex-wrap gap-1.5">
                {MOTION_CATEGORIES.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() =>
                      setEditing({
                        ...editing,
                        categories: [
                          cat,
                          ...editing.categories.filter((c) => c !== cat),
                        ].slice(0, 2),
                      })
                    }
                    className={`cursor-pointer rounded-full px-3 py-1 text-xs font-medium ${
                      editing.categories[0] === cat
                        ? "bg-[var(--mc-accent)] font-bold text-[var(--mc-accent-ink)]"
                        : "bg-[var(--mc-surface-muted)] text-[var(--mc-ink-muted)]"
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-semibold">审核状态</label>
                <ThemedSelect
                  value={editing.reviewStatus ?? "published"}
                  onChange={(v) =>
                    setEditing({
                      ...editing,
                      reviewStatus: v as TemplateRecord["reviewStatus"],
                    })
                  }
                  ariaLabel="审核状态"
                  size="md"
                  variant="rounded"
                  className="w-full"
                  options={[
                    { value: "pending", label: "待审核 (pending)" },
                    { value: "published", label: "已上架 (published)" },
                    { value: "rejected", label: "已驳回 (rejected)" },
                  ]}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">审核备注</label>
                <input
                  type="text"
                  value={editing.reviewNote ?? ""}
                  onChange={(e) =>
                    setEditing({ ...editing, reviewNote: e.target.value })
                  }
                  placeholder="选填审核意见"
                  className="w-full rounded-xl border border-[var(--mc-border)] bg-[var(--mc-bg)] px-3 py-2 text-xs"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="cursor-pointer rounded-full border border-[var(--mc-border)] px-4 py-2 text-xs"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={saving}
                className="cursor-pointer rounded-full bg-[var(--mc-ink)] px-5 py-2 text-xs font-bold text-[var(--mc-surface)]"
              >
                {saving ? "保存中..." : "保存修改"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
