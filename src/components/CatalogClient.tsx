"use client";

import { useMemo, useState } from "react";
import {
  ArrowRight,
  GitBranch,
  Loader2,
  Plus,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import type { TemplateRecord } from "@/types/template";
import { TemplateCard } from "./TemplateCard";

interface CatalogClientProps {
  initialTemplates: TemplateRecord[];
  updatedAt: string;
}

const FRAMEWORK_FILTERS = [
  { id: "all", label: "全部框架" },
  { id: "hyperframes", label: "HyperFrames" },
  { id: "remotion", label: "Remotion" },
  { id: "motion-canvas", label: "Motion Canvas" },
  { id: "web-animation", label: "Web Motion" },
];

export function CatalogClient({
  initialTemplates,
  updatedAt,
}: CatalogClientProps) {
  const [templates, setTemplates] = useState<TemplateRecord[]>(initialTemplates);
  const [query, setQuery] = useState("");
  const [framework, setFramework] = useState("all");
  const [onlyWithMedia, setOnlyWithMedia] = useState(false);

  // 在线收录弹窗状态
  const [modalOpen, setModalOpen] = useState(false);
  const [repoInput, setRepoInput] = useState("");
  const [ingesting, setIngesting] = useState(false);
  const [ingestError, setIngestError] = useState<string | null>(null);
  const [ingestSuccess, setIngestSuccess] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return templates.filter((item) => {
      if (framework !== "all" && item.framework !== framework) return false;
      if (onlyWithMedia && item.media.status === "pending_render") return false;
      if (!q) return true;
      const haystack = [
        item.title,
        item.originalName,
        item.repoFullName,
        item.summary,
        item.creativeIntent ?? "",
        ...item.categories,
        ...item.styleTags,
        ...item.techStack,
        ...item.variables.map((v) => `${v.id} ${v.label}`),
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [templates, query, framework, onlyWithMedia]);

  const stats = useMemo(() => {
    const readyMedia = templates.filter((t) => t.media.status !== "pending_render").length;
    const totalVars = templates.reduce((acc, t) => acc + t.variables.length, 0);
    return { total: templates.length, readyMedia, totalVars };
  }, [templates]);

  async function handleIngestSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!repoInput.trim()) return;
    setIngesting(true);
    setIngestError(null);
    setIngestSuccess(null);

    try {
      const res = await fetch("/api/ingest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ repoUrl: repoInput.trim() }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        template?: TemplateRecord;
        error?: string;
      };
      if (!res.ok || !data.template) {
        throw new Error(data.error || "收录失败，请检查仓库地址是否为公开项目");
      }

      const incoming = data.template;
      setTemplates((prev) => [
        incoming,
        ...prev.filter((item) => item.slug !== incoming.slug),
      ]);
      setIngestSuccess(
        `已成功抽取「${incoming.title}」（框架：${incoming.framework}，参数：${incoming.variables.length} 项）`
      );
      setRepoInput("");
    } catch (err) {
      setIngestError(err instanceof Error ? err.message : "请求失败");
    } finally {
      setIngesting(false);
    }
  }

  return (
    <div className="mx-auto max-w-7xl px-4 pb-20 pt-6 sm:px-6 lg:px-8">
      {/* 顶部导航 */}
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-800/80 pb-5">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-amber-400/40 bg-amber-400/15 text-amber-300">
            <Sparkles className="h-4 w-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-lg font-bold tracking-tight text-zinc-100">
                MotionCopy
              </h1>
              <span className="rounded-full border border-zinc-700 bg-zinc-900 px-2 py-0.5 font-mono text-[10px] text-zinc-400">
                MVP v0.1
              </span>
            </div>
            <p className="text-xs text-zinc-400">
              GitHub 开源 Vibe Motion 动效模板自动采集与结构化索引库
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <span className="hidden items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-1.5 font-mono text-[11px] text-zinc-400 md:inline-flex">
            <GitBranch className="h-3.5 w-3.5 text-zinc-500" />
            最近同步：{new Date(updatedAt).toLocaleString("zh-CN", { hour12: false })}
          </span>
          <button
            type="button"
            onClick={() => {
              setModalOpen(true);
              setIngestError(null);
              setIngestSuccess(null);
            }}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-amber-400 px-3.5 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-amber-300"
          >
            <Plus className="h-4 w-4" />
            收录 GitHub 仓库
          </button>
        </div>
      </header>

      {/* 核心价值对比横幅 */}
      <section className="mt-7 grid gap-4 rounded-2xl border border-zinc-800/80 bg-zinc-950/70 p-5 lg:grid-cols-12 lg:items-center">
        <div className="space-y-2 lg:col-span-7">
          <h2 className="text-xl font-bold tracking-tight text-zinc-100 sm:text-2xl">
            跳过「AI 从零复刻」，直接拿开源动效模板 Remix
          </h2>
          <div className="flex flex-col gap-1.5 text-xs sm:text-sm">
            <div className="flex flex-wrap items-center gap-2 text-zinc-500 line-through decoration-zinc-600">
              <span>传统 Vibe Motion：找参考</span>
              <ArrowRight className="h-3.5 w-3.5" />
              <span>AI 从零代码复刻（易翻车/费 Token）</span>
              <ArrowRight className="h-3.5 w-3.5" />
              <span>Remix 内容</span>
            </div>
            <div className="flex flex-wrap items-center gap-2 font-medium text-amber-300">
              <span>MotionCopy 工作流：找参考</span>
              <ArrowRight className="h-3.5 w-3.5" />
              <span className="rounded-md bg-amber-400/15 px-2 py-0.5">
                复制结构化模板 + 参数 + Remix Prompt
              </span>
              <ArrowRight className="h-3.5 w-3.5" />
              <span>直接替换内容出片</span>
            </div>
          </div>
        </div>

        {/* 数据统计 */}
        <div className="grid grid-cols-3 gap-2.5 lg:col-span-5">
          <div className="rounded-xl border border-zinc-800/90 bg-zinc-900/50 p-3 text-center">
            <div className="font-mono text-xl font-bold text-zinc-100">
              {stats.total}
            </div>
            <div className="mt-0.5 text-[11px] text-zinc-400">已收录模板</div>
          </div>
          <div className="rounded-xl border border-zinc-800/90 bg-zinc-900/50 p-3 text-center">
            <div className="font-mono text-xl font-bold text-emerald-300">
              {stats.readyMedia}
            </div>
            <div className="mt-0.5 text-[11px] text-zinc-400">含现成预览</div>
          </div>
          <div className="rounded-xl border border-zinc-800/90 bg-zinc-900/50 p-3 text-center">
            <div className="font-mono text-xl font-bold text-amber-300">
              {stats.totalVars}
            </div>
            <div className="mt-0.5 text-[11px] text-zinc-400">可调参数项</div>
          </div>
        </div>
      </section>

      {/* 搜索与筛选工具栏 */}
      <section className="mt-6 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="relative flex-1 md:max-w-md">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索标题、场景、参数名（如 立体书 / tiktok / fps / caption）..."
            className="w-full rounded-xl border border-zinc-800 bg-zinc-950 py-2.5 pl-10 pr-4 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-amber-400/60 focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {FRAMEWORK_FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFramework(f.id)}
              className={`cursor-pointer rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                framework === f.id
                  ? "border-amber-400/60 bg-amber-400/15 text-amber-200"
                  : "border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
              }`}
            >
              {f.label}
            </button>
          ))}

          <label className="ml-1 inline-flex cursor-pointer items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-1.5 text-xs text-zinc-300">
            <input
              type="checkbox"
              checked={onlyWithMedia}
              onChange={(e) => setOnlyWithMedia(e.target.checked)}
              className="accent-amber-400"
            />
            仅看含预览画面
          </label>
        </div>
      </section>

      {/* 模板画廊网格 */}
      {filtered.length === 0 ? (
        <div className="mt-10 rounded-2xl border border-dashed border-zinc-800 bg-zinc-950/50 py-16 text-center">
          <p className="text-sm text-zinc-400">
            没有匹配当前筛选条件的开源动效模板。
          </p>
          <button
            type="button"
            onClick={() => {
              setQuery("");
              setFramework("all");
              setOnlyWithMedia(false);
            }}
            className="mt-3 cursor-pointer text-xs font-medium text-amber-300 hover:underline"
          >
            重置筛选条件
          </button>
        </div>
      ) : (
        <section className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((template) => (
            <TemplateCard key={template.slug} template={template} />
          ))}
        </section>
      )}

      {/* 在线即时收录 GitHub 仓库弹窗 */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-2xl border border-zinc-800 bg-zinc-950 p-6 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-zinc-100">
                即时抽取并收录 GitHub 动效仓库
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="cursor-pointer rounded-lg p-1 text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">
              输入任意公开的 HyperFrames / Remotion / Three.js 动效仓库链接，系统将自动读取
              <code className="mx-1 rounded bg-zinc-900 px-1 py-0.5 text-zinc-300">
                hyperframes.json / index.html / BRIEF.md / Root.tsx
              </code>
              ，抽离结构化参数、采集预览媒体并生成 AI Remix Prompt。
            </p>

            <form onSubmit={handleIngestSubmit} className="mt-4 space-y-3">
              <input
                type="text"
                value={repoInput}
                onChange={(e) => setRepoInput(e.target.value)}
                placeholder="https://github.com/nolangz/popup-book-constraints"
                className="w-full rounded-xl border border-zinc-700 bg-zinc-900 px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-amber-400 focus:outline-none"
                disabled={ingesting}
              />

              {ingestError && (
                <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300">
                  {ingestError}
                </div>
              )}
              {ingestSuccess && (
                <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-300">
                  {ingestSuccess}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="cursor-pointer rounded-xl border border-zinc-800 px-4 py-2 text-xs text-zinc-300 hover:bg-zinc-900"
                >
                  关闭
                </button>
                <button
                  type="submit"
                  disabled={ingesting || !repoInput.trim()}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-amber-400 px-4 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {ingesting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  {ingesting ? "正在抽取结构与媒体..." : "立即抽取入库"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
