"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Bot,
  CalendarCheck2,
  ChevronLeft,
  ChevronRight,
  Coins,
  Compass,
  Cpu,
  Crown,
  ExternalLink,
  FileCheck2,
  Film,
  Home,
  LogIn,
  LogOut,
  Menu,
  Palette,
  Sparkles,
  User as UserIcon,
  Users,
  Wand2,
  X,
} from "lucide-react";
import { useAuthState, useLoginModal } from "@/contexts/AuthContext";
import { useTheme } from "@/contexts/ThemeContext";

const ThemePickerModal = dynamic(
  () => import("./ThemePickerModal").then((m) => m.ThemePickerModal),
  { ssr: false }
);
const LoginModal = dynamic(
  () => import("./LoginModal").then((m) => m.LoginModal),
  { ssr: false }
);

const SIDEBAR_KEY = "motioncopy_sidebar_collapsed_v1";
const GITHUB_REPO_URL = "https://github.com/xfwlwork/motion-copy";

function GithubMark({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      className={className}
    >
      <path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844a9.59 9.59 0 0 1 2.504.337c1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.02 10.02 0 0 0 22 12.017C22 6.484 17.522 2 12 2Z" />
    </svg>
  );
}

const MAIN_NAV = [
  { href: "/", label: "首页", icon: Home, matchExact: true },
  { href: "/workbench", label: "工作台", icon: Wand2, matchExact: false },
  { href: "/plaza", label: "广场", icon: Compass, matchExact: false },
  { href: "/studio", label: "制作", icon: Sparkles, matchExact: false },
  { href: "/me", label: "我的", icon: UserIcon, matchExact: false },
];

const ADMIN_NAV = [
  {
    href: "/admin/templates",
    label: "审核",
    icon: FileCheck2,
    permission: "templates:review",
  },
  {
    href: "/admin/works",
    label: "作品",
    icon: Film,
    permission: "works:manage",
  },
  {
    href: "/admin/users",
    label: "用户",
    icon: Users,
    permission: "users:manage",
  },
  {
    href: "/admin/membership",
    label: "会员积分",
    icon: Crown,
    permission: "users:manage",
  },
  {
    href: "/admin/crawler",
    label: "采集",
    icon: Bot,
    permission: "crawler:manage",
  },
  {
    href: "/admin/ai",
    label: "AI 配置",
    icon: Cpu,
    permission: "ai:manage",
  },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const {
    user,
    hasAdmin,
    hasPermission,
    hasAnyAdminPermission,
    logout,
  } = useAuthState();
  const { loginModalOpen, setLoginModalOpen } = useLoginModal();
  const { preset } = useTheme();

  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [themeOpen, setThemeOpen] = useState(false);
  const closeTheme = useCallback(() => setThemeOpen(false), []);

  useEffect(() => {
    try {
      if (window.localStorage.getItem(SIDEBAR_KEY) === "1") {
        setCollapsed(true);
      }
    } catch {
      // 忽略异常
    }
  }, []);

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  function toggleCollapsed() {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SIDEBAR_KEY, next ? "1" : "0");
      } catch {
        // 忽略异常
      }
      return next;
    });
  }

  const visibleAdminNav = ADMIN_NAV.filter((item) =>
    hasPermission(item.permission)
  );

  function isActive(href: string, matchExact = false): boolean {
    if (matchExact) return pathname === href;
    return pathname === href || pathname.startsWith(`${href}/`);
  }

  const sidebarContent = (isMobile: boolean) => {
    const compact = !isMobile && collapsed;
    return (
      <div className="flex h-full flex-col justify-between bg-[var(--mc-sidebar)] text-[var(--mc-ink)]">
        <div>
          {/* 极简品牌头 */}
          <div
            className={`flex h-16 items-center ${
              compact ? "justify-center px-2" : "justify-between px-5"
            }`}
          >
            <Link href="/" className="flex items-center gap-2.5 overflow-hidden">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--mc-ink)] font-mono text-xs font-black text-[var(--mc-surface)]">
                M
              </span>
              {!compact && (
                <span className="truncate text-[15px] font-bold tracking-tight">
                  MotionCopy
                </span>
              )}
            </Link>

            {isMobile ? (
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                aria-label="关闭导航"
                className="cursor-pointer rounded-lg p-1.5 text-[var(--mc-ink-muted)] hover:bg-[var(--mc-surface-muted)]"
              >
                <X className="h-4 w-4" />
              </button>
            ) : !compact ? (
              <button
                type="button"
                onClick={toggleCollapsed}
                aria-label="收起侧栏"
                className="cursor-pointer rounded-lg p-1.5 text-[var(--mc-ink-muted)] transition hover:bg-[var(--mc-surface-muted)] hover:text-[var(--mc-ink)]"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
            ) : null}
          </div>

          {compact && (
            <div className="flex justify-center pb-2">
              <button
                type="button"
                onClick={toggleCollapsed}
                aria-label="展开侧栏"
                className="cursor-pointer rounded-lg p-1.5 text-[var(--mc-ink-muted)] transition hover:bg-[var(--mc-surface-muted)] hover:text-[var(--mc-ink)]"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          )}

          {/* 主导航 */}
          <nav className="space-y-1 px-3 py-2">
            {MAIN_NAV.map((item) => {
              const Icon = item.icon;
              const active = isActive(item.href, item.matchExact);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  title={compact ? item.label : undefined}
                  className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-[13px] font-medium transition ${
                    compact ? "justify-center px-0" : ""
                  } ${
                    active
                      ? "bg-[var(--mc-accent)] font-semibold text-[var(--mc-accent-ink)]"
                      : "text-[var(--mc-ink-muted)] hover:bg-[var(--mc-surface-muted)] hover:text-[var(--mc-ink)]"
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  {!compact && <span>{item.label}</span>}
                </Link>
              );
            })}
          </nav>

          {/* 后台导航（按 RBAC 权限显示） */}
          {hasAnyAdminPermission && visibleAdminNav.length > 0 && (
            <div className="mx-3 mt-3 border-t border-[var(--mc-border)]/70 pt-3">
              <nav className="space-y-1">
                {visibleAdminNav.map((item) => {
                  const Icon = item.icon;
                  const active = isActive(item.href);
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      title={compact ? item.label : undefined}
                      className={`flex items-center gap-3 rounded-xl px-3 py-2 text-[13px] font-medium transition ${
                        compact ? "justify-center px-0" : ""
                      } ${
                        active
                          ? "bg-[var(--mc-surface-muted)] font-semibold text-[var(--mc-ink)]"
                          : "text-[var(--mc-ink-muted)] hover:bg-[var(--mc-surface-muted)] hover:text-[var(--mc-ink)]"
                      }`}
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      {!compact && <span>{item.label}</span>}
                    </Link>
                  );
                })}
              </nav>
            </div>
          )}
        </div>

        {/* 底部 GitHub + 主题 + 账号 */}
        <div className="space-y-1.5 border-t border-[var(--mc-border)]/70 p-3">
          <a
            href={GITHUB_REPO_URL}
            target="_blank"
            rel="noopener noreferrer"
            title={compact ? "GitHub 开源仓库" : "访问 MotionCopy GitHub 仓库"}
            className={`flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-[var(--mc-ink-muted)] transition hover:bg-[var(--mc-surface-muted)] hover:text-[var(--mc-ink)] ${
              compact ? "justify-center px-0" : "justify-between"
            }`}
          >
            <span className="flex items-center gap-2.5">
              <GithubMark className="h-4 w-4 shrink-0" />
              {!compact && <span>GitHub</span>}
            </span>
            {!compact && <ExternalLink className="h-3 w-3 opacity-60" />}
          </a>

          <button
            type="button"
            onClick={() => setThemeOpen(true)}
            title={compact ? preset.name : undefined}
            className={`flex w-full cursor-pointer items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-[var(--mc-ink-muted)] transition hover:bg-[var(--mc-surface-muted)] hover:text-[var(--mc-ink)] ${
              compact ? "justify-center px-0" : "justify-between"
            }`}
          >
            <span className="flex items-center gap-2.5">
              <Palette className="h-4 w-4 shrink-0" />
              {!compact && <span>{preset.name}</span>}
            </span>
            {!compact && (
              <span
                className="h-3 w-3 rounded-full border border-black/15"
                style={{ backgroundColor: "var(--mc-accent)" }}
              />
            )}
          </button>

          {user ? (
            <div
              className={`flex items-center gap-2 rounded-xl bg-[var(--mc-surface-muted)] p-2 ${
                compact ? "flex-col justify-center" : "justify-between"
              }`}
            >
              <Link
                href="/me"
                className="flex min-w-0 items-center gap-2"
                title={compact ? user.username : undefined}
              >
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--mc-ink)] text-xs font-bold text-[var(--mc-surface)]">
                  {user.username[0]?.toUpperCase() ?? "U"}
                </span>
                {!compact && (
                  <div className="min-w-0">
                    <div className="flex items-center gap-1 truncate text-xs font-semibold">
                      <span className="truncate">{user.username}</span>
                      {user.membership_tier === "svip" && (
                        <Crown className="h-3 w-3 shrink-0 text-amber-500" />
                      )}
                      {user.membership_tier === "pro" && (
                        <span className="rounded bg-indigo-600 px-1 py-0.2 font-mono text-[9px] font-bold text-white">
                          PRO
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1 font-mono text-[10px] text-[var(--mc-ink-muted)]">
                      <Coins className="h-2.5 w-2.5 text-amber-500" />
                      {user.credits}
                    </div>
                  </div>
                )}
              </Link>
              <div className="flex items-center gap-0.5">
                {!compact && (
                  <Link
                    href="/me?tab=checkin"
                    aria-label="每日签到"
                    title="每日签到领积分"
                    className="rounded-lg p-1.5 text-[var(--mc-ink-muted)] transition hover:text-amber-500"
                  >
                    <CalendarCheck2 className="h-3.5 w-3.5" />
                  </Link>
                )}
                <button
                  type="button"
                  onClick={logout}
                  aria-label="退出登录"
                  className="cursor-pointer rounded-lg p-1.5 text-[var(--mc-ink-muted)] transition hover:text-[var(--mc-ink)]"
                >
                  <LogOut className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setLoginModalOpen(true)}
              title={compact ? "登录" : undefined}
              className={`flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[var(--mc-ink)] py-2.5 text-xs font-semibold text-[var(--mc-surface)] transition hover:opacity-90 ${
                compact ? "px-0" : "px-3"
              }`}
            >
              <LogIn className="h-3.5 w-3.5 shrink-0" />
              {!compact && <span>{!hasAdmin ? "初始化" : "登录"}</span>}
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="flex min-h-screen bg-[var(--mc-bg)] text-[var(--mc-ink)]">
      <aside
        className={`sticky top-0 hidden h-screen shrink-0 border-r border-[var(--mc-border)]/70 transition-all duration-200 md:block ${
          collapsed ? "w-[68px]" : "w-[216px]"
        }`}
      >
        {sidebarContent(false)}
      </aside>

      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 flex bg-black/40 backdrop-blur-xs md:hidden"
          onClick={() => setMobileOpen(false)}
        >
          <aside
            className="h-full w-[236px] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {sidebarContent(true)}
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-[var(--mc-border)]/70 bg-[var(--mc-surface)]/90 px-4 backdrop-blur-md md:hidden">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            aria-label="打开导航"
            className="cursor-pointer rounded-xl p-2 text-[var(--mc-ink)]"
          >
            <Menu className="h-4 w-4" />
          </button>
          <Link href="/" className="text-sm font-bold tracking-tight">
            MotionCopy
          </Link>
          <div className="flex items-center gap-1">
            <a
              href={GITHUB_REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="GitHub 开源仓库"
              title="GitHub 开源仓库"
              className="rounded-xl p-2 text-[var(--mc-ink)]"
            >
              <GithubMark className="h-4 w-4" />
            </a>
            <button
              type="button"
              onClick={() => setThemeOpen(true)}
              aria-label="主题"
              className="cursor-pointer rounded-xl p-2 text-[var(--mc-ink)]"
            >
              <Palette className="h-4 w-4" />
            </button>
          </div>
        </header>

        <div className="flex-1">{children}</div>
      </div>

      {themeOpen && <ThemePickerModal open={themeOpen} onClose={closeTheme} />}
      {loginModalOpen && <LoginModal />}
    </div>
  );
}
