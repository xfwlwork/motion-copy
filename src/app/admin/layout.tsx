"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Bot, FileCheck2, Lock, Shield, Users } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";

const SUB_TABS = [
  {
    href: "/admin/templates",
    label: "内容审核编辑",
    icon: FileCheck2,
    perm: "templates:review",
  },
  {
    href: "/admin/users",
    label: "用户管理",
    icon: Users,
    perm: "users:manage",
  },
  {
    href: "/admin/crawler",
    label: "采集管理",
    icon: Bot,
    perm: "crawler:manage",
  },
];

export default function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const { user, loading, hasAnyAdminPermission, hasPermission, setLoginModalOpen } =
    useAuth();

  if (loading) {
    return (
      <div className="mx-auto max-w-[1180px] px-5 py-16 text-center text-xs text-[var(--mc-ink-muted)]">
        正在校验管理员权限…
      </div>
    );
  }

  if (!user) {
    return (
      <div className="mx-auto max-w-[680px] px-5 py-20 text-center">
        <div className="rounded-3xl border border-[var(--mc-border)] bg-[var(--mc-surface)] p-10">
          <Lock className="mx-auto h-10 w-10 text-[var(--mc-ink-muted)]" />
          <h1 className="mt-4 text-lg font-bold">需要管理员账号登录</h1>
          <p className="mt-2 text-xs text-[var(--mc-ink-muted)]">
            后台管理受 RBAC 权限保护，请使用拥有管理权限的账号登录。
          </p>
          <button
            type="button"
            onClick={() => setLoginModalOpen(true)}
            className="mt-5 cursor-pointer rounded-full bg-[var(--mc-accent)] px-5 py-2 text-xs font-bold text-[var(--mc-accent-ink)]"
          >
            去登录 / 初始化管理员
          </button>
        </div>
      </div>
    );
  }

  if (!hasAnyAdminPermission) {
    return (
      <div className="mx-auto max-w-[680px] px-5 py-20 text-center">
        <div className="rounded-3xl border border-[var(--mc-border)] bg-[var(--mc-surface)] p-10">
          <Shield className="mx-auto h-10 w-10 text-rose-500" />
          <h1 className="mt-4 text-lg font-bold">403 · 当前角色无后台访问权限</h1>
          <p className="mt-2 text-xs text-[var(--mc-ink-muted)]">
            当前账号「{user.username}」的角色为 <code className="font-mono">{user.role}</code>，请联系管理员在「用户管理」中分配 <code className="font-mono">admin</code> 或 <code className="font-mono">editor</code> 角色。
          </p>
          <Link
            href="/"
            className="mt-5 inline-block rounded-full bg-[var(--mc-ink)] px-5 py-2 text-xs font-semibold text-[var(--mc-surface)]"
          >
            返回首页
          </Link>
        </div>
      </div>
    );
  }

  const visibleTabs = SUB_TABS.filter((t) => hasPermission(t.perm));

  return (
    <div className="mx-auto max-w-[1240px] px-5 pb-16 pt-6 sm:px-8">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--mc-border)] pb-4">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[var(--mc-ink)] text-[var(--mc-accent)]">
            <Shield className="h-4 w-4" />
          </span>
          <div>
            <h1 className="text-lg font-extrabold leading-tight">后台管理中心</h1>
            <p className="text-[11px] text-[var(--mc-ink-muted)]">
              操作人：{user.username}（{user.role}）· Python FastAPI RBAC 鉴权保护
            </p>
          </div>
        </div>

        <nav className="flex flex-wrap gap-1.5">
          {visibleTabs.map((tab) => {
            const Icon = tab.icon;
            const active = pathname === tab.href;
            return (
              <Link
                key={tab.href}
                href={tab.href}
                className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                  active
                    ? "bg-[var(--mc-accent)] text-[var(--mc-accent-ink)]"
                    : "border border-[var(--mc-border)] bg-[var(--mc-surface)] text-[var(--mc-ink-muted)] hover:text-[var(--mc-ink)]"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {tab.label}
              </Link>
            );
          })}
        </nav>
      </div>

      <div className="mt-6">{children}</div>
    </div>
  );
}
