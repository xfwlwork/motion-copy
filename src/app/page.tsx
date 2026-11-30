"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Compass,
  FileCheck2,
  Film,
  Layers,
  Search,
  SlidersHorizontal,
  Sparkles,
  Star,
} from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { useAuth } from "@/contexts/AuthContext";
import type { TemplateRecord } from "@/types/template";

interface StatsResponse {
  publishedCount: number;
  pendingCount: number;
  totalVariables: number;
  readyMediaCount: number;
  featured: TemplateRecord[];
  recent: TemplateRecord[];
}

export default function HomePage() {
  const router = useRouter();
  const { user, hasPermission, setLoginModalOpen } = useAuth();
  const [stats, setStats] = useState<StatsResponse | null>(null);
  const [quickQuery, setQuickQuery] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<StatsResponse>("/templates/stats")
      .then(setStats)
      .catch((err) =>
        setError(err instanceof Error ? err.message : "连接 FastAPI 后端失败")
      );
  }, []);

  function handleSearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    const q = quickQuery.trim();
    router.push(q ? `/plaza?q=${encodeURIComponent(q)}` : "/plaza");
  }

  return (
    <main className="mx-auto max-w-[1180px] px-5 py-8 sm:px-8">
      {/* 欢迎工作台头部 */}
      <section className="rounded-3xl border border-[var(--mc-border)] bg-[var(--mc-surface)] p-6 sm:p-8">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-3">
            <div className="inline-flex items-center gap-2 rounded-full bg-[var(--mc-surface-muted)] px-3 py-1 text-[11px] font-medium text-[var(--mc-ink-muted)]">
              <span className="h-2 w-2 rounded-full bg-[var(--mc-accent)]" />
              MotionCopy 工作台 · FastAPI 驱动
            </div>
            <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl">
              找参考，进工坊，
              <span className="lime-highlight">直接 Remix 出片</span>
            </h1>
            <p className="max-w-xl text-sm leading-relaxed text-[var(--mc-ink-muted)]">
              自动采集 GitHub 上的 HyperFrames / Remotion 开源动效并拆解可调参数。逛广场选灵感，点进「制作」实时调参生成成品 Prompt。
            </p>
          </div>

          <div className="w-full max-w-md space-y-3">
            <form onSubmit={handleSearchSubmit} className="relative">
              <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--mc-ink-muted)]" />
              <input
                type="text"
                value={quickQuery}
                onChange={(e) => setQuickQuery(e.target.value)}
                placeholder="搜动效关键词（立体书 / TikTok / 字幕 / 3D）…"
                className="w-full rounded-full border border-[var(--mc-border)] bg-[var(--mc-bg)] py-3 pl-11 pr-24 text-xs text-[var(--mc-ink)] placeholder:text-[var(--mc-ink-muted)] focus:border-[var(--mc-ink)] focus:outline-none"
              />
              <button
                type="submit"
                className="absolute right-1.5 top-1/2 -translate-y-1/2 cursor-pointer rounded-full bg-[var(--mc-accent)] px-4 py-1.5 text-xs font-bold text-[var(--mc-accent-ink)]"
              >
                去广场找
              </button>
            </form>

            <div className="flex flex-wrap gap-2">
              <Link
                href="/studio"
                className="inline-flex items-center gap-1.5 rounded-full bg-[var(--mc-ink)] px-4 py-2 text-xs font-semibold text-[var(--mc-surface)] transition hover:opacity-90"
              >
                <Sparkles className="h-3.5 w-3.5" />
                打开制作工坊
              </Link>
              <Link
                href="/plaza"
                className="inline-flex items-center gap-1.5 rounded-full border border-[var(--mc-border)] bg-[var(--mc-bg)] px-4 py-2 text-xs font-semibold text-[var(--mc-ink)] transition hover:border-[var(--mc-ink)]"
              >
                <Compass className="h-3.5 w-3.5" />
                浏览全部广场
              </Link>
              {!user && (
                <button
                  type="button"
                  onClick={() => setLoginModalOpen(true)}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[var(--mc-border)] px-4 py-2 text-xs font-medium text-[var(--mc-ink-muted)] hover:text-[var(--mc-ink)]"
                >
                  登录解锁个人草稿 / 后台
                </button>
              )}
            </div>
          </div>
        </div>
      </section>

      {error && (
        <div className="mt-5 rounded-2xl border border-red-300 bg-red-50 px-4 py-3 text-xs text-red-700">
          后端 API 提示：{error}（请确认 Python FastAPI 服务已运行在 127.0.0.1:8000）
        </div>
      )}

      {/* 核心数据指标卡片 */}
      <section className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-[var(--mc-border)] bg-[var(--mc-surface)] p-5">
          <div className="flex items-center justify-between text-xs text-[var(--mc-ink-muted)]">
            <span>已上架开源模板</span>
            <Layers className="h-4 w-4" />
          </div>
          <div className="mt-2 font-mono text-3xl font-extrabold tabular-nums">
            {stats?.publishedCount ?? "—"}
          </div>
        </div>

        <div className="rounded-2xl border border-[var(--mc-border)] bg-[var(--mc-surface)] p-5">
          <div className="flex items-center justify-between text-xs text-[var(--mc-ink-muted)]">
            <span>已抽离可调参数</span>
            <SlidersHorizontal className="h-4 w-4" />
          </div>
          <div className="mt-2 font-mono text-3xl font-extrabold tabular-nums">
            {stats?.totalVariables ?? "—"}
          </div>
        </div>

        <div className="rounded-2xl border border-[var(--mc-border)] bg-[var(--mc-surface)] p-5">
          <div className="flex items-center justify-between text-xs text-[var(--mc-ink-muted)]">
            <span>自带视频 / 实拍预览</span>
            <Film className="h-4 w-4" />
          </div>
          <div className="mt-2 font-mono text-3xl font-extrabold tabular-nums">
            {stats?.readyMediaCount ?? "—"}
          </div>
        </div>

        <div className="rounded-2xl border border-[var(--mc-border)] bg-[var(--mc-surface)] p-5">
          <div className="flex items-center justify-between text-xs text-[var(--mc-ink-muted)]">
            <span>待审核入库队列</span>
            <FileCheck2 className="h-4 w-4" />
          </div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="font-mono text-3xl font-extrabold tabular-nums">
              {stats?.pendingCount ?? 0}
            </span>
            {hasPermission("templates:review") && (
              <Link
                href="/admin/templates"
                className="text-xs font-semibold underline decoration-[var(--mc-accent)] decoration-2"
              >
                去审核 →
              </Link>
            )}
          </div>
        </div>
      </section>

      {/* 精选推荐模板 */}
      <section className="mt-8">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-bold">精选推荐模板</h2>
            <p className="text-xs text-[var(--mc-ink-muted)]">
              由后台置顶推荐的高质量开源动效，点击直接进入制作工坊调参
            </p>
          </div>
          <Link
            href="/plaza"
            className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--mc-ink)] hover:underline"
          >
            查看全部广场
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {(stats?.featured ?? []).map((tpl) => {
            const mediaSrc = tpl.media.localPath || tpl.media.sourceUrl;
            const hasMedia = tpl.media.status === "ready" && Boolean(mediaSrc);
            return (
              <div
                key={tpl.slug}
                className="flex flex-col justify-between overflow-hidden rounded-2xl border border-[var(--mc-border)] bg-[var(--mc-surface)] transition hover:border-[var(--mc-ink)]"
              >
                <Link
                  href={`/studio?t=${tpl.slug}`}
                  className="block aspect-video w-full overflow-hidden bg-[var(--mc-surface-muted)]"
                >
                  {hasMedia && tpl.media.kind === "video" ? (
                    <video
                      src={mediaSrc}
                      muted
                      loop
                      playsInline
                      preload="metadata"
                      className="h-full w-full object-cover"
                    />
                  ) : hasMedia ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={mediaSrc}
                      alt={tpl.title}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full flex-col justify-between p-4">
                      <span className="w-fit rounded-full bg-[var(--mc-accent)] px-2 py-0.5 font-mono text-[10px] font-bold text-[var(--mc-accent-ink)]">
                        {tpl.framework}
                      </span>
                      <div className="line-clamp-2 text-sm font-bold">
                        {tpl.title}
                      </div>
                    </div>
                  )}
                </Link>

                <div className="flex flex-1 flex-col justify-between p-4">
                  <div>
                    <div className="line-clamp-1 text-sm font-bold">
                      {tpl.title}
                    </div>
                    <p className="mt-1 line-clamp-2 text-xs text-[var(--mc-ink-muted)]">
                      {tpl.summary}
                    </p>
                  </div>

                  <div className="mt-4 flex items-center justify-between border-t border-[var(--mc-border)] pt-3 text-[11px]">
                    <span className="inline-flex items-center gap-1 font-mono text-[var(--mc-ink-muted)]">
                      <Star className="h-3 w-3" />
                      {tpl.stars} · {tpl.variables.length} 参数
                    </span>
                    <Link
                      href={`/studio?t=${tpl.slug}`}
                      className="inline-flex items-center gap-1 rounded-full bg-[var(--mc-accent)] px-2.5 py-0.5 font-bold text-[var(--mc-accent-ink)]"
                    >
                      去制作
                    </Link>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* 最近采集上架动态 */}
      <section className="mt-8 rounded-3xl border border-[var(--mc-border)] bg-[var(--mc-surface)] p-6">
        <h2 className="text-base font-bold">近期采集与上架动态</h2>
        <div className="mt-4 divide-y divide-[var(--mc-border)]">
          {(stats?.recent ?? []).map((tpl) => (
            <div
              key={tpl.slug}
              className="flex flex-wrap items-center justify-between gap-3 py-3 text-xs"
            >
              <div className="min-w-0">
                <Link
                  href={`/plaza?t=${tpl.slug}`}
                  className="font-semibold hover:underline"
                >
                  {tpl.title}
                </Link>
                <span className="ml-2 font-mono text-[11px] text-[var(--mc-ink-muted)]">
                  {tpl.repoFullName}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="rounded-full bg-[var(--mc-surface-muted)] px-2.5 py-0.5 font-mono text-[10px]">
                  {tpl.framework}
                </span>
                <Link
                  href={`/studio?t=${tpl.slug}`}
                  className="rounded-full border border-[var(--mc-border)] px-3 py-1 text-[11px] font-semibold hover:border-[var(--mc-ink)]"
                >
                  制作 Remix
                </Link>
              </div>
            </div>
          ))}
        </div>
      </section>
    </main>
  );
}
