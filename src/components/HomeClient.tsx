"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowUpRight, Play, Search } from "lucide-react";
import { cachedApiFetch } from "@/lib/api-client";
import { PresetStagePreview } from "@/components/PresetStagePreview";
import type {
  TemplateRecord,
  WorkbenchTemplatePreset,
} from "@/types/template";

export interface HomeStatsResponse {
  publishedCount: number;
  pendingCount: number;
  totalVariables: number;
  readyMediaCount: number;
  featured: TemplateRecord[];
  recent: TemplateRecord[];
}

interface HomeClientProps {
  initialStats: HomeStatsResponse | null;
  initialPresets: WorkbenchTemplatePreset[];
}

function FeaturedTemplateCard({
  tpl,
  code,
}: {
  tpl: TemplateRecord;
  code: string;
}) {
  const [hovered, setHovered] = useState(false);
  const mediaSrc = tpl.media.localPath || tpl.media.sourceUrl;
  const hasMedia = tpl.media.status === "ready" && Boolean(mediaSrc);

  return (
    <Link
      href={`/studio?t=${tpl.slug}`}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      className="mc-card mc-card-hover group block rounded-[22px] p-3"
    >
      <div className="relative aspect-[16/10] w-full overflow-hidden rounded-[16px] bg-[#0F1115]">
        {hasMedia && tpl.media.kind === "video" ? (
          hovered ? (
            <video
              src={mediaSrc}
              autoPlay
              muted
              loop
              playsInline
              preload="none"
              className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]"
            />
          ) : (
            <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 bg-gradient-to-br from-[#141923] to-[#0B0E14] text-white/85">
              <span className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10">
                <Play className="h-4 w-4 translate-x-[1px] fill-current" />
              </span>
              <span className="font-mono text-[10px] tracking-wider text-white/60">
                {tpl.framework} · 悬停播放
              </span>
            </div>
          )
        ) : hasMedia ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={mediaSrc}
            alt={tpl.title}
            loading="lazy"
            decoding="async"
            className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]"
          />
        ) : (
          <div className="flex h-full items-center justify-center bg-[var(--mc-surface-muted)] px-4 text-center font-mono text-xs font-bold text-[var(--mc-ink)]">
            {tpl.framework}
          </div>
        )}
      </div>

      <div className="mt-3 flex items-center gap-2 px-1">
        <span className="mc-index-badge shrink-0">{code}</span>
        <span className="truncate text-[13px] font-bold">{tpl.title}</span>
      </div>
      <div className="mt-1 px-1 text-[11px] text-[var(--mc-ink-muted)]">
        {tpl.categories[0] ?? tpl.framework} · {tpl.variables.length} 参数
      </div>
    </Link>
  );
}

export function HomeClient({ initialStats, initialPresets }: HomeClientProps) {
  const router = useRouter();
  const [stats, setStats] = useState<HomeStatsResponse | null>(initialStats);
  const [presets, setPresets] =
    useState<WorkbenchTemplatePreset[]>(initialPresets);
  const [quickQuery, setQuickQuery] = useState("");

  useEffect(() => {
    const ctrl = new AbortController();
    if (!initialStats) {
      cachedApiFetch<HomeStatsResponse>("/templates/stats", 60_000, {
        signal: ctrl.signal,
      })
        .then(setStats)
        .catch(() => {});
    }
    if (initialPresets.length === 0) {
      cachedApiFetch<{ templates: WorkbenchTemplatePreset[] }>(
        "/workbench/presets",
        300_000,
        { signal: ctrl.signal }
      )
        .then((res) => setPresets(res.templates))
        .catch(() => {});
    }
    return () => ctrl.abort();
  }, [initialStats, initialPresets.length]);

  function handleSearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    const q = quickQuery.trim();
    router.push(q ? `/plaza?q=${encodeURIComponent(q)}` : "/plaza");
  }

  const totalCount = (stats?.publishedCount ?? 0) + presets.length;

  return (
    <main className="mx-auto max-w-[1160px] px-5 pb-16 pt-8 sm:px-8">
      {/* 参考图同款极简大数字页头 */}
      <header className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex items-end gap-3.5">
          <span className="font-mono text-5xl font-black leading-none tracking-tighter tabular-nums sm:text-6xl">
            {String(totalCount || 16).padStart(2, "0")}
          </span>
          <div className="pb-1">
            <div className="font-mono text-[10px] font-semibold uppercase tracking-widest text-[var(--mc-ink-muted)]">
              UI MOTION
            </div>
            <h1 className="text-2xl font-extrabold leading-tight tracking-tight sm:text-3xl">
              在线动效标本库
            </h1>
          </div>
        </div>

        <form onSubmit={handleSearchSubmit} className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--mc-ink-muted)]" />
          <input
            type="text"
            value={quickQuery}
            onChange={(e) => setQuickQuery(e.target.value)}
            placeholder="搜索动效…"
            className="mc-card w-full rounded-full py-2.5 pl-10 pr-4 text-xs text-[var(--mc-ink)] placeholder:text-[var(--mc-ink-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--mc-ink)]"
          />
        </form>
      </header>

      {/* 在线标准动效（直达工作台） */}
      {presets.length > 0 && (
        <section className="mt-8">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--mc-ink-muted)]">
              在线生成 · 工作台
            </h2>
            <Link
              href="/workbench"
              className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--mc-ink)] hover:opacity-70"
            >
              进入工作台
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          <div className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {presets.map((tpl, idx) => (
              <Link
                key={tpl.id}
                href={`/workbench?tpl=${tpl.id}`}
                className="mc-card mc-card-hover group block rounded-[22px] p-3"
              >
                <PresetStagePreview
                  templateId={tpl.id}
                  accentColor={tpl.defaultAccent}
                />
                <div className="mt-3 flex items-center gap-2 px-1">
                  <span className="mc-index-badge">
                    {String(idx + 1).padStart(2, "0")}
                  </span>
                  <span className="truncate text-[14px] font-bold">
                    {tpl.name}
                  </span>
                </div>
                <div className="mt-1 px-1 text-[11px] text-[var(--mc-ink-muted)]">
                  {tpl.category} · {tpl.aspectRatio}
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* 开源模板精选（4 列 Bento 标本矩阵） */}
      <section className="mt-10">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--mc-ink-muted)]">
            精选模板 · 广场
          </h2>
          <Link
            href="/plaza"
            className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--mc-ink)] hover:opacity-70"
          >
            全部 ({stats?.publishedCount ?? 0})
            <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        <div className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {(stats?.featured ?? []).map((tpl, idx) => (
            <FeaturedTemplateCard
              key={tpl.slug}
              tpl={tpl}
              code={String(presets.length + idx + 1).padStart(2, "0")}
            />
          ))}
        </div>
      </section>
    </main>
  );
}
