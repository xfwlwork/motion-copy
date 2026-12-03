"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  CheckCircle2,
  Coins,
  Crown,
  ImagePlus,
  Loader2,
  Lock,
  Play,
  RotateCcw,
  Trash2,
  Wand2,
  X,
  Zap,
} from "lucide-react";
import type {
  SpeedTier,
  WorkbenchJobListResponse,
  WorkbenchJobRecord,
  WorkbenchTemplatePreset,
  WorkbenchTierPreset,
} from "@/types/template";
import { ApiError, apiFetch, getStoredToken } from "@/lib/api-client";
import { useAuth } from "@/contexts/AuthContext";
import { PresetStagePreview } from "@/components/PresetStagePreview";
import { WorkbenchJobModal } from "@/components/WorkbenchJobModal";
import { WorkbenchThumbPreview } from "@/components/WorkbenchThumbPreview";
import {
  MembershipGateModal,
  type GateReason,
} from "@/components/MembershipGateModal";

const RECENT_LIMIT = 6;

const STATUS_META: Record<string, { label: string; dot: string }> = {
  queued: { label: "等待中", dot: "bg-sky-500" },
  processing: { label: "制作中", dot: "bg-amber-500 animate-pulse" },
  completed: { label: "制作成功", dot: "bg-emerald-500" },
  failed: { label: "失败", dot: "bg-rose-500" },
};

const TIER_LABELS: Record<SpeedTier, string> = {
  fast: "快速",
  svip: "SVIP",
  turbo: "极速",
};

export default function WorkbenchPage() {
  const { user, setLoginModalOpen, refreshMe } = useAuth();

  const [templates, setTemplates] = useState<WorkbenchTemplatePreset[]>([]);
  const [tiers, setTiers] = useState<WorkbenchTierPreset[]>([]);
  const [activeJobs, setActiveJobs] = useState<WorkbenchJobRecord[]>([]);
  const [recentJobs, setRecentJobs] = useState<WorkbenchJobRecord[]>([]);
  const [historyTotal, setHistoryTotal] = useState(0);

  const [templateId, setTemplateId] =
    useState<WorkbenchTemplatePreset["id"]>("popup-quote");
  const [scriptText, setScriptText] = useState("");
  const [speedTier, setSpeedTier] = useState<SpeedTier>("fast");
  const [accentColor, setAccentColor] = useState("#2563EB");
  const [refImageUrl, setRefImageUrl] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);

  const [viewingJob, setViewingJob] = useState<WorkbenchJobRecord | null>(null);

  const [gateReason, setGateReason] = useState<GateReason | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const reuseAppliedRef = useRef(false);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((c) => (c === msg ? null : c)), 2400);
  }, []);

  const applyJobToForm = useCallback(
    (job: WorkbenchJobRecord, withScroll = false) => {
      setTemplateId(job.template_id);
      setScriptText(job.script_text);
      if (job.accent_color) setAccentColor(job.accent_color);
      setRefImageUrl(job.reference_image_url);
      if (
        job.speed_tier === "fast" ||
        user?.membership_tier === "svip"
      ) {
        setSpeedTier(job.speed_tier);
      }
      if (withScroll && typeof window !== "undefined") {
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    },
    [user?.membership_tier]
  );

  useEffect(() => {
    const search =
      typeof window !== "undefined"
        ? new URLSearchParams(window.location.search)
        : null;
    const tplParam = search?.get("tpl") ?? null;
    const hasReuseParam = Boolean(search?.get("reuse"));

    apiFetch<{
      templates: WorkbenchTemplatePreset[];
      tiers: WorkbenchTierPreset[];
    }>("/workbench/presets")
      .then((res) => {
        setTemplates(res.templates);
        setTiers(res.tiers);
        const target =
          res.templates.find((t) => t.id === tplParam) ?? res.templates[0];
        if (target && !reuseAppliedRef.current && !hasReuseParam) {
          setTemplateId(target.id);
          setAccentColor(target.defaultAccent);
          setScriptText(target.sampleScript);
        }
      })
      .catch(() => {});
  }, []);

  // 支持从「我的空间」通过 /workbench?reuse=<job_id> 一键带参回填
  useEffect(() => {
    if (!user || reuseAppliedRef.current || typeof window === "undefined") {
      return;
    }
    const reuseParam = new URLSearchParams(window.location.search).get("reuse");
    if (!reuseParam) return;
    const reuseId = Number(reuseParam);
    if (!Number.isInteger(reuseId) || reuseId <= 0) return;

    reuseAppliedRef.current = true;
    apiFetch<WorkbenchJobRecord>(`/workbench/jobs/${reuseId}`)
      .then((job) => {
        applyJobToForm(job);
        showToast(`已复用作品 #${job.id} 的配置`);
      })
      .catch(() => {
        showToast("未找到可复用的历史作品");
      });
  }, [user, applyJobToForm, showToast]);

  const loadActiveJobs = useCallback(async () => {
    if (!user) {
      setActiveJobs([]);
      return [] as WorkbenchJobRecord[];
    }
    try {
      const res = await apiFetch<WorkbenchJobListResponse>(
        "/workbench/jobs?status=active&page=1&page_size=20"
      );
      setActiveJobs(res.items);
      return res.items;
    } catch {
      return [] as WorkbenchJobRecord[];
    }
  }, [user]);

  const loadRecentJobs = useCallback(async () => {
    if (!user) {
      setRecentJobs([]);
      setHistoryTotal(0);
      return;
    }
    try {
      const res = await apiFetch<WorkbenchJobListResponse>(
        `/workbench/jobs?status=history&page=1&page_size=${RECENT_LIMIT}&include_spec=true`
      );
      setRecentJobs(res.items);
      setHistoryTotal(res.total);
    } catch {
      // 忽略异常
    }
  }, [user]);

  useEffect(() => {
    void loadActiveJobs();
    void loadRecentJobs();
  }, [loadActiveJobs, loadRecentJobs]);

  const activeJobCount = activeJobs.length;

  // 仅当存在活跃任务时启用轻量兜底轮询（只拉 status=active，不携带 scene_spec）
  useEffect(() => {
    if (!user || activeJobCount === 0) return;

    const timer = setInterval(async () => {
      try {
        const res = await apiFetch<WorkbenchJobListResponse>(
          "/workbench/jobs?status=active&page=1&page_size=20"
        );
        setActiveJobs(res.items);
        if (res.items.length < activeJobCount) {
          void loadRecentJobs();
          void refreshMe();
        }
      } catch {
        // 忽略单次轮询失败
      }
    }, 1000);

    return () => clearInterval(timer);
  }, [user, activeJobCount, loadRecentJobs, refreshMe]);

  const currentTpl = useMemo(
    () => templates.find((t) => t.id === templateId) ?? templates[0] ?? null,
    [templates, templateId]
  );

  const currentTier = useMemo(
    () => tiers.find((t) => t.id === speedTier) ?? tiers[0] ?? null,
    [tiers, speedTier]
  );

  async function handleSelectImage(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!user) {
      setLoginModalOpen(true);
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      showToast("图片需小于 4MB");
      return;
    }
    setUploading(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error("读取失败"));
        reader.readAsDataURL(file);
      });
      const res = await apiFetch<{ url: string }>("/workbench/upload", {
        method: "POST",
        body: JSON.stringify({ filename: file.name, data_url: dataUrl }),
      });
      setRefImageUrl(res.url);
      showToast("已附加参考图");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "上传失败");
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  const subscribeJobSse = useCallback(
    async (jobId: number) => {
      const token = getStoredToken();
      try {
        const res = await fetch(`/api/v1/workbench/jobs/${jobId}/stream`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        if (!res.ok || !res.body) return;
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buf = "";
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buf += decoder.decode(value, { stream: true });
          const frames = buf.split("\n\n");
          buf = frames.pop() ?? "";
          for (const frame of frames) {
            const line = frame.split("\n").find((l) => l.startsWith("data:"));
            if (!line) continue;
            try {
              const updated = JSON.parse(
                line.slice(5).trim()
              ) as WorkbenchJobRecord;
              if (updated.status === "completed" || updated.status === "failed") {
                setActiveJobs((prev) =>
                  prev.filter((j) => j.id !== updated.id)
                );
                setRecentJobs((prev) => {
                  const deduped = prev.filter((j) => j.id !== updated.id);
                  return [updated, ...deduped].slice(0, RECENT_LIMIT);
                });
                void loadRecentJobs();
                void refreshMe();
                if (updated.status === "completed") {
                  showToast(`#${updated.id} 制作成功`);
                } else {
                  showToast(`#${updated.id} 失败，积分已退`);
                }
                return;
              }
              setActiveJobs((prev) => {
                const exists = prev.some((j) => j.id === updated.id);
                if (!exists) return [updated, ...prev];
                return prev.map((j) => (j.id === updated.id ? updated : j));
              });
            } catch {
              // 忽略非 JSON 帧
            }
          }
        }
      } catch {
        // 短轮询兜底
      }
    },
    [loadRecentJobs, refreshMe, showToast]
  );

  async function handleGenerate(e: React.FormEvent) {
    e.preventDefault();
    if (!user) {
      setLoginModalOpen(true);
      return;
    }
    if (!scriptText.trim()) {
      showToast("请输入口播文本");
      return;
    }

    if (currentTier?.requiresSvip && user.membership_tier !== "svip") {
      setGateReason({
        code: "MEMBERSHIP_REQUIRED",
        message: `「${currentTier.label}」通道仅限 SVIP 会员使用。`,
      });
      return;
    }
    if (currentTier && user.credits < currentTier.credits) {
      setGateReason({
        code: "INSUFFICIENT_CREDITS",
        message: `需 ${currentTier.credits} 积分，当前剩余 ${user.credits}。`,
        requiredCredits: currentTier.credits,
        currentCredits: user.credits,
      });
      return;
    }

    setSubmitting(true);
    try {
      const job = await apiFetch<WorkbenchJobRecord>("/workbench/jobs", {
        method: "POST",
        body: JSON.stringify({
          template_id: templateId,
          speed_tier: speedTier,
          script_text: scriptText.trim(),
          reference_image_url: refImageUrl,
          accent_color: accentColor,
        }),
      });
      setActiveJobs((prev) => [job, ...prev.filter((j) => j.id !== job.id)]);
      showToast(`已提交 #${job.id} (-${job.credits_cost})`);
      void refreshMe();
      void subscribeJobSse(job.id);
    } catch (err) {
      if (
        err instanceof ApiError &&
        (err.code === "MEMBERSHIP_REQUIRED" ||
          err.code === "INSUFFICIENT_CREDITS" ||
          err.code === "CONCURRENCY_LIMIT")
      ) {
        setGateReason({
          code: err.code,
          message: err.message,
        });
      } else {
        showToast(err instanceof Error ? err.message : "提交失败");
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDeleteJob(jobId: number) {
    setDeletingId(jobId);
    try {
      await apiFetch(`/workbench/jobs/${jobId}`, { method: "DELETE" });
      showToast(`已删除作品 #${jobId}`);
      await loadRecentJobs();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "删除失败");
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <main className="mx-auto max-w-[1160px] px-5 pb-16 pt-8 sm:px-8">
      {toast && (
        <div className="fixed left-1/2 top-5 z-[60] flex -translate-x-1/2 items-center gap-2 rounded-full bg-[var(--mc-ink)] px-4 py-2 text-xs font-medium text-[var(--mc-surface)] shadow-xl">
          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
          <span>{toast}</span>
        </div>
      )}

      {/* 极简页头：大数字 + 标题 + 积分胶囊 */}
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex items-end gap-3">
          <span className="font-mono text-4xl font-black leading-none tracking-tighter tabular-nums sm:text-5xl">
            {String(templates.length || 3).padStart(2, "0")}
          </span>
          <div className="pb-0.5">
            <div className="font-mono text-[10px] font-semibold uppercase tracking-widest text-[var(--mc-ink-muted)]">
              WORKBENCH
            </div>
            <h1 className="text-xl font-extrabold leading-tight tracking-tight sm:text-2xl">
              在线动效工作台
            </h1>
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs">
          {user ? (
            <>
              <span
                className={`inline-flex items-center gap-1 rounded-full px-3 py-1.5 font-semibold ${
                  user.membership_tier === "svip"
                    ? "bg-[var(--mc-ink)] text-[var(--mc-surface)]"
                    : "mc-card text-[var(--mc-ink-muted)]"
                }`}
              >
                <Crown className="h-3 w-3 text-amber-400" />
                {user.membership_tier === "svip" ? "SVIP" : "Free"}
              </span>
              <span className="mc-card inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 font-mono font-bold tabular-nums">
                <Coins className="h-3.5 w-3.5 text-amber-500" />
                {user.credits}
              </span>
            </>
          ) : (
            <button
              type="button"
              onClick={() => setLoginModalOpen(true)}
              className="cursor-pointer rounded-full bg-[var(--mc-ink)] px-4 py-2 text-xs font-semibold text-[var(--mc-surface)]"
            >
              登录
            </button>
          )}
        </div>
      </header>

      {/* 1. 标准动效 Bento 标本选框 */}
      <section className="mt-7 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {templates.map((tpl, idx) => {
          const selected = tpl.id === templateId;
          const indexCode = String(idx + 1).padStart(2, "0");
          return (
            <button
              key={tpl.id}
              type="button"
              onClick={() => {
                setTemplateId(tpl.id);
                setAccentColor(tpl.defaultAccent);
                const trimmed = scriptText.trim();
                const isSample =
                  !trimmed ||
                  templates.some((item) => item.sampleScript.trim() === trimmed);
                if (isSample) {
                  setScriptText(tpl.sampleScript);
                }
              }}
              className={`mc-card mc-card-hover group cursor-pointer rounded-[22px] p-3 text-left ${
                selected ? "ring-2 ring-[var(--mc-ink)]" : ""
              }`}
            >
              <PresetStagePreview
                templateId={tpl.id}
                accentColor={selected ? accentColor : tpl.defaultAccent}
              />

              <div className="mt-3 flex items-center justify-between gap-2 px-1">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="mc-index-badge shrink-0">{indexCode}</span>
                  <span className="truncate text-[14px] font-bold tracking-tight">
                    {tpl.name}
                  </span>
                </div>
                {selected && (
                  <span className="h-2 w-2 shrink-0 rounded-full bg-[var(--mc-signal)]" />
                )}
              </div>

              <div className="mt-1 flex items-center justify-between px-1 text-[11px] text-[var(--mc-ink-muted)]">
                <span>{tpl.category}</span>
                <span className="font-mono tabular-nums">{tpl.aspectRatio}</span>
              </div>
            </button>
          );
        })}
      </section>

      {/* 2. 极简创作输入盒 + 三档通道 */}
      <form
        onSubmit={handleGenerate}
        className="mc-card mt-5 rounded-[24px] p-4 sm:p-5"
      >
        <div className="relative rounded-[18px] bg-[var(--mc-surface-muted)] p-3.5">
          <textarea
            rows={3}
            value={scriptText}
            onChange={(e) => setScriptText(e.target.value)}
            placeholder="输入口播文案或 SRT 字幕…"
            className="w-full resize-none bg-transparent pr-14 text-sm leading-relaxed text-[var(--mc-ink)] placeholder:text-[var(--mc-ink-muted)] focus:outline-none"
          />

          {currentTpl && (
            <button
              type="button"
              onClick={() => setScriptText(currentTpl.sampleScript)}
              className="absolute right-3 top-3 cursor-pointer rounded-lg bg-[var(--mc-surface)] px-2 py-1 text-[11px] font-medium text-[var(--mc-ink-muted)] transition hover:text-[var(--mc-ink)]"
            >
              示例
            </button>
          )}

          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 pt-2">
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                onChange={(e) => void handleSelectImage(e)}
                className="hidden"
              />
              <button
                type="button"
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[var(--mc-surface)] px-3 py-1.5 text-xs font-medium text-[var(--mc-ink)] transition hover:opacity-80"
              >
                {uploading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <ImagePlus className="h-3.5 w-3.5" />
                )}
                参考图
              </button>

              {refImageUrl && (
                <div className="inline-flex items-center gap-1.5 rounded-full bg-[var(--mc-surface)] py-0.5 pl-1 pr-2 text-[11px]">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={refImageUrl}
                    alt="参考图"
                    className="h-5 w-5 rounded-full object-cover"
                  />
                  <button
                    type="button"
                    onClick={() => setRefImageUrl(null)}
                    aria-label="移除"
                    className="cursor-pointer text-[var(--mc-ink-muted)] hover:text-rose-500"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              )}

              <label
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[var(--mc-surface)] px-2.5 py-1.5 text-xs text-[var(--mc-ink-muted)]"
                title="主题色"
              >
                <span
                  className="h-3.5 w-3.5 rounded-full border border-black/10"
                  style={{ backgroundColor: accentColor }}
                />
                <input
                  type="color"
                  value={accentColor}
                  onChange={(e) => setAccentColor(e.target.value)}
                  className="sr-only"
                />
              </label>
            </div>

            <span className="font-mono text-[11px] text-[var(--mc-ink-muted)] tabular-nums">
              {scriptText.length}
            </span>
          </div>
        </div>

        {/* 通道选择 + 生成按钮 */}
        <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="inline-grid grid-cols-3 gap-1.5 rounded-2xl bg-[var(--mc-surface-muted)] p-1">
            {tiers.map((tier) => {
              const selected = speedTier === tier.id;
              const locked =
                tier.requiresSvip && (!user || user.membership_tier !== "svip");
              return (
                <button
                  key={tier.id}
                  type="button"
                  onClick={() => setSpeedTier(tier.id)}
                  className={`flex cursor-pointer items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition ${
                    selected
                      ? "bg-[var(--mc-surface)] text-[var(--mc-ink)] shadow-xs"
                      : "text-[var(--mc-ink-muted)] hover:text-[var(--mc-ink)]"
                  }`}
                >
                  {tier.id === "turbo" ? (
                    <Zap className="h-3 w-3 text-amber-500" />
                  ) : tier.id === "svip" ? (
                    <Crown className="h-3 w-3 text-amber-500" />
                  ) : null}
                  <span>{tier.label}</span>
                  <span className="font-mono text-[11px] opacity-65 tabular-nums">
                    {tier.credits}
                  </span>
                  {locked && <Lock className="h-2.5 w-2.5 text-amber-500" />}
                </button>
              );
            })}
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-full bg-[var(--mc-ink)] px-7 py-2.5 text-xs font-bold text-[var(--mc-surface)] transition hover:opacity-90 disabled:opacity-50"
          >
            {submitting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Wand2 className="h-3.5 w-3.5" />
            )}
            生成 · {currentTier?.credits ?? 5} 分
          </button>
        </div>
      </form>

      {/* 3. 进行中实时队列（置顶紧凑区） */}
      {user && activeJobs.length > 0 && (
        <section className="mt-8">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-bold">进行中</h2>
            <span className="mc-index-badge">
              {String(activeJobs.length).padStart(2, "0")}
            </span>
          </div>

          <div className="mt-3 space-y-2.5">
            {activeJobs.map((job) => {
              const sm = STATUS_META[job.status] ?? {
                label: job.status,
                dot: "bg-amber-500 animate-pulse",
              };
              return (
                <div
                  key={job.id}
                  className="mc-card rounded-[20px] px-4 py-3.5"
                >
                  <div className="flex items-center justify-between gap-4">
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      <span className="mc-index-badge shrink-0">
                        {String(job.id).padStart(2, "0")}
                      </span>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold">
                            {job.template_name}
                          </span>
                          <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--mc-surface-muted)] px-2.5 py-0.5 text-[11px] font-medium">
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${sm.dot}`}
                            />
                            {sm.label}
                          </span>
                          <span className="font-mono text-[11px] text-[var(--mc-ink-muted)]">
                            {TIER_LABELS[job.speed_tier]} · -{job.credits_cost}
                          </span>
                        </div>
                        <p className="mt-0.5 line-clamp-1 text-xs text-[var(--mc-ink-muted)]">
                          {job.stage_label || job.script_text}
                        </p>
                      </div>
                    </div>

                    <span className="shrink-0 font-mono text-xs font-bold tabular-nums">
                      {job.progress_percent}%
                    </span>
                  </div>

                  <div className="mt-2.5 h-1 w-full overflow-hidden rounded-full bg-[var(--mc-surface-muted)]">
                    <div
                      className="h-full rounded-full bg-[var(--mc-ink)] transition-all duration-300"
                      style={{
                        width: `${Math.max(8, job.progress_percent)}%`,
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 4. 最近生成（精简 5 条，完整历史在我的空间） */}
      <section className="mt-8">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-bold">最近生成</h2>
            <span className="mc-index-badge">
              {String(historyTotal).padStart(2, "0")}
            </span>
          </div>

          {user && historyTotal > 0 && (
            <Link
              href="/me?tab=works"
              className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--mc-ink-muted)] transition hover:text-[var(--mc-ink)]"
            >
              全部作品（{historyTotal}）
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          )}
        </div>

        {!user || recentJobs.length === 0 ? (
          <div className="mc-card mt-3 rounded-[22px] py-10 text-center text-xs text-[var(--mc-ink-muted)]">
            {!user
              ? "登录后发起生成"
              : activeJobs.length > 0
                ? "首个作品正在制作中…"
                : "暂无历史记录"}
          </div>
        ) : (
          <div className="mt-3 space-y-4">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {recentJobs.map((job) => {
                const sm = STATUS_META[job.status] ?? {
                  label: job.status,
                  dot: "bg-zinc-400",
                };
                const canPlay =
                  job.status === "completed" &&
                  Boolean(job.has_spec || job.scene_spec);
                return (
                  <div
                    key={job.id}
                    className="mc-card mc-card-hover flex flex-col justify-between rounded-[22px] p-3"
                  >
                    <div>
                      <WorkbenchThumbPreview
                        spec={job.scene_spec}
                        status={job.status}
                        accentColor={job.accent_color}
                        onClick={canPlay ? () => setViewingJob(job) : undefined}
                      />

                      <div className="mt-3 flex items-center justify-between gap-2 px-1">
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="mc-index-badge shrink-0">
                            {String(job.id).padStart(2, "0")}
                          </span>
                          <span className="truncate text-sm font-bold">
                            {job.template_name}
                          </span>
                        </div>
                        <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[var(--mc-surface-muted)] px-2 py-0.5 text-[10px] font-medium">
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${sm.dot}`}
                          />
                          {sm.label}
                        </span>
                      </div>

                      <p className="mt-1.5 line-clamp-2 px-1 text-xs leading-relaxed text-[var(--mc-ink-muted)]">
                        {job.script_text}
                      </p>
                    </div>

                    <div className="mt-3 flex items-center justify-between gap-2 border-t border-[var(--mc-border)]/60 px-1 pt-2.5">
                      <span className="font-mono text-[10px] text-[var(--mc-ink-muted)] tabular-nums">
                        {TIER_LABELS[job.speed_tier]} · -{job.credits_cost}
                      </span>

                      <div className="flex items-center gap-1.5">
                        {canPlay && (
                          <button
                            type="button"
                            onClick={() => setViewingJob(job)}
                            className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-[var(--mc-ink)] px-3 py-1 text-[11px] font-semibold text-[var(--mc-surface)] transition hover:opacity-90"
                          >
                            <Play className="h-3 w-3 fill-current" />
                            观看 · 改字
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            applyJobToForm(job, true);
                            showToast(`已回填 #${job.id} 参数`);
                          }}
                          title="复用参数再生成"
                          className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[var(--mc-border)] px-2.5 py-1 text-[11px] font-medium text-[var(--mc-ink-muted)] transition hover:border-[var(--mc-ink)] hover:text-[var(--mc-ink)]"
                        >
                          <RotateCcw className="h-3 w-3" />
                          复用
                        </button>
                        <button
                          type="button"
                          disabled={deletingId === job.id}
                          onClick={() => void handleDeleteJob(job.id)}
                          aria-label={`删除作品 #${job.id}`}
                          title="删除记录"
                          className="cursor-pointer rounded-full p-1.5 text-[var(--mc-ink-muted)] transition hover:bg-rose-500/10 hover:text-rose-600 disabled:opacity-40"
                        >
                          {deletingId === job.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {historyTotal > RECENT_LIMIT && (
              <div className="pt-1 text-center">
                <Link
                  href="/me?tab=works"
                  className="inline-flex items-center gap-1.5 rounded-full border border-[var(--mc-border)] bg-[var(--mc-surface)] px-4 py-1.5 text-xs font-medium text-[var(--mc-ink-muted)] transition hover:border-[var(--mc-ink)] hover:text-[var(--mc-ink)]"
                >
                  还有 {historyTotal - RECENT_LIMIT} 条历史作品，前往「我的空间」查看与管理
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            )}
          </div>
        )}
      </section>

      {/* 在线预览 + 局部改字弹窗（按需拉取完整 scene_spec） */}
      <WorkbenchJobModal
        jobId={viewingJob?.id ?? null}
        initialJob={viewingJob}
        onClose={() => setViewingJob(null)}
        onSaved={(updated) => {
          setRecentJobs((prev) =>
            prev.map((j) => (j.id === updated.id ? updated : j))
          );
          setViewingJob(updated);
        }}
        onToast={showToast}
      />

      <MembershipGateModal
        reason={gateReason}
        onClose={() => setGateReason(null)}
      />
    </main>
  );
}
