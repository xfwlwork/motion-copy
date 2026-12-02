"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Coins, Crown, ShieldAlert, X } from "lucide-react";
import type { MembershipTier, UserPublic, UserRole } from "@/types/template";
import { apiFetch } from "@/lib/api-client";
import { useAuth } from "@/contexts/AuthContext";

export default function AdminUsersPage() {
  const { user: currentUser, hasPermission, refreshMe } = useAuth();
  const [users, setUsers] = useState<UserPublic[]>([]);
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

  const loadUsers = useCallback(async () => {
    try {
      const list = await apiFetch<UserPublic[]>("/admin/users");
      setUsers(list);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "加载用户列表失败");
    }
  }, []);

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
    patch: { role?: UserRole; is_active?: boolean; membership_tier?: MembershipTier },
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

      {/* 权限与会员说明 */}
      <div className="grid gap-3 sm:grid-cols-3 text-xs">
        <div className="rounded-2xl border border-[var(--mc-border)] bg-[var(--mc-surface)] p-4">
          <div className="font-mono font-bold">角色权限（RBAC）</div>
          <p className="mt-1 text-[var(--mc-ink-muted)]">
            `admin` 拥有全部后台权限；`editor` 可审核与采集；`user` 仅使用前台工作空间。
          </p>
        </div>
        <div className="rounded-2xl border border-[var(--mc-border)] bg-[var(--mc-surface)] p-4">
          <div className="flex items-center gap-1 font-mono font-bold">
            <Crown className="h-3.5 w-3.5 text-amber-500" />
            会员等级拦截
          </div>
          <p className="mt-1 text-[var(--mc-ink-muted)]">
            `free` 仅限快速通道（1 并发）；升级 `svip` 解锁 SVIP/极速高优通道与多并发。
          </p>
        </div>
        <div className="rounded-2xl border border-[var(--mc-border)] bg-[var(--mc-surface)] p-4">
          <div className="flex items-center gap-1 font-mono font-bold">
            <Coins className="h-3.5 w-3.5 text-amber-500" />
            积分账本控制
          </div>
          <p className="mt-1 text-[var(--mc-ink-muted)]">
            工作台生成按档位扣 5/10/20 积分，失败自动退还；后台调整均记入审计流水。
          </p>
        </div>
      </div>

      {/* 用户表格 */}
      <div className="overflow-x-auto rounded-3xl border border-[var(--mc-border)] bg-[var(--mc-surface)]">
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
                    <select
                      value={u.role}
                      onChange={(e) =>
                        void updateUser(
                          u.id,
                          { role: e.target.value as UserRole },
                          `已将 ${u.username} 角色更新为 ${e.target.value}`
                        )
                      }
                      aria-label={`修改 ${u.username} 的角色`}
                      className="cursor-pointer rounded-full border border-[var(--mc-border)] bg-[var(--mc-bg)] px-3 py-1 font-mono text-xs font-semibold"
                    >
                      <option value="admin">admin</option>
                      <option value="editor">editor</option>
                      <option value="user">user</option>
                    </select>
                  </td>
                  <td className="px-4 py-3.5">
                    <select
                      value={u.membership_tier}
                      onChange={(e) =>
                        void updateUser(
                          u.id,
                          { membership_tier: e.target.value as MembershipTier },
                          `已将 ${u.username} 会员等级调整为 ${e.target.value.toUpperCase()}`
                        )
                      }
                      aria-label={`修改 ${u.username} 的会员等级`}
                      className={`cursor-pointer rounded-full border px-3 py-1 font-mono text-xs font-bold ${
                        u.membership_tier === "svip"
                          ? "border-amber-400/50 bg-amber-500/15 text-amber-600"
                          : "border-[var(--mc-border)] bg-[var(--mc-bg)] text-[var(--mc-ink-muted)]"
                      }`}
                    >
                      <option value="free">FREE 免费</option>
                      <option value="svip">SVIP 会员</option>
                    </select>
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
          </tbody>
        </table>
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
