"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Coins, Crown, Search, ShieldAlert, X } from "lucide-react";
import type { MembershipTier, UserPublic, UserRole } from "@/types/template";
import { apiFetch } from "@/lib/api-client";
import { formatMembershipExpiry } from "@/lib/membership";
import { useAuth } from "@/contexts/AuthContext";
import { AdminPagination } from "@/components/AdminPagination";
import { ThemedSelect } from "@/components/ThemedSelect";

interface PaginatedUsersResponse {
  total: number;
  page: number;
  page_size: number;
  total_pages: number;
  items: UserPublic[];
}

export default function AdminUsersPage() {
  const { user: currentUser, hasPermission, refreshMe } = useAuth();
  const [users, setUsers] = useState<UserPublic[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [q, setQ] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [roleFilter, setRoleFilter] = useState("all");
  const [tierFilter, setTierFilter] = useState("all");
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // 积分充值/扣减弹窗状态
  const [creditTarget, setCreditTarget] = useState<UserPublic | null>(null);
  const [creditDelta, setCreditDelta] = useState(100);
  const [creditReason, setCreditReason] = useState("管理员后台发放活动积分");
  const [adjusting, setAdjusting] = useState(false);

  function showToast(msg: string) {
    setToast(msg);
    setTimeout(() => setToast((c) => (c === msg ? null : c)), 2200);
  }

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedQ(q);
      setPage(1);
    }, 220);
    return () => clearTimeout(t);
  }, [q]);

  const loadUsers = useCallback(async () => {
    try {
      const params = new URLSearchParams({
        page: String(page),
        page_size: String(pageSize),
        role: roleFilter,
        membership_tier: tierFilter,
      });
      if (debouncedQ.trim()) params.set("q", debouncedQ.trim());
      const res = await apiFetch<PaginatedUsersResponse>(
        `/admin/users?${params.toString()}`
      );
      setUsers(res.items);
      setTotal(res.total);
      setTotalPages(res.total_pages);
      if (res.page !== page) setPage(res.page);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "加载用户列表失败");
    }
  }, [page, pageSize, roleFilter, tierFilter, debouncedQ]);

  useEffect(() => {
    if (hasPermission("users:manage")) {
      void loadUsers();
    }
  }, [hasPermission, loadUsers]);

  if (!hasPermission("users:manage")) {
    return (
      <div className="rounded-3xl border border-[var(--mc-border)] bg-[var(--mc-surface)] p-8 text-center text-xs text-[var(--mc-ink-muted)]">
        <ShieldAlert className="mx-auto mb-2 h-8 w-8 text-amber-500" />
        当前角色无 `users:manage` 权限（仅超级管理员 `admin` 可分配用户角色与积分）。
      </div>
    );
  }

  async function updateUser(
    targetId: number,
    patch: {
      role?: UserRole;
      is_active?: boolean;
      membership_tier?: MembershipTier;
      membership_duration_days?: number;
    },
    msg: string
  ) {
    try {
      await apiFetch(`/admin/users/${targetId}`, {
        method: "PATCH",
        body: JSON.stringify(patch),
      });
      showToast(msg);
      await loadUsers();
      if (targetId === currentUser?.id) {
        void refreshMe();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "更新失败");
    }
  }

  async function handleAdjustCredits(e: React.FormEvent) {
    e.preventDefault();
    if (!creditTarget || creditDelta === 0) return;
    setAdjusting(true);
    try {
      await apiFetch(`/admin/users/${creditTarget.id}/credits`, {
        method: "POST",
        body: JSON.stringify({
          delta: creditDelta,
          reason: creditReason.trim() || "管理员后台调整积分",
        }),
      });
      showToast(
        `已为 ${creditTarget.username} ${creditDelta > 0 ? `+${creditDelta}` : creditDelta} 积分`
      );
      if (creditTarget.id === currentUser?.id) {
        void refreshMe();
      }
      setCreditTarget(null);
      await loadUsers();
    } catch (err) {
      setError(err instanceof Error ? err.message : "积分调整失败");
    } finally {
      setAdjusting(false);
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

      {error && (
        <div className="rounded-2xl border border-rose-300 bg-rose-50 px-4 py-2.5 text-xs text-rose-700">
          {error}
        </div>
      )}

      {/* 筛选与检索栏 */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <ThemedSelect
            value={roleFilter}
            onChange={(v) => {
              setRoleFilter(v);
              setPage(1);
            }}
            ariaLabel="角色筛选"
            size="sm"
            options={[
              { value: "all", label: "全部角色" },
              { value: "admin", label: "admin" },
              { value: "editor", label: "editor" },
              { value: "user", label: "user" },
            ]}
          />

          <ThemedSelect
            value={tierFilter}
            onChange={(v) => {
              setTierFilter(v);
              setPage(1);
            }}
            ariaLabel="会员筛选"
            size="sm"
            options={[
              { value: "all", label: "全部等级" },
              { value: "svip", label: "SVIP" },
              { value: "pro", label: "Pro" },
              { value: "free", label: "Free" },
            ]}
          />
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--mc-ink-muted)]" />
          <input
            type="text"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="搜索用户名或邮箱…"
            className="mc-card w-full rounded-full py-1.5 pl-9 pr-3 text-xs text-[var(--mc-ink)] focus:outline-none"
          />
        </div>
      </div>

      {/* 用户分页表格 */}
      <div className="mc-card overflow-hidden rounded-[22px]">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-[var(--mc-border)] bg-[var(--mc-surface-muted)] text-[var(--mc-ink-muted)]">
              <th className="px-4 py-3 font-semibold">用户</th>
              <th className="px-4 py-3 font-semibold">RBAC 角色</th>
              <th className="px-4 py-3 font-semibold">会员等级</th>
              <th className="px-4 py-3 font-semibold">积分余额</th>
              <th className="px-4 py-3 font-semibold">状态</th>
              <th className="px-4 py-3 text-right font-semibold">操作</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--mc-border)]">
            {users.map((u) => {
              const isSelf = u.id === currentUser?.id;
              return (
                <tr key={u.id}>
                  <td className="px-4 py-3.5">
                    <div className="font-bold">
                      {u.username}
                      {isSelf && (
                        <span className="ml-1.5 rounded-full bg-[var(--mc-accent)] px-2 py-0.5 text-[10px] text-[var(--mc-accent-ink)]">
                          当前登录
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-[var(--mc-ink-muted)]">
                      {u.email}
                    </div>
                  </td>
                  <td className="px-4 py-3.5">
                    <ThemedSelect
                      value={u.role}
                      onChange={(val) =>
                        void updateUser(
                          u.id,
                          { role: val as UserRole },
                          `已将 ${u.username} 角色更新为 ${val}`
                        )
                      }
                      ariaLabel={`修改 ${u.username} 的角色`}
                      size="xs"
                      className="font-mono"
                      options={[
                        { value: "admin", label: "admin" },
                        { value: "editor", label: "editor" },
                        { value: "user", label: "user" },
                      ]}
                    />
                  </td>
                  <td className="px-4 py-3.5">
                    <div className="space-y-1">
                      <div className="flex items-center gap-1.5">
                        <ThemedSelect
                          value={u.membership_tier}
                          onChange={(val) =>
                            void updateUser(
                              u.id,
                              { membership_tier: val as MembershipTier },
                              `已将 ${u.username} 会员等级调整为 ${val.toUpperCase()}`
                            )
                          }
                          ariaLabel={`修改 ${u.username} 的会员等级`}
                          size="xs"
                          className="font-mono"
                          options={[
                            { value: "free", label: "FREE 免费" },
                            { value: "pro", label: "PRO 专业", badge: "PRO" },
                            { value: "svip", label: "SVIP 旗舰", badge: "SVIP" },
                          ]}
                        />
                        {u.membership_tier !== "free" && (
                          <button
                            type="button"
                            onClick={() =>
                              void updateUser(
                                u.id,
                                {
                                  membership_tier: u.membership_tier,
                                  membership_duration_days: 30,
                                },
                                `已为 ${u.username} 续期 ${u.membership_tier.toUpperCase()} +30 天`
                              )
                            }
                            title="在当前等级基础上续期 30 天"
                            className="cursor-pointer rounded-full border border-[var(--mc-border)] px-2 py-0.5 font-mono text-[10px] text-[var(--mc-ink-muted)] hover:border-[var(--mc-ink)] hover:text-[var(--mc-ink)]"
                          >
                            +30天
                          </button>
                        )}
                      </div>
                      <div className="font-mono text-[10px] text-[var(--mc-ink-muted)]">
                        {formatMembershipExpiry(
                          u.membership_tier,
                          u.membership_expires_at
                        )}
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3.5">
                    <span className="inline-flex items-center gap-1 font-mono text-xs font-bold">
                      <Coins className="h-3.5 w-3.5 text-amber-500" />
                      {u.credits}
                    </span>
                  </td>
                  <td className="px-4 py-3.5">
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                        u.is_active
                          ? "bg-emerald-500/15 text-emerald-600"
                          : "bg-rose-500/15 text-rose-600"
                      }`}
                    >
                      {u.is_active ? "正常" : "已停用"}
                    </span>
                  </td>
                  <td className="px-4 py-3.5 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setCreditTarget(u);
                          setCreditDelta(100);
                          setCreditReason("管理员后台充值积分");
                        }}
                        className="cursor-pointer rounded-full bg-[var(--mc-accent)] px-3 py-1 text-[11px] font-bold text-[var(--mc-accent-ink)]"
                      >
                        调积分
                      </button>
                      <button
                        type="button"
                        disabled={isSelf}
                        onClick={() =>
                          void updateUser(
                            u.id,
                            { is_active: !u.is_active },
                            u.is_active
                              ? `已停用 ${u.username}`
                              : `已重新启用 ${u.username}`
                          )
                        }
                        className="cursor-pointer rounded-full border border-[var(--mc-border)] px-3 py-1 text-[11px] font-medium hover:border-[var(--mc-ink)] disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        {u.is_active ? "停用" : "启用"}
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
            {users.length === 0 && (
              <tr>
                <td
                  colSpan={6}
                  className="px-4 py-10 text-center text-xs text-[var(--mc-ink-muted)]"
                >
                  暂无匹配用户
                </td>
              </tr>
            )}
          </tbody>
        </table>
        </div>
        <AdminPagination
          page={page}
          pageSize={pageSize}
          total={total}
          totalPages={totalPages}
          onPageChange={setPage}
          onPageSizeChange={(n) => {
            setPageSize(n);
            setPage(1);
          }}
        />
      </div>

      {/* 积分充值/扣减弹窗 */}
      {creditTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
          onClick={() => setCreditTarget(null)}
        >
          <form
            onSubmit={handleAdjustCredits}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md space-y-4 rounded-3xl border border-[var(--mc-border)] bg-[var(--mc-surface)] p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">
                调整积分 · {creditTarget.username}
              </h3>
              <button
                type="button"
                onClick={() => setCreditTarget(null)}
                className="cursor-pointer rounded-full p-1 text-[var(--mc-ink-muted)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="rounded-2xl bg-[var(--mc-bg)] px-4 py-2.5 font-mono text-xs">
              当前余额：<strong>{creditTarget.credits}</strong> 积分
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold">
                变动积分（正数充值，负数扣减）
              </label>
              <div className="mb-2 flex gap-1.5">
                {[50, 100, 500, -20].map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => setCreditDelta(v)}
                    className={`cursor-pointer rounded-full px-3 py-1 font-mono text-xs font-semibold ${
                      creditDelta === v
                        ? "bg-[var(--mc-ink)] text-[var(--mc-surface)]"
                        : "bg-[var(--mc-surface-muted)] text-[var(--mc-ink-muted)]"
                    }`}
                  >
                    {v > 0 ? `+${v}` : v}
                  </button>
                ))}
              </div>
              <input
                type="number"
                required
                value={creditDelta}
                onChange={(e) => setCreditDelta(Number(e.target.value))}
                className="w-full rounded-xl border border-[var(--mc-border)] bg-[var(--mc-bg)] px-3 py-2 font-mono text-sm"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold">变更原因</label>
              <input
                type="text"
                required
                value={creditReason}
                onChange={(e) => setCreditReason(e.target.value)}
                className="w-full rounded-xl border border-[var(--mc-border)] bg-[var(--mc-bg)] px-3 py-2 text-xs"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCreditTarget(null)}
                className="cursor-pointer rounded-full border border-[var(--mc-border)] px-4 py-2 text-xs"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={adjusting || creditDelta === 0}
                className="cursor-pointer rounded-full bg-[var(--mc-accent)] px-5 py-2 text-xs font-bold text-[var(--mc-accent-ink)]"
              >
                {adjusting ? "处理中..." : "确认记账"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
