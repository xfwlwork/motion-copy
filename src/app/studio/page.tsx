"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, ExternalLink, Film, Terminal } from "lucide-react";
import type { TemplateRecord } from "@/types/template";
import { apiFetch, cachedApiFetch } from "@/lib/api-client";
import { useAuth } from "@/contexts/AuthContext";
import { RemixStudio } from "@/components/RemixStudio";
import { CopyButton } from "@/components/CopyButton";
import { ThemedSelect } from "@/components/ThemedSelect";
import type { RemixConfig } from "@/lib/prompt-builder";

export default function StudioPage() {
  const { user, setLoginModalOpen } = useAuth();
  const [templates, setTemplates] = useState<TemplateRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedSlug, setSelectedSlug] = useState<string>("");
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(
      () => setToast((cur) => (cur === msg ? null : cur)),
      2200
    );
  }, []);

  const loadTemplates = useCallback((signal?: AbortSignal) => {
    const params = new URLSearchParams(window.location.search);
    const t = params.get("t") ?? "";
    setLoading(true);
    setLoadError(null);
    cachedApiFetch<{ items: TemplateRecord[] }>("/templates", 60_000, {
      signal,
    })
      .then((res) => {
        if (signal?.aborted) return;
        setTemplates(res.items);
        if (t && res.items.some((i) => i.slug === t)) {
          setSelectedSlug(t);
        } else if (res.items.length > 0) {
          setSelectedSlug(res.items[0].slug);
        }
        setLoading(false);
      })
      .catch((err) => {
        if (signal?.aborted || (err instanceof DOMException && err.name === "AbortError")) {
          return;
        }
        setLoadError(err instanceof Error ? err.message : "加载模板失败");
        setLoading(false);
      });
  }, []);

  useEffect(() => {
    const ctrl = new AbortController();
    loadTemplates(ctrl.signal);
    return () => ctrl.abort();
  }, [loadTemplates]);

  const templateSelectOptions = useMemo(
    () =>
      templates.map((t) => ({
        value: t.slug,
        label: t.title,
      })),
    [templates]
  );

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
      showToast("请先登录");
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
    showToast("已保存草稿");
  }

  const mediaSrc = current ? current.media.localPath || current.media.sourceUrl : "";
  const hasMedia =
    current && current.media.status === "ready" && Boolean(mediaSrc);

  return (
    <main className="mx-auto max-w-[1160px] px-5 pb-16 pt-8 sm:px-8">
      {toast && (
        <div className="fixed left-1/2 top-5 z-[60] flex -translate-x-1/2 items-center gap-2 rounded-full bg-[var(--mc-ink)] px-4 py-2 text-xs font-medium text-[var(--mc-surface)] shadow-xl">
          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
          <span>{toast}</span>
        </div>
      )}

      {/* 极简页头 + 底板选择 */}
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex items-end gap-3">
          <span className="font-mono text-4xl font-black leading-none tracking-tighter tabular-nums sm:text-5xl">
            {String(current?.variables.length ?? 0).padStart(2, "0")}
          </span>
          <div className="pb-0.5">
            <div className="font-mono text-[10px] font-semibold uppercase tracking-widest text-[var(--mc-ink-muted)]">
              REMIX STUDIO
            </div>
            <h1 className="text-xl font-extrabold leading-tight tracking-tight sm:text-2xl">
              参数制作
            </h1>
          </div>
        </div>

        <ThemedSelect
          value={selectedSlug}
          onChange={(slug) => {
            setSelectedSlug(slug);
            window.history.replaceState(null, "", `/studio?t=${slug}`);
          }}
          ariaLabel="选择模板"
          size="md"
          align="right"
          className="max-w-[280px]"
          options={templateSelectOptions}
        />
      </header>

      {!current ? (
        <div className="mc-card mt-8 rounded-[24px] py-16 text-center text-xs text-[var(--mc-ink-muted)]">
          {loading ? (
            "加载中…"
          ) : loadError ? (
            <div className="space-y-3">
              <p className="text-rose-500">{loadError}</p>
              <button
                type="button"
                onClick={() => loadTemplates()}
                className="cursor-pointer rounded-full bg-[var(--mc-ink)] px-4 py-1.5 text-xs font-semibold text-[var(--mc-surface)]"
              >
                重试
              </button>
            </div>
          ) : (
            "暂无可用模板"
          )}
        </div>
      ) : (
        <div className="mt-7 grid gap-5 lg:grid-cols-12">
          {/* 左栏：纯净预览 + 克隆命令 */}
          <div className="space-y-4 lg:col-span-6">
            <div className="mc-card overflow-hidden rounded-[22px] p-3">
              <div className="flex min-h-[260px] items-center justify-center overflow-hidden rounded-[16px] bg-[#0F1115]">
                {hasMedia && current.media.kind === "video" ? (
                  <video
                    src={mediaSrc}
                    controls
                    autoPlay
                    loop
                    muted
                    playsInline
                    className="max-h-[420px] w-full object-contain"
                  />
                ) : hasMedia ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={mediaSrc}
                    alt={current.title}
                    className="max-h-[420px] w-full object-contain"
                  />
                ) : (
                  <div className="flex flex-col items-center justify-center py-12 text-center text-white">
                    <Film className="h-7 w-7 opacity-60" />
                    <div className="mt-2 font-mono text-xs">{current.framework}</div>
                  </div>
                )}
              </div>

              <div className="mt-3 flex items-center justify-between px-1 text-xs">
                <span className="font-mono text-[var(--mc-ink-muted)]">
                  {current.repoFullName}
                </span>
                <a
                  href={current.repoUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-semibold hover:opacity-70"
                >
                  GitHub <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            </div>

            <div className="mc-card rounded-[22px] p-4">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold">
                  <Terminal className="h-3.5 w-3.5 text-[var(--mc-ink-muted)]" />
                  CLI
                </span>
                <CopyButton
                  text={`git clone ${current.repoUrl}.git\ncd ${current.originalName}\nnpm install\nnpm run dev`}
                  label="复制"
                />
              </div>
              <pre className="mt-2.5 overflow-x-auto rounded-2xl bg-[#0F1115] p-3.5 font-mono text-[11px] text-zinc-200">
                {`git clone ${current.repoUrl}.git\ncd ${current.originalName}\nnpm install\nnpm run dev`}
              </pre>
            </div>
          </div>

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
