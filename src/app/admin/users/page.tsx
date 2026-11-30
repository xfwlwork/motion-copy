"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, ShieldAlert } from "lucide-react";
import type { UserPublic, UserRole } from "@/types/template";
import { apiFetch } from "@/lib/api-client";
import { useAuth } from "@/contexts/AuthContext";

export default function AdminUsersPage() {
  const { user: currentUser, hasPermission } = useAuth();
  const [users, setUsers] = useState<UserPublic[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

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
        当前角色无 `users:manage` 权限（仅超级管理员 `admin` 可分配用户角色）。
      </div>
    );
  }

  async function updateUser(
    targetId: number,
    patch: { role?: UserRole; is_active?: boolean },
    msg: string
  ) {
    try {
      await apiFetch(`/admin/users/${targetId}`, {
        method: "PATCH",
        body: JSON.stringify(patch),
      });
      showToast(msg);
      await loadUsers();
    } catch (err) {
      setError(err instanceof Error ? err.message : "更新失败");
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

      {/* 权限说明卡片 */}
      <div className="grid gap-3 sm:grid-cols-3 text-xs">
        <div className="rounded-2xl border border-[var(--mc-border)] bg-[var(--mc-surface)] p-4">
          <div className="font-mono font-bold">admin（超级管理员）</div>
          <p className="mt-1 text-[var(--mc-ink-muted)]">
            拥有内容审核编辑、用户角色分配、采集规则与任务全部权限。
          </p>
        </div>
        <div className="rounded-2xl border border-[var(--mc-border)] bg-[var(--mc-surface)] p-4">
          <div className="font-mono font-bold">editor（内容审核员）</div>
          <p className="mt-1 text-[var(--mc-ink-muted)]">
            可审核上架广场内容与触发采集，左侧自动隐藏「用户管理」。
          </p>
        </div>
        <div className="rounded-2xl border border-[var(--mc-border)] bg-[var(--mc-surface)] p-4">
          <div className="font-mono font-bold">user（普通创作者）</div>
          <p className="mt-1 text-[var(--mc-ink-muted)]">
            可使用首页、广场、制作与我的功能，左侧不展示后台入口。
          </p>
        </div>
      </div>

      {/* 用户表格 */}
      <div className="overflow-x-auto rounded-3xl border border-[var(--mc-border)] bg-[var(--mc-surface)]">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-[var(--mc-border)] bg-[var(--mc-surface-muted)] text-[var(--mc-ink-muted)]">
              <th className="px-4 py-3 font-semibold">用户</th>
              <th className="px-4 py-3 font-semibold">角色分配</th>
              <th className="px-4 py-3 font-semibold">拥有权限点</th>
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
                    <div className="flex flex-wrap gap-1">
                      {u.permissions.length === 0 ? (
                        <span className="text-[var(--mc-ink-muted)]">无后台权限</span>
                      ) : (
                        u.permissions.map((p) => (
                          <span
                            key={p}
                            className="rounded-md bg-[var(--mc-surface-muted)] px-1.5 py-0.5 font-mono text-[10px]"
                          >
                            {p}
                          </span>
                        ))
                      )}
                    </div>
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
                    <button
                      type="button"
                      disabled={isSelf}
                      onClick={() =>
                        void updateUser(
                          u.id,
                          { is_active: !u.is_active },
                          u.is_active ? `已停用 ${u.username}` : `已重新启用 ${u.username}`
                        )
                      }
                      className="cursor-pointer rounded-full border border-[var(--mc-border)] px-3 py-1 text-[11px] font-medium hover:border-[var(--mc-ink)] disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      {u.is_active ? "停用" : "启用"}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
