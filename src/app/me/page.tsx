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
import { apiFetch } from "@/lib/api-client";
import type {
  CreditLogRecord,
  RemixDraftRecord,
  TemplateRecord,
} from "@/types/template";

export default function MePage() {
  const { user, setLoginModalOpen, logout } = useAuth();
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
    showToast("已移除");
  }

  async function deleteDraft(id: number) {
    await apiFetch(`/me/drafts/${id}`, { method: "DELETE" });
    setDrafts((prev) => prev.filter((d) => d.id !== id));
    showToast("已删除");
  }

  if (!user) {
    return (
      <main className="mx-auto max-w-[600px] px-5 py-20 sm:px-8">
        <div className="mc-card rounded-[24px] p-10 text-center">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--mc-ink)] text-[var(--mc-surface)]">
            <LogIn className="h-5 w-5" />
          </div>
          <h1 className="mt-4 text-lg font-bold">我的空间</h1>
          <button
            type="button"
            onClick={() => setLoginModalOpen(true)}
            className="mt-5 cursor-pointer rounded-full bg-[var(--mc-ink)] px-6 py-2.5 text-xs font-semibold text-[var(--mc-surface)]"
          >
            登录 / 注册
          </button>
        </div>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-[1080px] px-5 pb-16 pt-8 sm:px-8">
      {toast && (
        <div className="fixed left-1/2 top-5 z-[60] flex -translate-x-1/2 items-center gap-2 rounded-full bg-[var(--mc-ink)] px-4 py-2 text-xs font-medium text-[var(--mc-surface)] shadow-xl">
          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
          <span>{toast}</span>
        </div>
      )}

      {/* 极简账号头卡 */}
      <section className="mc-card flex flex-wrap items-center justify-between gap-4 rounded-[24px] p-5">
        <div className="flex items-center gap-3.5">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--mc-ink)] font-mono text-lg font-black text-[var(--mc-surface)]">
            {user.username[0]?.toUpperCase()}
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg font-extrabold">{user.username}</h1>
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-mono text-[11px] font-semibold ${
                  user.membership_tier === "svip"
                    ? "bg-[var(--mc-ink)] text-[var(--mc-surface)]"
                    : "bg-[var(--mc-surface-muted)] text-[var(--mc-ink-muted)]"
                }`}
              >
                <Crown className="h-3 w-3 text-amber-400" />
                {user.membership_tier === "svip" ? "SVIP" : "Free"}
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-[var(--mc-surface-muted)] px-2.5 py-0.5 font-mono text-[11px] font-bold tabular-nums">
                <Coins className="h-3 w-3 text-amber-500" />
                {user.credits}
              </span>
            </div>
            <div className="mt-0.5 font-mono text-[11px] text-[var(--mc-ink-muted)]">
              {user.email}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={logout}
          className="cursor-pointer rounded-full border border-[var(--mc-border)] px-4 py-1.5 text-xs font-medium text-[var(--mc-ink-muted)] hover:text-[var(--mc-ink)]"
        >
          退出
        </button>
      </section>

      {/* Tabs */}
      <div className="mt-6 flex flex-wrap gap-2">
        {[
          { id: "credits", label: `积分 ${creditLogs.length}`, icon: Coins },
          { id: "favorites", label: `收藏 ${favItems.length}`, icon: Heart },
          { id: "drafts", label: `草稿 ${drafts.length}`, icon: Bookmark },
          { id: "profile", label: "权限", icon: Shield },
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id as typeof tab)}
              className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-semibold transition ${
                active
                  ? "bg-[var(--mc-ink)] text-[var(--mc-surface)]"
                  : "mc-card text-[var(--mc-ink-muted)] hover:text-[var(--mc-ink)]"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {item.label}
            </button>
          );
        })}
      </div>

      {/* 积分流水 */}
      {tab === "credits" && (
        <section className="mc-card mt-5 overflow-hidden rounded-[22px]">
          {creditLogs.length === 0 ? (
            <div className="py-12 text-center text-xs text-[var(--mc-ink-muted)]">
              暂无流水
            </div>
          ) : (
            <div className="divide-y divide-[var(--mc-border)]/70 text-xs">
              {creditLogs.map((lg) => (
                <div
                  key={lg.id}
                  className="flex items-center justify-between gap-2 px-5 py-3.5"
                >
                  <div>
                    <div className="font-semibold">{lg.reason}</div>
                    <div className="mt-0.5 font-mono text-[10px] text-[var(--mc-ink-muted)]">
                      {new Date(lg.created_at).toLocaleString("zh-CN", {
                        hour12: false,
                      })}
                    </div>
                  </div>
                  <div className="text-right font-mono tabular-nums">
                    <div
                      className={`text-sm font-bold ${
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

      {/* 收藏 */}
      {tab === "favorites" && (
        <section className="mt-5">
          {favItems.length === 0 ? (
            <div className="mc-card rounded-[22px] py-12 text-center text-xs text-[var(--mc-ink-muted)]">
              暂无收藏
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {favItems.map((tpl, idx) => (
                <div
                  key={tpl.slug}
                  className="mc-card flex flex-col justify-between rounded-[22px] p-4"
                >
                  <div className="flex items-center gap-2">
                    <span className="mc-index-badge">
                      {String(idx + 1).padStart(2, "0")}
                    </span>
                    <span className="truncate text-sm font-bold">
                      {tpl.title}
                    </span>
                  </div>
                  <div className="mt-4 flex items-center justify-between">
                    <Link
                      href={`/studio?t=${tpl.slug}`}
                      className="inline-flex items-center gap-1 rounded-full bg-[var(--mc-ink)] px-3 py-1 text-xs font-semibold text-[var(--mc-surface)]"
                    >
                      <Sparkles className="h-3 w-3" />
                      制作
                    </Link>
                    <button
                      type="button"
                      onClick={() => void removeFav(tpl.slug)}
                      className="cursor-pointer text-xs text-[var(--mc-ink-muted)] hover:text-rose-600"
                    >
                      移除
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* 草稿 */}
      {tab === "drafts" && (
        <section className="mt-5 space-y-3">
          {drafts.length === 0 ? (
            <div className="mc-card rounded-[22px] py-12 text-center text-xs text-[var(--mc-ink-muted)]">
              暂无草稿
            </div>
          ) : (
            drafts.map((d) => (
              <div key={d.id} className="mc-card rounded-[22px] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-sm font-bold">{d.name}</div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        await navigator.clipboard.writeText(d.generated_prompt);
                        showToast("已复制");
                      }}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-[var(--mc-ink)] px-3 py-1.5 text-xs font-semibold text-[var(--mc-surface)]"
                    >
                      <Copy className="h-3 w-3" />
                      复制
                    </button>
                    <Link
                      href={`/studio?t=${d.template_slug}`}
                      className="rounded-full border border-[var(--mc-border)] px-3 py-1.5 text-xs font-medium"
                    >
                      编辑
                    </Link>
                    <button
                      type="button"
                      onClick={() => void deleteDraft(d.id)}
                      aria-label="删除"
                      className="cursor-pointer rounded-full p-1.5 text-[var(--mc-ink-muted)] hover:text-rose-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))
          )}
        </section>
      )}

      {/* 权限 */}
      {tab === "profile" && (
        <section className="mc-card mt-5 rounded-[22px] p-5 text-xs">
          <div className="flex flex-wrap gap-2">
            {user.permissions.length === 0 ? (
              <span className="rounded-full bg-[var(--mc-surface-muted)] px-3 py-1 text-[var(--mc-ink-muted)]">
                user
              </span>
            ) : (
              user.permissions.map((p) => (
                <span key={p} className="mc-index-badge !h-6 !px-2.5">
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
