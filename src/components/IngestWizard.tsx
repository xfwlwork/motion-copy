"use client";

import { useState } from "react";
import {
  Check,
  CheckCircle2,
  Film,
  Loader2,
  SlidersHorizontal,
  Sparkles,
  X,
} from "lucide-react";
import { MOTION_CATEGORIES, type TemplateRecord } from "@/types/template";

interface IngestWizardProps {
  open: boolean;
  onClose: () => void;
  onCommitted: (template: TemplateRecord) => void;
}

type Step = 1 | 2 | 3;

export function IngestWizard({
  open,
  onClose,
  onCommitted,
}: IngestWizardProps) {
  const [step, setStep] = useState<Step>(1);
  const [repoInput, setRepoInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [phaseIdx, setPhaseIdx] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<TemplateRecord | null>(null);

  if (!open) return null;

  function resetAndClose() {
    setStep(1);
    setRepoInput("");
    setLoading(false);
    setPhaseIdx(0);
    setError(null);
    setDraft(null);
    onClose();
  }

  async function handleExtract(e: React.FormEvent) {
    e.preventDefault();
    if (!repoInput.trim()) return;
    setLoading(true);
    setError(null);
    setPhaseIdx(0);

    // 柔和推进分步进度感知（读取仓库 → 解析结构 → 采集媒体）
    const t1 = setTimeout(() => setPhaseIdx(1), 650);
    const t2 = setTimeout(() => setPhaseIdx(2), 1400);

    try {
      const res = await fetch("/api/ingest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ repoUrl: repoInput.trim(), mode: "preview" }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        preview?: TemplateRecord;
        error?: string;
      };
      if (!res.ok || !data.preview) {
        throw new Error(data.error || "仓库解析失败，请确认链接有效且为公开项目");
      }
      setDraft(data.preview);
      setStep(2);
    } catch (err) {
      setError(err instanceof Error ? err.message : "请求失败");
    } finally {
      clearTimeout(t1);
      clearTimeout(t2);
      setLoading(false);
    }
  }

  async function handleCommit() {
    if (!draft) return;
    setLoading(true);
    setError(null);

    try {
      const res = await fetch("/api/ingest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "commit", template: draft }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        template?: TemplateRecord;
        error?: string;
      };
      if (!res.ok || !data.template) {
        throw new Error(data.error || "上架保存失败");
      }
      setDraft(data.template);
      setStep(3);
      onCommitted(data.template);
    } catch (err) {
      setError(err instanceof Error ? err.message : "上架失败");
    } finally {
      setLoading(false);
    }
  }

  const phases = ["① 读取仓库", "② 解析结构与参数", "③ 采集预览媒体"];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#181818]/45 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="收录 GitHub 开源动效仓库"
      onClick={resetAndClose}
    >
      <div
        className="w-full max-w-xl rounded-3xl border border-[#E5E1D8] bg-[#FCFBF8] p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 头部与步骤条 */}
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
            onClick={resetAndClose}
            aria-label="关闭收录向导"
            className="cursor-pointer rounded-full p-1.5 text-[#6B6860] hover:bg-[#EFECE6] hover:text-[#181818]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* 3 步指示器 */}
        <div className="mt-4 flex items-center gap-2 text-[11px]">
          {[
            { num: 1, label: "输入仓库" },
            { num: 2, label: "预览与微调" },
            { num: 3, label: "完成上架" },
          ].map((s, idx) => {
            const done = step > s.num;
            const active = step === s.num;
            return (
              <div key={s.num} className="flex flex-1 items-center gap-2">
                <div
                  className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 font-medium ${
                    active
                      ? "bg-[#181818] text-white"
                      : done
                        ? "bg-[#C5F038] text-[#181818]"
                        : "bg-[#EFECE6] text-[#6B6860]"
                  }`}
                >
                  {done ? (
                    <Check className="h-3 w-3" />
                  ) : (
                    <span className="font-mono">{s.num}</span>
                  )}
                  <span>{s.label}</span>
                </div>
                {idx < 2 && <div className="h-px flex-1 bg-[#E5E1D8]" />}
              </div>
            );
          })}
        </div>

        {/* Step 1: 输入链接 + 实时分步抽取状态 */}
        {step === 1 && (
          <form onSubmit={handleExtract} className="mt-5 space-y-4">
            <p className="text-xs leading-relaxed text-[#6B6860]">
              粘贴任意公开的 HyperFrames / Remotion / Motion Canvas 仓库链接。系统会先预抽取结构与参数，让你确认微调后再正式上架。
            </p>

            <input
              type="text"
              value={repoInput}
              onChange={(e) => setRepoInput(e.target.value)}
              placeholder="https://github.com/nolangz/popup-book-constraints"
              className="w-full rounded-2xl border border-[#DFDAD0] bg-white px-4 py-2.5 text-sm text-[#181818] placeholder:text-[#8E897F] focus:border-[#181818] focus:outline-none"
              disabled={loading}
              autoFocus
            />

            {loading && (
              <div className="grid grid-cols-3 gap-2 rounded-2xl border border-[#E5E1D8] bg-white p-3">
                {phases.map((label, idx) => {
                  const isDone = idx < phaseIdx;
                  const isCurrent = idx === phaseIdx;
                  return (
                    <div
                      key={label}
                      className={`flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[11px] font-medium ${
                        isDone
                          ? "bg-[#EEF7CC] text-[#181818]"
                          : isCurrent
                            ? "bg-[#181818] text-white"
                            : "bg-[#F7F5F0] text-[#6B6860]"
                      }`}
                    >
                      {isDone ? (
                        <Check className="h-3 w-3 shrink-0" />
                      ) : isCurrent ? (
                        <Loader2 className="h-3 w-3 shrink-0 animate-spin text-[#C5F038]" />
                      ) : (
                        <span className="h-2 w-2 shrink-0 rounded-full bg-[#D8D3C8]" />
                      )}
                      <span className="truncate">{label}</span>
                    </div>
                  );
                })}
              </div>
            )}

            {error && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
                {error}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={resetAndClose}
                className="cursor-pointer rounded-full border border-[#DFDAD0] bg-white px-4 py-2 text-xs font-medium text-[#6B6860] hover:border-[#181818] hover:text-[#181818]"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={loading || !repoInput.trim()}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[#181818] px-5 py-2 text-xs font-semibold text-white transition hover:bg-[#2E2E2E] disabled:opacity-50"
              >
                {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {loading ? "正在抽取结构..." : "下一步：预抽取预览"}
              </button>
            </div>
          </form>
        )}

        {/* Step 2: 抽取结果预览与可编辑微调 */}
        {step === 2 && draft && (
          <div className="mt-5 space-y-4">
            <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-[#E5E1D8] bg-white p-3 text-xs">
              <span className="rounded-full bg-[#C5F038] px-2.5 py-0.5 font-mono font-semibold text-[#181818]">
                {draft.framework}
              </span>
              <span className="inline-flex items-center gap-1 text-[#524F48]">
                <SlidersHorizontal className="h-3.5 w-3.5" />
                已抽取 {draft.variables.length} 项参数
              </span>
              <span className="inline-flex items-center gap-1 text-[#524F48]">
                <Film className="h-3.5 w-3.5" />
                媒体：{draft.media.status === "ready" ? draft.media.kind : "海报占位（待渲染）"}
              </span>
              <span className="ml-auto font-mono text-[11px] text-[#6B6860]">
                {draft.repoFullName}
              </span>
            </div>

            <div className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#181818]">
                  展示标题（可微调）
                </label>
                <input
                  type="text"
                  value={draft.title}
                  onChange={(e) =>
                    setDraft({ ...draft, title: e.target.value })
                  }
                  className="w-full rounded-xl border border-[#DFDAD0] bg-white px-3.5 py-2 text-sm text-[#181818] focus:border-[#181818] focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[#181818]">
                  一句话亮点摘要
                </label>
                <textarea
                  rows={2}
                  value={draft.summary}
                  onChange={(e) =>
                    setDraft({ ...draft, summary: e.target.value })
                  }
                  className="w-full rounded-xl border border-[#DFDAD0] bg-white px-3.5 py-2 text-xs leading-relaxed text-[#181818] focus:border-[#181818] focus:outline-none"
                />
              </div>

              <div>
                <span className="mb-1.5 block text-xs font-semibold text-[#181818]">
                  主场景分类
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {MOTION_CATEGORIES.map((cat) => {
                    const active = draft.categories[0] === cat;
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() =>
                          setDraft({
                            ...draft,
                            categories: [
                              cat,
                              ...draft.categories.filter((c) => c !== cat),
                            ].slice(0, 2),
                          })
                        }
                        className={`cursor-pointer rounded-full px-3 py-1 text-xs font-medium transition ${
                          active
                            ? "bg-[#C5F038] font-semibold text-[#181818]"
                            : "bg-[#EFECE6] text-[#6B6860] hover:text-[#181818]"
                        }`}
                      >
                        {cat}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {error && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs text-red-700">
                {error}
              </div>
            )}

            <div className="flex items-center justify-between pt-1">
              <button
                type="button"
                onClick={() => {
                  setStep(1);
                  setError(null);
                }}
                className="cursor-pointer rounded-full border border-[#DFDAD0] bg-white px-4 py-2 text-xs font-medium text-[#6B6860] hover:border-[#181818] hover:text-[#181818]"
              >
                返回上一步
              </button>
              <button
                type="button"
                onClick={handleCommit}
                disabled={loading || !draft.title.trim()}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[#181818] px-5 py-2 text-xs font-semibold text-white transition hover:bg-[#2E2E2E] disabled:opacity-50"
              >
                {loading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5 text-[#C5F038]" />
                )}
                确认上架到广场
              </button>
            </div>
          </div>
        )}

        {/* Step 3: 上架成功 */}
        {step === 3 && draft && (
          <div className="mt-6 space-y-4 py-2 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#C5F038] text-[#181818]">
              <CheckCircle2 className="h-6 w-6" />
            </div>
            <div>
              <h4 className="text-base font-bold text-[#181818]">
                已成功上架到动效广场
              </h4>
              <p className="mt-1 text-xs text-[#6B6860]">
                「{draft.title}」已写入结构化模板库，立即可在广场筛选与 Remix。
              </p>
            </div>
            <div className="flex justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setStep(1);
                  setRepoInput("");
                  setDraft(null);
                }}
                className="cursor-pointer rounded-full border border-[#DFDAD0] bg-white px-4 py-2 text-xs font-medium text-[#181818] hover:border-[#181818]"
              >
                继续收录下一个
              </button>
              <button
                type="button"
                onClick={resetAndClose}
                className="cursor-pointer rounded-full bg-[#181818] px-5 py-2 text-xs font-semibold text-white hover:bg-[#2E2E2E]"
              >
                完成并回到广场
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
