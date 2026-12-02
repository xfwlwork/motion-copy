"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Bot,
  ChevronLeft,
  ChevronRight,
  Coins,
  Compass,
  Crown,
  FileCheck2,
  Home,
  LogIn,
  LogOut,
  Menu,
  Palette,
  Shield,
  Sparkles,
  User as UserIcon,
  Users,
  Wand2,
  X,
} from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useTheme } from "@/contexts/ThemeContext";
import { ThemePickerModal } from "./ThemePickerModal";
import { LoginModal } from "./LoginModal";

const SIDEBAR_KEY = "motioncopy_sidebar_collapsed_v1";

const MAIN_NAV = [
  { href: "/", label: "首页", icon: Home, matchExact: true },
  { href: "/plaza", label: "广场", icon: Compass, matchExact: false },
  { href: "/workbench", label: "工作台", icon: Wand2, matchExact: false },
  { href: "/studio", label: "制作", icon: Sparkles, matchExact: false },
  { href: "/me", label: "我的", icon: UserIcon, matchExact: false },
];

const ADMIN_NAV = [
  {
    href: "/admin/templates",
    label: "内容审核编辑",
    icon: FileCheck2,
    permission: "templates:review",
  },
  {
    href: "/admin/users",
    label: "用户管理",
    icon: Users,
    permission: "users:manage",
  },
  {
    href: "/admin/crawler",
    label: "采集管理",
    icon: Bot,
    permission: "crawler:manage",
  },
];

const ROLE_LABELS: Record<string, string> = {
  admin: "管理员",
  editor: "审核员",
  user: "创作者",
};

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const {
    user,
    hasAdmin,
    hasPermission,
    hasAnyAdminPermission,
    setLoginModalOpen,
    logout,
  } = useAuth();
  const { preset } = useTheme();

  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [themeOpen, setThemeOpen] = useState(false);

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
        {/* 顶部品牌 + 折叠按钮 */}
        <div>
          <div
            className={`flex h-16 items-center border-b border-[var(--mc-border)] ${
              compact ? "justify-center px-2" : "justify-between px-4"
            }`}
          >
            <Link href="/" className="flex items-center gap-2.5 overflow-hidden">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[var(--mc-ink)] text-sm font-black tracking-tighter text-[var(--mc-accent)]">
                M
              </span>
              {!compact && (
                <div className="truncate">
                  <div className="text-base font-extrabold leading-none tracking-tight">
                    motion<span className="font-normal text-[var(--mc-ink-muted)]">copy</span>
                  </div>
                  <div className="mt-0.5 font-mono text-[9px] text-[var(--mc-ink-muted)]">
                    VIBE MOTION STUDIO
                  </div>
                </div>
              )}
            </Link>

            {isMobile ? (
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                aria-label="关闭侧边导航"
                className="cursor-pointer rounded-lg p-1.5 text-[var(--mc-ink-muted)] hover:bg-[var(--mc-surface-muted)]"
              >
                <X className="h-4 w-4" />
              </button>
            ) : !compact ? (
              <button
                type="button"
                onClick={toggleCollapsed}
                aria-label="收起左侧抽屉"
                title="收起导航栏"
                className="cursor-pointer rounded-lg p-1.5 text-[var(--mc-ink-muted)] transition hover:bg-[var(--mc-surface-muted)] hover:text-[var(--mc-ink)]"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
            ) : null}
          </div>

          {compact && (
            <div className="flex justify-center pt-2">
              <button
                type="button"
                onClick={toggleCollapsed}
                aria-label="展开左侧抽屉"
                title="展开导航栏"
                className="cursor-pointer rounded-lg p-1.5 text-[var(--mc-ink-muted)] transition hover:bg-[var(--mc-surface-muted)] hover:text-[var(--mc-ink)]"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          )}

          {/* 主工作区导航：首页 / 广场 / 制作 / 我的 */}
          <div className="px-2.5 py-4">
            {!compact && (
              <div className="mb-2 px-2.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--mc-ink-muted)]">
                工作空间
              </div>
            )}
            <nav className="space-y-1">
              {MAIN_NAV.map((item) => {
                const Icon = item.icon;
                const active = isActive(item.href, item.matchExact);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    title={compact ? item.label : undefined}
                    className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-xs font-semibold transition ${
                      compact ? "justify-center px-0" : ""
                    } ${
                      active
                        ? "bg-[var(--mc-accent)] text-[var(--mc-accent-ink)] shadow-xs"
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

          {/* 权限控制区：仅具备后台权限的账号动态展示 */}
          {hasAnyAdminPermission && visibleAdminNav.length > 0 && (
            <div className="border-t border-[var(--mc-border)] px-2.5 py-4">
              {!compact && (
                <div className="mb-2 flex items-center gap-1.5 px-2.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--mc-ink-muted)]">
                  <Shield className="h-3 w-3" />
                  后台管理
                </div>
              )}
              <nav className="space-y-1">
                {visibleAdminNav.map((item) => {
                  const Icon = item.icon;
                  const active = isActive(item.href);
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      title={compact ? item.label : undefined}
                      className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-xs font-semibold transition ${
                        compact ? "justify-center px-0" : ""
                      } ${
                        active
                          ? "bg-[var(--mc-ink)] text-[var(--mc-surface)]"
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

        {/* 底部操作：主题配色 + 登录/账号信息 */}
        <div className="space-y-2 border-t border-[var(--mc-border)] p-2.5">
          <button
            type="button"
            onClick={() => setThemeOpen(true)}
            title={compact ? `主题配色：${preset.name}` : undefined}
            className={`flex w-full cursor-pointer items-center gap-2.5 rounded-xl border border-[var(--mc-border)] bg-[var(--mc-surface)] px-3 py-2 text-xs font-medium text-[var(--mc-ink)] transition hover:border-[var(--mc-ink)] ${
              compact ? "justify-center px-0" : "justify-between"
            }`}
          >
            <span className="flex items-center gap-2">
              <Palette className="h-4 w-4 shrink-0 text-[var(--mc-ink-muted)]" />
              {!compact && <span>主题：{preset.name}</span>}
            </span>
            {!compact && (
              <span
                className="h-3.5 w-3.5 rounded-full border border-black/15"
                style={{ backgroundColor: "var(--mc-accent)" }}
              />
            )}
          </button>

          {user ? (
            <div
              className={`flex items-center gap-2 rounded-xl border border-[var(--mc-border)] bg-[var(--mc-surface)] p-2 ${
                compact ? "flex-col justify-center" : "justify-between"
              }`}
            >
              <Link
                href="/me"
                className="flex min-w-0 items-center gap-2"
                title={compact ? `${user.username} (${ROLE_LABELS[user.role]})` : undefined}
              >
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--mc-accent)] text-xs font-bold text-[var(--mc-accent-ink)]">
                  {user.username[0]?.toUpperCase() ?? "U"}
                </span>
                {!compact && (
                  <div className="min-w-0">
                    <div className="flex items-center gap-1 truncate text-xs font-bold">
                      <span className="truncate">{user.username}</span>
                      {user.membership_tier === "svip" && (
                        <Crown className="h-3 w-3 shrink-0 text-amber-500" />
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 text-[10px] text-[var(--mc-ink-muted)]">
                      <span>{ROLE_LABELS[user.role] ?? user.role}</span>
                      <span>·</span>
                      <span className="inline-flex items-center gap-0.5 font-mono">
                        <Coins className="h-2.5 w-2.5 text-amber-500" />
                        {user.credits}
                      </span>
                    </div>
                  </div>
                )}
              </Link>
              <button
                type="button"
                onClick={logout}
                aria-label="退出登录"
                title="退出登录"
                className="cursor-pointer rounded-lg p-1.5 text-[var(--mc-ink-muted)] transition hover:bg-[var(--mc-surface-muted)] hover:text-[var(--mc-ink)]"
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setLoginModalOpen(true)}
              title={compact ? "登录 / 注册" : undefined}
              className={`flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[var(--mc-ink)] py-2.5 text-xs font-semibold text-[var(--mc-surface)] transition hover:opacity-90 ${
                compact ? "px-0" : "px-3"
              }`}
            >
              <LogIn className="h-3.5 w-3.5 shrink-0" />
              {!compact && (
                <span>{!hasAdmin ? "初始化管理员" : "登录 / 注册"}</span>
              )}
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="flex min-h-screen bg-[var(--mc-bg)] text-[var(--mc-ink)]">
      {/* 桌面端左侧抽屉导航 */}
      <aside
        className={`sticky top-0 hidden h-screen shrink-0 border-r border-[var(--mc-border)] transition-all duration-200 md:block ${
          collapsed ? "w-[68px]" : "w-[236px]"
        }`}
      >
        {sidebarContent(false)}
      </aside>

      {/* 移动端顶部轻量栏 + 左侧滑出抽屉 */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 flex bg-black/50 backdrop-blur-xs md:hidden"
          onClick={() => setMobileOpen(false)}
        >
          <aside
            className="h-full w-[256px] border-r border-[var(--mc-border)] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {sidebarContent(true)}
          </aside>
        </div>
      )}

      {/* 右侧主内容区 */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* 移动端顶栏 */}
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-[var(--mc-border)] bg-[var(--mc-bg)]/92 px-4 backdrop-blur-md md:hidden">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            aria-label="打开左侧导航抽屉"
            className="cursor-pointer rounded-xl border border-[var(--mc-border)] bg-[var(--mc-surface)] p-2 text-[var(--mc-ink)]"
          >
            <Menu className="h-4 w-4" />
          </button>
          <Link href="/" className="text-sm font-extrabold tracking-tight">
            motion<span className="font-normal text-[var(--mc-ink-muted)]">copy</span>
          </Link>
          <button
            type="button"
            onClick={() => setThemeOpen(true)}
            aria-label="主题配色"
            className="cursor-pointer rounded-xl border border-[var(--mc-border)] bg-[var(--mc-surface)] p-2 text-[var(--mc-ink)]"
          >
            <Palette className="h-4 w-4" />
          </button>
        </header>

        <div className="flex-1">{children}</div>
      </div>

      <ThemePickerModal open={themeOpen} onClose={() => setThemeOpen(false)} />
      <LoginModal />
    </div>
  );
}
