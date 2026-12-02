"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CheckCircle2,
  Coins,
  Crown,
  ImagePlus,
  Loader2,
  Lock,
  Play,
  Save,
  Wand2,
  X,
  Zap,
} from "lucide-react";
import type {
  SpeedTier,
  WorkbenchJobRecord,
  WorkbenchSceneSpec,
  WorkbenchTemplatePreset,
  WorkbenchTierPreset,
} from "@/types/template";
import { ApiError, apiFetch, getStoredToken } from "@/lib/api-client";
import { useAuth } from "@/contexts/AuthContext";
import { MotionCanvasPlayer } from "@/components/MotionCanvasPlayer";
import { PresetStagePreview } from "@/components/PresetStagePreview";
import {
  MembershipGateModal,
  type GateReason,
} from "@/components/MembershipGateModal";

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
  const [jobs, setJobs] = useState<WorkbenchJobRecord[]>([]);

  const [templateId, setTemplateId] =
    useState<WorkbenchTemplatePreset["id"]>("popup-quote");
  const [scriptText, setScriptText] = useState("");
  const [speedTier, setSpeedTier] = useState<SpeedTier>("fast");
  const [accentColor, setAccentColor] = useState("#2563EB");
  const [refImageUrl, setRefImageUrl] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [viewingJob, setViewingJob] = useState<WorkbenchJobRecord | null>(null);
  const [editingSpec, setEditingSpec] = useState<WorkbenchSceneSpec | null>(
    null
  );
  const [activeSceneIdx, setActiveSceneIdx] = useState<number>(0);
  const [seekTarget, setSeekTarget] = useState<{
    sceneIdx: number;
    nonce: number;
  } | null>(null);
  const [savingSpec, setSavingSpec] = useState(false);

  const [gateReason, setGateReason] = useState<GateReason | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((c) => (c === msg ? null : c)), 2400);
  }, []);

  useEffect(() => {
    const tplParam =
      typeof window !== "undefined"
        ? new URLSearchParams(window.location.search).get("tpl")
        : null;

    apiFetch<{
      templates: WorkbenchTemplatePreset[];
      tiers: WorkbenchTierPreset[];
    }>("/workbench/presets")
      .then((res) => {
        setTemplates(res.templates);
        setTiers(res.tiers);
        const target =
          res.templates.find((t) => t.id === tplParam) ?? res.templates[0];
        if (target) {
          setTemplateId(target.id);
          setAccentColor(target.defaultAccent);
          setScriptText(target.sampleScript);
        }
      })
      .catch(() => {});
  }, []);

  const loadJobs = useCallback(async () => {
    if (!user) {
      setJobs([]);
      return;
    }
    try {
      const list = await apiFetch<WorkbenchJobRecord[]>("/workbench/jobs");
      setJobs(list);
    } catch {
      // 忽略异常
    }
  }, [user]);

  useEffect(() => {
    void loadJobs();
  }, [loadJobs]);

  const activeJobIds = useMemo(
    () =>
      jobs
        .filter((j) => j.status === "queued" || j.status === "processing")
        .map((j) => j.id),
    [jobs]
  );

  useEffect(() => {
    if (!user || activeJobIds.length === 0) return;

    const timer = setInterval(async () => {
      try {
        const latest = await apiFetch<WorkbenchJobRecord[]>("/workbench/jobs");
        setJobs(latest);
        const stillRunning = latest.some(
          (j) => j.status === "queued" || j.status === "processing"
        );
        if (!stillRunning) {
          void refreshMe();
        }
      } catch {
        // 忽略单次轮询失败
      }
    }, 800);

    return () => clearInterval(timer);
  }, [user, activeJobIds, refreshMe]);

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
              setJobs((prev) =>
                prev.map((j) => (j.id === updated.id ? updated : j))
              );
              if (updated.status === "completed") {
                showToast(`#${updated.id} 制作成功`);
                void refreshMe();
                return;
              }
              if (updated.status === "failed") {
                showToast(`#${updated.id} 失败，积分已退`);
                void refreshMe();
                return;
              }
            } catch {
              // 忽略非 JSON 帧
            }
          }
        }
      } catch {
        // 短轮询兜底
      }
    },
    [refreshMe, showToast]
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
      setJobs((prev) => [job, ...prev]);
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

  function openPlayerModal(job: WorkbenchJobRecord) {
    if (!job.scene_spec) return;
    setViewingJob(job);
    setEditingSpec(
      JSON.parse(JSON.stringify(job.scene_spec)) as WorkbenchSceneSpec
    );
    setActiveSceneIdx(0);
    setSeekTarget(null);
  }

  function handleSelectScene(idx: number) {
    setActiveSceneIdx(idx);
    setSeekTarget((prev) => ({
      sceneIdx: idx,
      nonce: (prev?.nonce ?? 0) + 1,
    }));
  }

  function updateSceneField(
    idx: number,
    field: "kicker" | "headline" | "subtitle" | "metricValue",
    value: string
  ) {
    setEditingSpec((prev) => {
      if (!prev) return prev;
      const nextScenes = prev.scenes.map((s, i) =>
        i === idx ? { ...s, [field]: value } : s
      );
      return { ...prev, scenes: nextScenes };
    });
  }

  async function handleSaveEditedSpec() {
    if (!viewingJob || !editingSpec) return;
    setSavingSpec(true);
    try {
      const updated = await apiFetch<WorkbenchJobRecord>(
        `/workbench/jobs/${viewingJob.id}/spec`,
        {
          method: "PATCH",
          body: JSON.stringify({ scene_spec: editingSpec }),
        }
      );
      setJobs((prev) => prev.map((j) => (j.id === updated.id ? updated : j)));
      setViewingJob(updated);
      showToast("已保存修改");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "保存失败");
    } finally {
      setSavingSpec(false);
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
      <section className="mt-7 grid gap-4 sm:grid-cols-3">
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
                if (!scriptText.trim()) {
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

      {/* 3. 清爽异步任务队列 */}
      <section className="mt-8">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-bold">任务队列</h2>
          <span className="mc-index-badge">{String(jobs.length).padStart(2, "0")}</span>
        </div>

        {!user || jobs.length === 0 ? (
          <div className="mc-card mt-3 rounded-[22px] py-10 text-center text-xs text-[var(--mc-ink-muted)]">
            {!user ? "登录后发起生成" : "暂无任务"}
          </div>
        ) : (
          <div className="mt-3 space-y-2.5">
            {jobs.map((job) => {
              const sm = STATUS_META[job.status] ?? {
                label: job.status,
                dot: "bg-zinc-400",
              };
              const isWorking =
                job.status === "queued" || job.status === "processing";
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
                            <span className={`h-1.5 w-1.5 rounded-full ${sm.dot}`} />
                            {sm.label}
                          </span>
                          <span className="font-mono text-[11px] text-[var(--mc-ink-muted)]">
                            {TIER_LABELS[job.speed_tier]} · -{job.credits_cost}
                          </span>
                        </div>
                        <p className="mt-0.5 line-clamp-1 text-xs text-[var(--mc-ink-muted)]">
                          {job.script_text}
                        </p>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      {job.status === "completed" && job.scene_spec ? (
                        <button
                          type="button"
                          onClick={() => openPlayerModal(job)}
                          className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[var(--mc-ink)] px-4 py-1.5 text-xs font-semibold text-[var(--mc-surface)] transition hover:opacity-90"
                        >
                          <Play className="h-3 w-3 fill-current" />
                          观看 · 改字
                        </button>
                      ) : isWorking ? (
                        <span className="font-mono text-xs font-bold tabular-nums">
                          {job.progress_percent}%
                        </span>
                      ) : null}
                    </div>
                  </div>

                  {isWorking && (
                    <div className="mt-2.5 h-1 w-full overflow-hidden rounded-full bg-[var(--mc-surface-muted)]">
                      <div
                        className="h-full rounded-full bg-[var(--mc-ink)] transition-all duration-300"
                        style={{
                          width: `${Math.max(8, job.progress_percent)}%`,
                        }}
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 在线预览 + 局部改字弹窗 */}
      {viewingJob && editingSpec && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label="在线预览与改字"
          onClick={() => setViewingJob(null)}
        >
          <div
            className="mc-card flex max-h-[92vh] w-full max-w-[1080px] flex-col overflow-hidden rounded-[26px] text-[var(--mc-ink)] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[var(--mc-border)]/70 px-6 py-4">
              <div className="flex items-center gap-2.5">
                <span className="mc-index-badge">
                  {String(viewingJob.id).padStart(2, "0")}
                </span>
                <h3 className="text-sm font-bold">{editingSpec.templateName}</h3>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={savingSpec}
                  onClick={() => void handleSaveEditedSpec()}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[var(--mc-ink)] px-4 py-1.5 text-xs font-semibold text-[var(--mc-surface)] disabled:opacity-50"
                >
                  {savingSpec ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Save className="h-3.5 w-3.5" />
                  )}
                  保存
                </button>
                <button
                  type="button"
                  onClick={() => setViewingJob(null)}
                  aria-label="关闭"
                  className="cursor-pointer rounded-full p-1.5 text-[var(--mc-ink-muted)] hover:bg-[var(--mc-surface-muted)]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="grid flex-1 gap-6 overflow-y-auto p-6 lg:grid-cols-12">
              <div className="lg:col-span-7">
                <MotionCanvasPlayer
                  spec={editingSpec}
                  seekTarget={seekTarget}
                  onActiveSceneChange={setActiveSceneIdx}
                />
              </div>

              <div className="space-y-3 lg:col-span-5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold">
                    分镜（{editingSpec.scenes.length}）
                  </span>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 font-mono text-[11px] text-[var(--mc-ink-muted)]">
                    <span
                      className="h-3.5 w-3.5 rounded-full border border-black/10"
                      style={{ backgroundColor: editingSpec.accentColor }}
                    />
                    <input
                      type="color"
                      value={editingSpec.accentColor}
                      onChange={(e) =>
                        setEditingSpec({
                          ...editingSpec,
                          accentColor: e.target.value,
                        })
                      }
                      className="sr-only"
                    />
                  </label>
                </div>

                {editingSpec.scenes.map((scene, idx) => (
                  <div
                    key={scene.id}
                    onClick={(e) => {
                      if (
                        idx === activeSceneIdx &&
                        (e.target as HTMLElement).tagName === "INPUT"
                      ) {
                        return;
                      }
                      handleSelectScene(idx);
                    }}
                    className={`space-y-2 rounded-2xl border p-3 transition ${
                      activeSceneIdx === idx
                        ? "border-[var(--mc-ink)] bg-[var(--mc-surface-muted)]"
                        : "border-[var(--mc-border)] bg-[var(--mc-surface)]"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="mc-index-badge">
                        {String(idx + 1).padStart(2, "0")}
                      </span>
                      <span className="font-mono text-[10px] text-[var(--mc-ink-muted)] tabular-nums">
                        {scene.durationSec}s
                      </span>
                    </div>

                    <div className="grid gap-1.5">
                      <input
                        type="text"
                        value={scene.kicker}
                        onChange={(e) =>
                          updateSceneField(idx, "kicker", e.target.value)
                        }
                        placeholder="角标"
                        className="w-full rounded-xl border border-[var(--mc-border)] bg-[var(--mc-surface)] px-2.5 py-1.5 text-xs focus:border-[var(--mc-ink)] focus:outline-none"
                      />
                      <input
                        type="text"
                        value={scene.headline}
                        onChange={(e) =>
                          updateSceneField(idx, "headline", e.target.value)
                        }
                        placeholder="主标题"
                        className="w-full rounded-xl border border-[var(--mc-border)] bg-[var(--mc-surface)] px-2.5 py-1.5 text-xs font-semibold focus:border-[var(--mc-ink)] focus:outline-none"
                      />
                      <input
                        type="text"
                        value={scene.subtitle}
                        onChange={(e) =>
                          updateSceneField(idx, "subtitle", e.target.value)
                        }
                        placeholder="副文案"
                        className="w-full rounded-xl border border-[var(--mc-border)] bg-[var(--mc-surface)] px-2.5 py-1.5 text-xs focus:border-[var(--mc-ink)] focus:outline-none"
                      />
                      {editingSpec.templateId === "data-pulse" && (
                        <input
                          type="text"
                          value={scene.metricValue ?? ""}
                          onChange={(e) =>
                            updateSceneField(idx, "metricValue", e.target.value)
                          }
                          placeholder="数值"
                          className="w-full rounded-xl border border-[var(--mc-border)] bg-[var(--mc-surface)] px-2.5 py-1.5 font-mono text-xs focus:border-[var(--mc-ink)] focus:outline-none"
                        />
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      <MembershipGateModal
        reason={gateReason}
        onClose={() => setGateReason(null)}
      />
    </main>
  );
}
