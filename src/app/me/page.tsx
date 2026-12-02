"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  Bookmark,
  CheckCircle2,
  Coins,
  Copy,
  Crown,
  Heart,
  LogIn,
  Shield,
  Sparkles,
  Trash2,
} from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useTheme } from "@/contexts/ThemeContext";
import { apiFetch } from "@/lib/api-client";
import type {
  CreditLogRecord,
  RemixDraftRecord,
  TemplateRecord,
} from "@/types/template";

export default function MePage() {
  const { user, setLoginModalOpen, logout } = useAuth();
  const { preset } = useTheme();
  const [tab, setTab] = useState<"credits" | "favorites" | "drafts" | "profile">(
    "credits"
  );
  const [favItems, setFavItems] = useState<TemplateRecord[]>([]);
  const [drafts, setDrafts] = useState<RemixDraftRecord[]>([]);
  const [creditLogs, setCreditLogs] = useState<CreditLogRecord[]>([]);
  const [toast, setToast] = useState<string | null>(null);

  function showToast(msg: string) {
    setToast(msg);
    setTimeout(() => setToast((c) => (c === msg ? null : c)), 2200);
  }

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

  async function removeFav(slug: string) {
    await apiFetch(`/me/favorites/${slug}`, { method: "DELETE" });
    setFavItems((prev) => prev.filter((t) => t.slug !== slug));
    showToast("已移出我的收藏");
  }

  async function deleteDraft(id: number) {
    await apiFetch(`/me/drafts/${id}`, { method: "DELETE" });
    setDrafts((prev) => prev.filter((d) => d.id !== id));
    showToast("已删除草稿");
  }

  if (!user) {
    return (
      <main className="mx-auto max-w-[820px] px-5 py-16 sm:px-8">
        <div className="rounded-3xl border border-[var(--mc-border)] bg-[var(--mc-surface)] p-10 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--mc-accent)] text-[var(--mc-accent-ink)]">
            <LogIn className="h-6 w-6" />
          </div>
          <h1 className="mt-4 text-xl font-extrabold">登录进入「我的」工作空间</h1>
          <p className="mx-auto mt-2 max-w-md text-xs leading-relaxed text-[var(--mc-ink-muted)]">
            登录后可将收藏夹、制作工坊保存的 Remix 参数草稿及颜色主题偏好云端同步至 FastAPI 后端；具备管理员权限的账号将自动在左侧抽屉显示「后台管理」。
          </p>
          <button
            type="button"
            onClick={() => setLoginModalOpen(true)}
            className="mt-6 cursor-pointer rounded-full bg-[var(--mc-ink)] px-6 py-2.5 text-xs font-bold text-[var(--mc-surface)] hover:opacity-90"
          >
            立即登录 / 注册
          </button>
        </div>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-[1120px] px-5 pb-16 pt-6 sm:px-8">
      {toast && (
        <div className="fixed left-1/2 top-5 z-[60] flex -translate-x-1/2 items-center gap-2 rounded-full bg-[var(--mc-ink)] px-4 py-2 text-xs font-medium text-[var(--mc-surface)] shadow-xl">
          <CheckCircle2 className="h-3.5 w-3.5 text-[var(--mc-accent)]" />
          <span>{toast}</span>
        </div>
      )}

      {/* 个人资料头卡 */}
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-[var(--mc-border)] bg-[var(--mc-surface)] p-6">
        <div className="flex items-center gap-4">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--mc-accent)] text-xl font-black text-[var(--mc-accent-ink)]">
            {user.username[0]?.toUpperCase()}
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-extrabold">{user.username}</h1>
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-mono text-[11px] font-bold ${
                  user.membership_tier === "svip"
                    ? "bg-amber-500/20 text-amber-600"
                    : "bg-[var(--mc-surface-muted)] text-[var(--mc-ink-muted)]"
                }`}
              >
                <Crown className="h-3 w-3" />
                {user.membership_tier === "svip" ? "SVIP 会员" : "免费体验版"}
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-[var(--mc-surface-muted)] px-2.5 py-0.5 font-mono text-[11px] font-bold">
                <Coins className="h-3 w-3 text-amber-500" />
                {user.credits} 积分
              </span>
            </div>
            <p className="mt-0.5 text-xs text-[var(--mc-ink-muted)]">
              {user.email} · 当前主题：{preset.name}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={logout}
          className="cursor-pointer rounded-full border border-[var(--mc-border)] px-4 py-2 text-xs font-medium text-[var(--mc-ink-muted)] hover:border-[var(--mc-ink)] hover:text-[var(--mc-ink)]"
        >
          退出登录
        </button>
      </section>

      {/* Tabs */}
      <div className="mt-6 flex flex-wrap gap-2">
        {[
          { id: "credits", label: `积分流水 (${creditLogs.length})`, icon: Coins },
          { id: "favorites", label: `我的收藏 (${favItems.length})`, icon: Heart },
          { id: "drafts", label: `Remix 草稿 (${drafts.length})`, icon: Bookmark },
          { id: "profile", label: "账号与权限", icon: Shield },
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id as typeof tab)}
              className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold transition ${
                active
                  ? "bg-[var(--mc-accent)] text-[var(--mc-accent-ink)]"
                  : "border border-[var(--mc-border)] bg-[var(--mc-surface)] text-[var(--mc-ink-muted)] hover:text-[var(--mc-ink)]"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {item.label}
            </button>
          );
        })}
      </div>

      {/* Tab 0: 积分收支明细 */}
      {tab === "credits" && (
        <section className="mt-5 overflow-hidden rounded-3xl border border-[var(--mc-border)] bg-[var(--mc-surface)]">
          {creditLogs.length === 0 ? (
            <div className="py-14 text-center text-xs text-[var(--mc-ink-muted)]">
              暂无积分流水记录，去{" "}
              <Link href="/workbench" className="font-semibold text-[var(--mc-ink)] underline">
                工作台
              </Link>{" "}
              体验在线生成吧。
            </div>
          ) : (
            <div className="divide-y divide-[var(--mc-border)] text-xs">
              {creditLogs.map((lg) => (
                <div
                  key={lg.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5"
                >
                  <div>
                    <div className="font-semibold">{lg.reason}</div>
                    <div className="mt-0.5 font-mono text-[10px] text-[var(--mc-ink-muted)]">
                      {new Date(lg.created_at).toLocaleString("zh-CN", {
                        hour12: false,
                      })}{" "}
                      · 操作人：{lg.operator}
                    </div>
                  </div>
                  <div className="text-right font-mono">
                    <div
                      className={`text-sm font-extrabold ${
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

      {/* Tab 1: 收藏 */}
      {tab === "favorites" && (
        <section className="mt-5">
          {favItems.length === 0 ? (
            <div className="rounded-3xl border border-dashed border-[var(--mc-border)] bg-[var(--mc-surface)] py-14 text-center text-xs text-[var(--mc-ink-muted)]">
              还没有云端收藏。去{" "}
              <Link href="/plaza" className="font-semibold text-[var(--mc-ink)] underline">
                动效广场
              </Link>{" "}
              点击卡片右上角心形收藏吧。
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {favItems.map((tpl) => (
                <div
                  key={tpl.slug}
                  className="flex flex-col justify-between rounded-2xl border border-[var(--mc-border)] bg-[var(--mc-surface)] p-4"
                >
                  <div>
                    <div className="text-sm font-bold">{tpl.title}</div>
                    <p className="mt-1 line-clamp-2 text-xs text-[var(--mc-ink-muted)]">
                      {tpl.summary}
                    </p>
                  </div>
                  <div className="mt-4 flex items-center justify-between border-t border-[var(--mc-border)] pt-3">
                    <Link
                      href={`/studio?t=${tpl.slug}`}
                      className="inline-flex items-center gap-1 rounded-full bg-[var(--mc-accent)] px-3 py-1 text-xs font-bold text-[var(--mc-accent-ink)]"
                    >
                      <Sparkles className="h-3 w-3" />
                      去制作
                    </Link>
                    <button
                      type="button"
                      onClick={() => void removeFav(tpl.slug)}
                      className="cursor-pointer text-xs text-[var(--mc-ink-muted)] hover:text-red-600"
                    >
                      取消收藏
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Tab 2: Remix 草稿 */}
      {tab === "drafts" && (
        <section className="mt-5 space-y-3">
          {drafts.length === 0 ? (
            <div className="rounded-3xl border border-dashed border-[var(--mc-border)] bg-[var(--mc-surface)] py-14 text-center text-xs text-[var(--mc-ink-muted)]">
              暂无已保存的 Remix 草稿，可在{" "}
              <Link href="/studio" className="font-semibold text-[var(--mc-ink)] underline">
                制作工坊
              </Link>{" "}
              调参后保存。
            </div>
          ) : (
            drafts.map((d) => (
              <div
                key={d.id}
                className="rounded-2xl border border-[var(--mc-border)] bg-[var(--mc-surface)] p-5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-bold">{d.name}</div>
                    <div className="text-[11px] text-[var(--mc-ink-muted)]">
                      基于模板：{d.template_title} ·{" "}
                      {new Date(d.updated_at).toLocaleString("zh-CN")}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        await navigator.clipboard.writeText(d.generated_prompt);
                        showToast("已复制草稿 Prompt");
                      }}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-[var(--mc-ink)] px-3 py-1.5 text-xs font-semibold text-[var(--mc-surface)]"
                    >
                      <Copy className="h-3 w-3" />
                      复制 Prompt
                    </button>
                    <Link
                      href={`/studio?t=${d.template_slug}`}
                      className="rounded-full border border-[var(--mc-border)] px-3 py-1.5 text-xs font-medium"
                    >
                      继续编辑
                    </Link>
                    <button
                      type="button"
                      onClick={() => void deleteDraft(d.id)}
                      aria-label="删除草稿"
                      className="cursor-pointer rounded-full p-1.5 text-[var(--mc-ink-muted)] hover:bg-red-50 hover:text-red-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                <pre className="mt-3 max-h-36 overflow-auto whitespace-pre-wrap rounded-xl bg-[var(--mc-bg)] p-3 font-mono text-[11px] text-[var(--mc-ink-muted)]">
                  {d.generated_prompt}
                </pre>
              </div>
            ))
          )}
        </section>
      )}

      {/* Tab 3: 账号与权限 */}
      {tab === "profile" && (
        <section className="mt-5 rounded-3xl border border-[var(--mc-border)] bg-[var(--mc-surface)] p-6 text-xs">
          <h2 className="text-sm font-bold">当前账号 RBAC 权限点</h2>
          <div className="mt-3 flex flex-wrap gap-2">
            {user.permissions.length === 0 ? (
              <span className="rounded-full bg-[var(--mc-surface-muted)] px-3 py-1 text-[var(--mc-ink-muted)]">
                普通创作者（无后台管理权限）
              </span>
            ) : (
              user.permissions.map((p) => (
                <span
                  key={p}
                  className="rounded-full bg-[var(--mc-accent)] px-3 py-1 font-mono font-semibold text-[var(--mc-accent-ink)]"
                >
                  {p}
                </span>
              ))
            )}
          </div>
        </section>
      )}
    </main>
  );
}
