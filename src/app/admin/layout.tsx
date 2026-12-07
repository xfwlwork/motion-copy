"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Bot,
  Crown,
  FileCheck2,
  Film,
  Lock,
  Shield,
  Sparkles,
  Users,
} from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";

const SUB_TABS = [
  {
    href: "/admin/templates",
    label: "审核",
    icon: FileCheck2,
    perm: "templates:review",
  },
  {
    href: "/admin/works",
    label: "作品",
    icon: Film,
    perm: "works:manage",
  },
  {
    href: "/admin/users",
    label: "用户",
    icon: Users,
    perm: "users:manage",
  },
  {
    href: "/admin/membership",
    label: "会员积分",
    icon: Crown,
    perm: "users:manage",
  },
  {
    href: "/admin/crawler",
    label: "采集",
    icon: Bot,
    perm: "crawler:manage",
  },
  {
    href: "/admin/ai",
    label: "AI 配置",
    icon: Sparkles,
    perm: "ai:manage",
  },
];

export default function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const {
    user,
    loading,
    hasAnyAdminPermission,
    hasPermission,
    setLoginModalOpen,
  } = useAuth();

  if (loading) {
    return (
      <div className="mx-auto max-w-[1160px] px-5 py-16 text-center text-xs text-[var(--mc-ink-muted)]">
        加载中…
      </div>
    );
  }

  if (!user) {
    return (
      <div className="mx-auto max-w-[520px] px-5 py-20 text-center">
        <div className="mc-card rounded-[24px] p-10">
          <Lock className="mx-auto h-8 w-8 text-[var(--mc-ink-muted)]" />
          <h1 className="mt-4 text-base font-bold">请登录管理员账号</h1>
          <button
            type="button"
            onClick={() => setLoginModalOpen(true)}
            className="mt-5 cursor-pointer rounded-full bg-[var(--mc-ink)] px-5 py-2 text-xs font-semibold text-[var(--mc-surface)]"
          >
            登录
          </button>
        </div>
      </div>
    );
  }

  if (!hasAnyAdminPermission) {
    return (
      <div className="mx-auto max-w-[520px] px-5 py-20 text-center">
        <div className="mc-card rounded-[24px] p-10">
          <Shield className="mx-auto h-8 w-8 text-rose-500" />
          <h1 className="mt-4 text-base font-bold">403 · 无权访问</h1>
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
    <div className="mx-auto max-w-[1160px] px-5 pb-16 pt-8 sm:px-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex items-end gap-3">
          <span className="font-mono text-3xl font-black leading-none tracking-tighter sm:text-4xl">
            ADM
          </span>
          <div className="pb-0.5">
            <div className="font-mono text-[10px] font-semibold uppercase tracking-widest text-[var(--mc-ink-muted)]">
              {user.username}
            </div>
            <h1 className="text-xl font-extrabold leading-tight tracking-tight">
              后台管理
            </h1>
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
                    ? "bg-[var(--mc-ink)] text-[var(--mc-surface)]"
                    : "mc-card text-[var(--mc-ink-muted)] hover:text-[var(--mc-ink)]"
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
