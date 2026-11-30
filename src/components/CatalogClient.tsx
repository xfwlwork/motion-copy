"use client";

import { useMemo, useState } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  GitBranch,
  LayoutGrid,
  Loader2,
  Plus,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import { MOTION_CATEGORIES, type TemplateRecord } from "@/types/template";
import { TemplateCard } from "./TemplateCard";
import { HeroFlowDiagram } from "./HeroFlowDiagram";

interface CatalogClientProps {
  initialTemplates: TemplateRecord[];
  updatedAt: string;
}

type DurationFilter = "all" | "short" | "long";
type SortOption = "recommended" | "stars" | "variables" | "latest";

const FRAMEWORK_OPTIONS = [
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
  const [category, setCategory] = useState<string>("全部");
  const [durationFilter, setDurationFilter] = useState<DurationFilter>("all");
  const [framework, setFramework] = useState<string>("all");
  const [sortBy, setSortBy] = useState<SortOption>("recommended");

  // 弹窗与提示状态
  const [ingestModalOpen, setIngestModalOpen] = useState(false);
  const [guideModalOpen, setGuideModalOpen] = useState(false);
  const [repoInput, setRepoInput] = useState("");
  const [ingesting, setIngesting] = useState(false);
  const [ingestError, setIngestError] = useState<string | null>(null);
  const [ingestSuccess, setIngestSuccess] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  function showToast(message: string) {
    setToast(message);
    setTimeout(() => {
      setToast((current) => (current === message ? null : current));
    }, 2400);
  }

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = templates.filter((item) => {
      if (category !== "全部" && !item.categories.includes(category)) {
        return false;
      }
      if (framework !== "all" && item.framework !== framework) {
        return false;
      }
      if (durationFilter === "long") {
        if (!item.durationSec || item.durationSec < 30) return false;
      } else if (durationFilter === "short") {
        if (item.durationSec && item.durationSec >= 30) return false;
      }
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

    if (sortBy === "stars") {
      return [...list].sort((a, b) => b.stars - a.stars);
    }
    if (sortBy === "variables") {
      return [...list].sort((a, b) => b.variables.length - a.variables.length);
    }
    if (sortBy === "latest") {
      return [...list].sort(
        (a, b) =>
          new Date(b.repoUpdatedAt).getTime() - new Date(a.repoUpdatedAt).getTime()
      );
    }
    return list;
  }, [templates, query, category, framework, durationFilter, sortBy]);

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
        `已成功抽取「${incoming.title}」（${incoming.framework} · ${incoming.variables.length} 项参数）`
      );
      setRepoInput("");
      showToast(`已收录新模板：${incoming.title}`);
    } catch (err) {
      setIngestError(err instanceof Error ? err.message : "请求失败");
    } finally {
      setIngesting(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#F7F5F0] text-[#181818]">
      {/* 全局轻提示 Toast */}
      {toast && (
        <div className="fixed left-1/2 top-5 z-50 flex -translate-x-1/2 items-center gap-2 rounded-full bg-[#181818] px-4 py-2 text-xs font-medium text-white shadow-xl">
          <CheckCircle2 className="h-3.5 w-3.5 text-[#C5F038]" />
          <span>{toast}</span>
        </div>
      )}

      {/* 顶部导航 Header (72px) */}
      <header className="sticky top-0 z-30 border-b border-[#E8E4DB] bg-[#F7F5F0]/90 backdrop-blur-md">
        <div className="mx-auto flex h-[72px] max-w-[1160px] items-center justify-between px-5 sm:px-8">
          <div className="flex items-center gap-6">
            {/* 品牌 Logo */}
            <a href="#top" className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#181818] text-sm font-black tracking-tighter text-[#C5F038]">
                M
              </span>
              <span className="text-lg font-bold tracking-tight text-[#181818]">
                motion<span className="font-normal text-[#6B6860]">copy</span>
              </span>
            </a>

            {/* 胶囊导航 */}
            <nav className="hidden items-center gap-1.5 sm:flex">
              <a
                href="#plaza"
                className="inline-flex items-center gap-1.5 rounded-full bg-[#C5F038] px-3.5 py-1.5 text-xs font-semibold text-[#181818]"
              >
                <LayoutGrid className="h-3.5 w-3.5" />
                动效广场
              </a>
              <button
                type="button"
                onClick={() => setGuideModalOpen(true)}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium text-[#5E5B53] transition hover:bg-[#EAE6DC] hover:text-[#181818]"
              >
                <GitBranch className="h-3.5 w-3.5" />
                自动采集规则
              </button>
            </nav>
          </div>

          {/* 右侧主按钮 */}
          <button
            type="button"
            onClick={() => {
              setIngestModalOpen(true);
              setIngestError(null);
              setIngestSuccess(null);
            }}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[#181818] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#2c2c2c]"
          >
            <Plus className="h-3.5 w-3.5 text-[#C5F038]" />
            收录 GitHub 模板
          </button>
        </div>
      </header>

      <main id="top" className="mx-auto max-w-[1160px] px-5 pb-20 sm:px-8">
        {/* Hero 双栏区域 */}
        <section className="grid items-center gap-10 border-b border-[#E5E1D8] py-10 lg:grid-cols-12 lg:py-14">
          {/* 左栏：价值主张 + 流程对比卡 + CTA */}
          <div className="space-y-5 lg:col-span-6">
            <h1 className="text-4xl font-extrabold leading-[1.15] tracking-tight text-[#181818] sm:text-[46px]">
              一人开源，
              <br />
              <span className="lime-highlight">万人直接 Remix</span>
            </h1>

            <p className="max-w-lg text-sm leading-relaxed text-[#5E5B53] sm:text-[15px]">
              定时自动采集 GitHub 开源 Vibe Motion 模板并抽离结构化参数，免登录、零门槛直接复用代码成片。
            </p>

            {/* 流程对比卡 */}
            <div className="max-w-[460px] overflow-hidden rounded-2xl border border-[#E5E1D8] bg-white shadow-[0_6px_24px_-16px_rgba(24,24,24,0.18)]">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 border-b border-[#F0ECE4] bg-[#FBF9F5] px-4 py-2.5 text-xs text-[#8A857B]">
                <span className="w-[106px] shrink-0 font-medium">
                  传统 vibe motion
                </span>
                <span>找参考</span>
                <ArrowRight className="h-3 w-3" />
                <span className="text-[#9E4738] line-through decoration-[#C9523F] decoration-2">
                  AI 代码复刻
                </span>
                <ArrowRight className="h-3 w-3" />
                <span>remix 内容</span>
              </div>
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 bg-white px-4 py-3 text-xs font-semibold text-[#181818]">
                <span className="w-[106px] shrink-0">MotionCopy</span>
                <span>找参考</span>
                <ArrowRight className="h-3 w-3 text-[#6B6860]" />
                <span className="rounded bg-[#C5F038]/55 px-1.5 py-0.5">
                  直接拿开源模板 + 参数
                </span>
                <ArrowRight className="h-3 w-3 text-[#6B6860]" />
                <span>remix 内容</span>
              </div>
            </div>

            {/* 关键卖点强调 */}
            <div className="flex flex-wrap items-baseline gap-2 pt-1 text-sm text-[#4A4741]">
              <span>免登录直达源码 · 省去重复复刻</span>
              <span className="lime-highlight font-mono text-2xl font-extrabold text-[#181818]">
                95%
              </span>
              <span>Token 消耗</span>
            </div>

            {/* 双 CTA */}
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <div className="relative inline-block">
                <span className="pointer-events-none absolute -right-2 -top-2.5 rounded-full border border-[#181818]/10 bg-[#C5F038] px-2 py-0.5 text-[10px] font-bold text-[#181818]">
                  免登录
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setIngestModalOpen(true);
                    setIngestError(null);
                    setIngestSuccess(null);
                  }}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[#181818] px-5 py-2.5 text-xs font-semibold text-white transition hover:bg-[#2E2E2E]"
                >
                  收录开源动效仓库
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </button>
              </div>

              <button
                type="button"
                onClick={() => setGuideModalOpen(true)}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[#D8D3C8] bg-white px-5 py-2.5 text-xs font-semibold text-[#181818] transition hover:border-[#181818]"
              >
                查看自动采集原理
              </button>
            </div>
          </div>

          {/* 右栏：可播放/可拖拽动效流程图 */}
          <div className="lg:col-span-6">
            <HeroFlowDiagram />
          </div>
        </section>

        {/* 探索动效广场头部 + 搜索 */}
        <section id="plaza" className="pt-9">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2.5">
              <h2 className="text-2xl font-bold tracking-tight text-[#181818]">
                探索动效广场
              </h2>
              <span className="tabular-nums rounded-full bg-[#EAE6DC] px-2.5 py-0.5 font-mono text-xs font-semibold text-[#5E5B53]">
                {filtered.length}
              </span>
            </div>

            <div className="relative w-full sm:w-80">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8C877C]" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="搜索动效标题、场景或参数…"
                className="w-full rounded-full border border-[#DFDAD0] bg-white py-2 pl-10 pr-4 text-xs text-[#181818] placeholder:text-[#969186] focus:border-[#181818] focus:outline-none"
              />
            </div>
          </div>

          {/* 5 大场景分类 + 时长 + 框架 + 排序 */}
          <div className="mt-5 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-1.5">
              {["全部", ...MOTION_CATEGORIES].map((cat) => {
                const active = category === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategory(cat)}
                    className={`cursor-pointer rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
                      active
                        ? "bg-[#C5F038] font-semibold text-[#181818]"
                        : "bg-transparent text-[#5E5B53] hover:bg-[#EAE6DC] hover:text-[#181818]"
                    }`}
                  >
                    {cat}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {/* 时长切换组 */}
              <div className="inline-flex rounded-full border border-[#DFDAD0] bg-white p-0.5 text-xs">
                {[
                  { id: "all", label: "不限时长" },
                  { id: "long", label: "超过 30 秒" },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setDurationFilter(opt.id as DurationFilter)}
                    className={`cursor-pointer rounded-full px-3 py-1 font-medium transition ${
                      durationFilter === opt.id
                        ? "bg-[#181818] text-white"
                        : "text-[#6B6860] hover:text-[#181818]"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {/* 框架次级筛选 */}
              <select
                value={framework}
                onChange={(e) => setFramework(e.target.value)}
                aria-label="按技术框架筛选"
                className="cursor-pointer rounded-full border border-[#DFDAD0] bg-white px-3 py-1.5 text-xs font-medium text-[#181818] focus:border-[#181818] focus:outline-none"
              >
                {FRAMEWORK_OPTIONS.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.label}
                  </option>
                ))}
              </select>

              {/* 排序下拉 */}
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortOption)}
                aria-label="排序方式"
                className="cursor-pointer rounded-full border border-[#DFDAD0] bg-white px-3 py-1.5 text-xs font-medium text-[#181818] focus:border-[#181818] focus:outline-none"
              >
                <option value="recommended">默认推荐</option>
                <option value="stars">Star 最多</option>
                <option value="variables">可调参数最全</option>
                <option value="latest">最近更新</option>
              </select>
            </div>
          </div>

          <p className="mt-2.5 text-xs text-[#8C877C]">
            从文字排版、信息图解到场景叙事，按视觉类型直接找开源代码参考；悬停卡片点击{" "}
            <span className="font-mono text-[#5E5B53]">•••</span> 可直接复制 AI Remix Prompt。
          </p>

          {/* 多比例 Masonry 瀑布流 */}
          {filtered.length === 0 ? (
            <div className="mt-8 rounded-3xl border border-dashed border-[#D8D3C8] bg-white/60 py-16 text-center">
              <p className="text-sm text-[#6B6860]">
                当前筛选条件下暂无匹配的开源动效模板。
              </p>
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  setCategory("全部");
                  setDurationFilter("all");
                  setFramework("all");
                }}
                className="mt-3 cursor-pointer rounded-full bg-[#181818] px-4 py-1.5 text-xs font-medium text-white hover:bg-[#2E2E2E]"
              >
                重置全部筛选
              </button>
            </div>
          ) : (
            <div className="mt-6 columns-1 gap-6 sm:columns-2 lg:columns-3 xl:columns-4">
              {filtered.map((template) => (
                <TemplateCard
                  key={template.slug}
                  template={template}
                  onSelectCategory={(cat) => setCategory(cat)}
                  onToast={showToast}
                />
              ))}
            </div>
          )}
        </section>
      </main>

      {/* 简洁页脚 */}
      <footer className="border-t border-[#E5E1D8] bg-[#F2EFE8]">
        <div className="mx-auto flex max-w-[1160px] flex-wrap items-center justify-between gap-3 px-5 py-6 text-xs text-[#78746B] sm:px-8">
          <div className="flex items-center gap-2">
            <span className="font-bold text-[#181818]">MotionCopy</span>
            <span>· 开源 Vibe Motion 模板自动聚合与 Remix 索引</span>
          </div>
          <div className="font-mono text-[11px]">
            最近同步：{new Date(updatedAt).toLocaleString("zh-CN", { hour12: false })}
          </div>
        </div>
      </footer>

      {/* 弹窗 1：在线即时收录 GitHub 仓库 */}
      {ingestModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#181818]/45 p-4 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-3xl border border-[#E5E1D8] bg-[#FCFBF8] p-6 shadow-2xl">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#C5F038] text-xs font-bold text-[#181818]">
                  +
                </span>
                <h3 className="text-base font-bold text-[#181818]">
                  收录 GitHub 开源动效仓库
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIngestModalOpen(false)}
                className="cursor-pointer rounded-full p-1.5 text-[#6B6860] hover:bg-[#EFECE6] hover:text-[#181818]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="mt-2 text-xs leading-relaxed text-[#6B6860]">
              输入公开的 HyperFrames / Remotion / Motion Canvas 仓库链接，系统会自动解析
              <code className="mx-1 rounded bg-[#EFECE6] px-1.5 py-0.5 text-[#181818]">
                hyperframes.json / index.html / BRIEF.md / Root.tsx
              </code>
              ，自动归类到五大场景、提取可调参数、缓存预览媒体并生成一键 Remix Prompt。
            </p>

            <form onSubmit={handleIngestSubmit} className="mt-4 space-y-3">
              <input
                type="text"
                value={repoInput}
                onChange={(e) => setRepoInput(e.target.value)}
                placeholder="https://github.com/nolangz/popup-book-constraints"
                className="w-full rounded-2xl border border-[#DFDAD0] bg-white px-4 py-2.5 text-sm text-[#181818] placeholder:text-[#969186] focus:border-[#181818] focus:outline-none"
                disabled={ingesting}
              />

              {ingestError && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs text-red-700">
                  {ingestError}
                </div>
              )}
              {ingestSuccess && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs text-emerald-800">
                  {ingestSuccess}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setIngestModalOpen(false)}
                  className="cursor-pointer rounded-full border border-[#DFDAD0] bg-white px-4 py-2 text-xs font-medium text-[#5E5B53] hover:border-[#181818] hover:text-[#181818]"
                >
                  关闭
                </button>
                <button
                  type="submit"
                  disabled={ingesting || !repoInput.trim()}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[#181818] px-5 py-2 text-xs font-semibold text-white transition hover:bg-[#2E2E2E] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {ingesting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  {ingesting ? "正在抽取结构与媒体..." : "立即抽取并上架"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 弹窗 2：自动采集与 Remix 原理说明 */}
      {guideModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#181818]/45 p-4 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-3xl border border-[#E5E1D8] bg-[#FCFBF8] p-6 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#181818]">
                MotionCopy 自动化采集与复用流程
              </h3>
              <button
                type="button"
                onClick={() => setGuideModalOpen(false)}
                className="cursor-pointer rounded-full p-1.5 text-[#6B6860] hover:bg-[#EFECE6] hover:text-[#181818]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <ol className="mt-4 space-y-3 text-xs leading-relaxed text-[#4A4741]">
              <li className="flex items-start gap-3 rounded-2xl border border-[#ECE8DF] bg-white p-3.5">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#C5F038] font-mono text-[11px] font-bold text-[#181818]">
                  1
                </span>
                <div>
                  <div className="font-semibold text-[#181818]">
                    GitHub 定时搜索 + 准入过滤
                  </div>
                  <p className="mt-0.5 text-[#6B6860]">
                    每日通过 GitHub Actions 自动检索 HyperFrames / Remotion / Motion Canvas 公开仓库，剔除纯文档或个人主页噪声。
                  </p>
                </div>
              </li>
              <li className="flex items-start gap-3 rounded-2xl border border-[#ECE8DF] bg-white p-3.5">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#C5F038] font-mono text-[11px] font-bold text-[#181818]">
                  2
                </span>
                <div>
                  <div className="font-semibold text-[#181818]">
                    源码级结构化拆解 & 媒体缓存
                  </div>
                  <p className="mt-0.5 text-[#6B6860]">
                    自动提取分辨率、时长、可调参数 Schema（如立体书的 6 项定格参数）、创作意图与 README/Releases 预览视频或动图。
                  </p>
                </div>
              </li>
              <li className="flex items-start gap-3 rounded-2xl border border-[#ECE8DF] bg-white p-3.5">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#C5F038] font-mono text-[11px] font-bold text-[#181818]">
                  3
                </span>
                <div>
                  <div className="font-semibold text-[#181818]">
                    一键复制 AI Remix Prompt 直接替换内容
                  </div>
                  <p className="mt-0.5 text-[#6B6860]">
                    免登录、零积分墙：在广场悬停卡片或进入详情页，直接复制结构化 Remix 指令丢给 AI 编程助手即可出片。
                  </p>
                </div>
              </li>
            </ol>

            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={() => setGuideModalOpen(false)}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[#181818] px-5 py-2 text-xs font-semibold text-white hover:bg-[#2E2E2E]"
              >
                <Sparkles className="h-3.5 w-3.5 text-[#C5F038]" />
                我知道了，去逛逛
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
