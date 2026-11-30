"use client";

import { useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  ExternalLink,
  Film,
  Sparkles,
  Terminal,
} from "lucide-react";
import type { TemplateRecord } from "@/types/template";
import { apiFetch } from "@/lib/api-client";
import { useAuth } from "@/contexts/AuthContext";
import { RemixStudio } from "@/components/RemixStudio";
import { CopyButton } from "@/components/CopyButton";
import type { RemixConfig } from "@/lib/prompt-builder";

export default function StudioPage() {
  const { user, setLoginModalOpen } = useAuth();
  const [templates, setTemplates] = useState<TemplateRecord[]>([]);
  const [selectedSlug, setSelectedSlug] = useState<string>("");
  const [toast, setToast] = useState<string | null>(null);

  function showToast(msg: string) {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 2400);
  }

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const t = params.get("t") ?? "";
    apiFetch<{ items: TemplateRecord[] }>("/templates")
      .then((res) => {
        setTemplates(res.items);
        if (t && res.items.some((i) => i.slug === t)) {
          setSelectedSlug(t);
        } else if (res.items.length > 0) {
          setSelectedSlug(res.items[0].slug);
        }
      })
      .catch(() => {});
  }, []);

  const current = useMemo(
    () => templates.find((t) => t.slug === selectedSlug) ?? templates[0] ?? null,
    [templates, selectedSlug]
  );

  async function handleSaveDraft(
    name: string,
    config: RemixConfig,
    generatedPrompt: string
  ) {
    if (!current) return;
    if (!user) {
      setLoginModalOpen(true);
      showToast("请先登录后保存个人 Remix 草稿");
      return;
    }
    await apiFetch("/me/drafts", {
      method: "POST",
      body: JSON.stringify({
        template_slug: current.slug,
        template_title: current.title,
        name,
        config,
        generated_prompt: generatedPrompt,
      }),
    });
    showToast(`已保存草稿「${name}」到「我的」`);
  }

  const mediaSrc = current ? current.media.localPath || current.media.sourceUrl : "";
  const hasMedia =
    current && current.media.status === "ready" && Boolean(mediaSrc);

  return (
    <main className="mx-auto max-w-[1240px] px-5 pb-16 pt-6 sm:px-8">
      {toast && (
        <div className="fixed left-1/2 top-5 z-[60] flex -translate-x-1/2 items-center gap-2 rounded-full bg-[var(--mc-ink)] px-4 py-2 text-xs font-medium text-[var(--mc-surface)] shadow-xl">
          <CheckCircle2 className="h-3.5 w-3.5 text-[var(--mc-accent)]" />
          <span>{toast}</span>
        </div>
      )}

      {/* 顶部工坊标题与模板切换器 */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--mc-border)] pb-5">
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-2xl bg-[var(--mc-accent)] text-[var(--mc-accent-ink)]">
            <Sparkles className="h-4 w-4" />
          </span>
          <div>
            <h1 className="text-xl font-extrabold tracking-tight">
              Remix 制作工坊
            </h1>
            <p className="text-xs text-[var(--mc-ink-muted)]">
              选定开源底板 → 调优参数与配色 → 复制成品 Prompt 或存为个人草稿
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <label className="text-xs font-medium text-[var(--mc-ink-muted)]">
            当前底板：
          </label>
          <select
            value={selectedSlug}
            onChange={(e) => {
              setSelectedSlug(e.target.value);
              window.history.replaceState(null, "", `/studio?t=${e.target.value}`);
            }}
            aria-label="选择开源动效模板"
            className="max-w-[260px] cursor-pointer rounded-full border border-[var(--mc-border)] bg-[var(--mc-surface)] px-3.5 py-2 text-xs font-semibold text-[var(--mc-ink)]"
          >
            {templates.map((t) => (
              <option key={t.slug} value={t.slug}>
                {t.title} ({t.variables.length} 参数)
              </option>
            ))}
          </select>
        </div>
      </div>

      {!current ? (
        <div className="mt-10 rounded-3xl border border-dashed border-[var(--mc-border)] bg-[var(--mc-surface)] py-16 text-center text-sm text-[var(--mc-ink-muted)]">
          正在加载可用模板…
        </div>
      ) : (
        <div className="mt-6 grid gap-6 lg:grid-cols-12">
          {/* 左栏：预览 + 创作思路 + 源码克隆 */}
          <div className="space-y-5 lg:col-span-6">
            <div className="overflow-hidden rounded-3xl border border-[var(--mc-border)] bg-[var(--mc-surface)]">
              <div className="flex min-h-[260px] items-center justify-center bg-[var(--mc-surface-muted)]">
                {hasMedia && current.media.kind === "video" ? (
                  <video
                    src={mediaSrc}
                    controls
                    autoPlay
                    loop
                    muted
                    playsInline
                    className="max-h-[420px] w-full bg-black object-contain"
                  />
                ) : hasMedia ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={mediaSrc}
                    alt={current.title}
                    className="max-h-[420px] w-full bg-black object-contain"
                  />
                ) : (
                  <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
                    <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--mc-ink)] text-[var(--mc-accent)]">
                      <Film className="h-6 w-6" />
                    </div>
                    <div className="mt-3 text-base font-bold">{current.title}</div>
                    <p className="mt-1 max-w-sm text-xs text-[var(--mc-ink-muted)]">
                      {current.framework} · {current.width ?? "自动"}×{current.height ?? "自动"} · 已解析 {current.variables.length} 项可调参数
                    </p>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--mc-border)] px-4 py-3 text-xs">
                <span className="font-mono text-[var(--mc-ink-muted)]">
                  {current.repoFullName}
                </span>
                <a
                  href={current.repoUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-semibold hover:underline"
                >
                  打开源码仓库 <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>
            </div>

            {current.creativeIntent && (
              <div className="rounded-3xl border border-[var(--mc-border)] bg-[var(--mc-surface)] p-5">
                <div className="text-xs font-bold">原项目创作思路</div>
                <p className="mt-1.5 text-xs leading-relaxed text-[var(--mc-ink-muted)]">
                  {current.creativeIntent}
                </p>
              </div>
            )}

            <div className="rounded-3xl border border-[var(--mc-border)] bg-[var(--mc-surface)] p-5">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold">
                  <Terminal className="h-4 w-4 text-[var(--mc-ink-muted)]" />
                  本地拉取与预览命令
                </span>
                <CopyButton
                  text={`git clone ${current.repoUrl}.git\ncd ${current.originalName}\nnpm install\nnpm run dev`}
                  label="复制命令"
                />
              </div>
              <pre className="mt-3 overflow-x-auto rounded-2xl bg-[#16161A] p-3.5 font-mono text-[11px] text-[#C5F038]">
                {`git clone ${current.repoUrl}.git\ncd ${current.originalName}\nnpm install\nnpm run dev`}
              </pre>
            </div>
          </div>

          {/* 右栏：完整交互式 RemixStudio（支持存草稿到后端） */}
          <div className="lg:col-span-6">
            <RemixStudio
              template={current}
              onCopied={showToast}
              onSaveDraft={handleSaveDraft}
            />
          </div>
        </div>
      )}
    </main>
  );
}
