"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CheckCircle2,
  Clock,
  Coins,
  Crown,
  Edit3,
  ImagePlus,
  Loader2,
  Lock,
  Play,
  Save,
  Sparkles,
  Trash2,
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
import {
  MembershipGateModal,
  type GateReason,
} from "@/components/MembershipGateModal";

const STATUS_BADGE: Record<string, { label: string; cls: string }> = {
  queued: { label: "等待中", cls: "bg-sky-500/15 text-sky-600" },
  processing: { label: "制作中", cls: "bg-amber-500/15 text-amber-600" },
  completed: { label: "制作成功", cls: "bg-emerald-500/15 text-emerald-600" },
  failed: { label: "制作失败", cls: "bg-rose-500/15 text-rose-600" },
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

  // 创作表单状态
  const [templateId, setTemplateId] =
    useState<WorkbenchTemplatePreset["id"]>("popup-quote");
  const [scriptText, setScriptText] = useState("");
  const [speedTier, setSpeedTier] = useState<SpeedTier>("fast");
  const [accentColor, setAccentColor] = useState("#C5F038");
  const [refImageUrl, setRefImageUrl] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // 在线观看 + 局部改字弹窗状态
  const [viewingJob, setViewingJob] = useState<WorkbenchJobRecord | null>(null);
  const [editingSpec, setEditingSpec] = useState<WorkbenchSceneSpec | null>(null);
  const [activeSceneIdx, setActiveSceneIdx] = useState<number>(0);
  const [savingSpec, setSavingSpec] = useState(false);

  // 会员/积分拦截弹窗与 Toast
  const [gateReason, setGateReason] = useState<GateReason | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((c) => (c === msg ? null : c)), 2500);
  }, []);

  // 加载标准模板与三档规则
  useEffect(() => {
    apiFetch<{
      templates: WorkbenchTemplatePreset[];
      tiers: WorkbenchTierPreset[];
    }>("/workbench/presets")
      .then((res) => {
        setTemplates(res.templates);
        setTiers(res.tiers);
        if (res.templates[0]) {
          setTemplateId(res.templates[0].id);
          setAccentColor(res.templates[0].defaultAccent);
          setScriptText(res.templates[0].sampleScript);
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

  // 监听仍在排队或制作中的任务，通过 SSE/短轮询实时更新状态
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
      showToast("参考图片不能超过 4MB");
      return;
    }
    setUploading(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error("读取图片失败"));
        reader.readAsDataURL(file);
      });
      const res = await apiFetch<{ url: string }>("/workbench/upload", {
        method: "POST",
        body: JSON.stringify({ filename: file.name, data_url: dataUrl }),
      });
      setRefImageUrl(res.url);
      showToast("已导入参考图片");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "上传参考图失败");
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  // 订阅单个刚创建任务的 SSE 流（最快响应等待中 → 制作中 → 制作成功）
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
                showToast(`任务 #${updated.id} 制作成功，可在线观看并局部改字`);
                void refreshMe();
                return;
              }
              if (updated.status === "failed") {
                showToast(`任务 #${updated.id} 制作失败，积分已退还`);
                void refreshMe();
                return;
              }
            } catch {
              // 忽略非 JSON 帧
            }
          }
        }
      } catch {
        // 交由短轮询兜底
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
      showToast("请先输入口播文本或字幕内容");
      return;
    }

    // 前端即时会员/积分预拦截体验（后端同样强校验，防止绕过）
    if (currentTier?.requiresSvip && user.membership_tier !== "svip") {
      setGateReason({
        code: "MEMBERSHIP_REQUIRED",
        message: `「${currentTier.label}」通道为 SVIP 会员专享，升级 SVIP 后可解锁高优插队、去水印与多任务并发。`,
      });
      return;
    }
    if (currentTier && user.credits < currentTier.credits) {
      setGateReason({
        code: "INSUFFICIENT_CREDITS",
        message: `积分不足：本次「${currentTier.label}」制作需消耗 ${currentTier.credits} 积分，你当前剩余 ${user.credits} 积分。`,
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
      showToast(
        `已提交制作任务 #${job.id}（扣除 ${job.credits_cost} 积分，正在排队生成）`
      );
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
        showToast(err instanceof Error ? err.message : "提交制作失败");
      }
    } finally {
      setSubmitting(false);
    }
  }

  function openPlayerModal(job: WorkbenchJobRecord) {
    if (!job.scene_spec) return;
    setViewingJob(job);
    setEditingSpec(JSON.parse(JSON.stringify(job.scene_spec)) as WorkbenchSceneSpec);
    setActiveSceneIdx(0);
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
      showToast("局部文字修改已保存（零额外积分消耗）");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "保存修改失败");
    } finally {
      setSavingSpec(false);
    }
  }

  return (
    <main className="mx-auto max-w-[1240px] px-5 pb-16 pt-6 sm:px-8">
      {toast && (
        <div className="fixed left-1/2 top-5 z-[60] flex -translate-x-1/2 items-center gap-2 rounded-full bg-[var(--mc-ink)] px-4 py-2 text-xs font-medium text-[var(--mc-surface)] shadow-xl">
          <CheckCircle2 className="h-3.5 w-3.5 text-[var(--mc-accent)]" />
          <span>{toast}</span>
        </div>
      )}

      {/* 顶部标题 + 会员与积分余额栏 */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--mc-border)] pb-5">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[var(--mc-accent)] text-[var(--mc-accent-ink)]">
            <Wand2 className="h-5 w-5" />
          </span>
          <div>
            <h1 className="text-xl font-extrabold tracking-tight">
              在线动效工作台
            </h1>
            <p className="text-xs text-[var(--mc-ink-muted)]">
              无需订阅海外 AI 编程工具 · 选定标准小动效 → 导入口播与参考图 → 异步生成 → 在线观看并局部改字
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 text-xs">
          {user ? (
            <>
              <span
                className={`inline-flex items-center gap-1 rounded-full px-3 py-1.5 font-bold ${
                  user.membership_tier === "svip"
                    ? "bg-amber-500/20 text-amber-600"
                    : "border border-[var(--mc-border)] bg-[var(--mc-surface)] text-[var(--mc-ink-muted)]"
                }`}
              >
                <Crown className="h-3.5 w-3.5" />
                {user.membership_tier === "svip" ? "SVIP 会员" : "免费体验版"}
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--mc-border)] bg-[var(--mc-surface)] px-3.5 py-1.5 font-mono font-bold">
                <Coins className="h-3.5 w-3.5 text-amber-500" />
                {user.credits} 积分
              </span>
            </>
          ) : (
            <button
              type="button"
              onClick={() => setLoginModalOpen(true)}
              className="cursor-pointer rounded-full bg-[var(--mc-ink)] px-4 py-2 text-xs font-semibold text-[var(--mc-surface)]"
            >
              登录领取 50 体验积分
            </button>
          )}
        </div>
      </div>

      {/* 步骤 1：选择标准化可在线生成模板 */}
      <section className="mt-6">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold">1. 选择标准小动效模板</h2>
          <span className="text-[11px] text-[var(--mc-ink-muted)]">
            均为标准化防崩模板，支持成片后毫秒级局部改字
          </span>
        </div>

        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          {templates.map((tpl) => {
            const selected = tpl.id === templateId;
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
                className={`flex cursor-pointer flex-col justify-between rounded-2xl border p-4 text-left transition ${
                  selected
                    ? "border-[var(--mc-ink)] bg-[var(--mc-surface)] ring-2 ring-[var(--mc-accent)]"
                    : "border-[var(--mc-border)] bg-[var(--mc-surface)] hover:border-[var(--mc-ink-muted)]"
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="rounded-full bg-[var(--mc-surface-muted)] px-2.5 py-0.5 text-[10px] font-semibold">
                      {tpl.category}
                    </span>
                    <span className="font-mono text-[10px] text-[var(--mc-ink-muted)]">
                      {tpl.aspectRatio} · {tpl.fps}fps
                    </span>
                  </div>
                  <div className="mt-2 text-sm font-bold">{tpl.name}</div>
                  <p className="mt-1 text-xs leading-relaxed text-[var(--mc-ink-muted)]">
                    {tpl.description}
                  </p>
                </div>
                <div className="mt-3 flex items-center justify-between border-t border-[var(--mc-border)] pt-2.5 text-[11px]">
                  <span className="inline-flex items-center gap-1.5 font-mono text-[var(--mc-ink-muted)]">
                    <span
                      className="h-3 w-3 rounded-full"
                      style={{ backgroundColor: tpl.defaultAccent }}
                    />
                    默认高光色
                  </span>
                  <span
                    className={`font-semibold ${
                      selected ? "text-[var(--mc-ink)]" : "text-[var(--mc-ink-muted)]"
                    }`}
                  >
                    {selected ? "✓ 已选中" : "点击选用"}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* 步骤 2 & 3：口播文本/参考图对话框 + 快速/SVIP/极速 档位与生成 */}
      <form
        onSubmit={handleGenerate}
        className="mt-6 rounded-3xl border border-[var(--mc-border)] bg-[var(--mc-surface)] p-5 shadow-xs"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold">
            2. 导入口播文本与参考图片（支持 SRT 字幕或纯口播稿）
          </h2>
          {currentTpl && (
            <button
              type="button"
              onClick={() => setScriptText(currentTpl.sampleScript)}
              className="cursor-pointer text-xs font-medium text-[var(--mc-ink-muted)] underline hover:text-[var(--mc-ink)]"
            >
              填入「{currentTpl.name}」示例口播
            </button>
          )}
        </div>

        <div className="mt-3 rounded-2xl border border-[var(--mc-border)] bg-[var(--mc-bg)] p-3">
          <textarea
            rows={4}
            value={scriptText}
            onChange={(e) => setScriptText(e.target.value)}
            placeholder="在这里输入或粘贴你的口播文案、金句要点或 SRT 字幕，系统会自动拆解分镜与节奏…"
            className="w-full resize-none bg-transparent text-sm leading-relaxed text-[var(--mc-ink)] placeholder:text-[var(--mc-ink-muted)] focus:outline-none"
          />

          {/* 对话框底部工具条：参考图上传 + 高光色 + 字数 */}
          <div className="mt-2 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--mc-border)] pt-2.5 text-xs">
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
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[var(--mc-border)] bg-[var(--mc-surface)] px-3 py-1 font-medium hover:border-[var(--mc-ink)]"
              >
                {uploading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <ImagePlus className="h-3.5 w-3.5" />
                )}
                {refImageUrl ? "更换参考图" : "导入参考图片"}
              </button>

              {refImageUrl && (
                <div className="inline-flex items-center gap-1.5 rounded-full border border-[var(--mc-border)] bg-[var(--mc-surface)] py-0.5 pl-1 pr-2">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={refImageUrl}
                    alt="参考图"
                    className="h-5 w-5 rounded-full object-cover"
                  />
                  <span className="text-[11px]">已附参考图</span>
                  <button
                    type="button"
                    onClick={() => setRefImageUrl(null)}
                    aria-label="移除参考图"
                    className="cursor-pointer text-[var(--mc-ink-muted)] hover:text-rose-600"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              )}

              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[var(--mc-border)] bg-[var(--mc-surface)] px-3 py-1 font-mono text-[11px]">
                <span>主题色</span>
                <input
                  type="color"
                  value={accentColor}
                  onChange={(e) => setAccentColor(e.target.value)}
                  className="h-4 w-4 cursor-pointer border-0 bg-transparent"
                />
              </label>
            </div>

            <span className="font-mono text-[11px] text-[var(--mc-ink-muted)]">
              {scriptText.length} 字
            </span>
          </div>
        </div>

        {/* 三档速度与会员拦截选择器 */}
        <div className="mt-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="grid flex-1 gap-2 sm:grid-cols-3">
            {tiers.map((tier) => {
              const selected = speedTier === tier.id;
              const locked =
                tier.requiresSvip && (!user || user.membership_tier !== "svip");
              return (
                <button
                  key={tier.id}
                  type="button"
                  onClick={() => setSpeedTier(tier.id)}
                  className={`flex cursor-pointer items-center justify-between rounded-2xl border px-3.5 py-2.5 text-left transition ${
                    selected
                      ? "border-[var(--mc-ink)] bg-[var(--mc-surface-muted)] ring-2 ring-[var(--mc-accent)]"
                      : "border-[var(--mc-border)] bg-[var(--mc-bg)] hover:border-[var(--mc-ink-muted)]"
                  }`}
                >
                  <div>
                    <div className="flex items-center gap-1.5 text-xs font-bold">
                      {tier.id === "turbo" ? (
                        <Zap className="h-3.5 w-3.5 text-amber-500" />
                      ) : tier.id === "svip" ? (
                        <Crown className="h-3.5 w-3.5 text-amber-500" />
                      ) : (
                        <Sparkles className="h-3.5 w-3.5" />
                      )}
                      <span>{tier.label}</span>
                      {locked && (
                        <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-500/15 px-1.5 py-0.2 text-[9px] font-bold text-amber-600">
                          <Lock className="h-2.5 w-2.5" />
                          SVIP
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 text-[10px] text-[var(--mc-ink-muted)]">
                      {tier.resolution}
                    </div>
                  </div>
                  <div className="text-right font-mono text-xs font-extrabold">
                    {tier.credits}
                    <span className="ml-0.5 text-[10px] font-normal text-[var(--mc-ink-muted)]">
                      分
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-full bg-[var(--mc-accent)] px-7 py-3 text-xs font-extrabold text-[var(--mc-accent-ink)] shadow-sm transition hover:opacity-90 disabled:opacity-50 lg:min-w-[190px]"
          >
            {submitting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Wand2 className="h-4 w-4" />
            )}
            开始异步生成（{currentTier?.credits ?? 5} 积分）
          </button>
        </div>
      </form>

      {/* 下方实时制作队列与成片列表（等待中 / 制作中 / 制作成功） */}
      <section className="mt-8">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold">
            我的生成任务队列（{jobs.length}）
          </h2>
          <span className="text-xs text-[var(--mc-ink-muted)]">
            制作成功后可随时在线观看、局部修改文字并导出视频
          </span>
        </div>

        {!user ? (
          <div className="mt-4 rounded-3xl border border-dashed border-[var(--mc-border)] bg-[var(--mc-surface)] py-12 text-center text-xs text-[var(--mc-ink-muted)]">
            登录后即可发起异步动效生成并查看历史成片。
          </div>
        ) : jobs.length === 0 ? (
          <div className="mt-4 rounded-3xl border border-dashed border-[var(--mc-border)] bg-[var(--mc-surface)] py-12 text-center text-xs text-[var(--mc-ink-muted)]">
            还没有生成记录，点击上方「开始异步生成」试一试吧。
          </div>
        ) : (
          <div className="mt-4 space-y-3">
            {jobs.map((job) => {
              const sm = STATUS_BADGE[job.status] ?? {
                label: job.status,
                cls: "bg-[var(--mc-surface-muted)]",
              };
              const isWorking =
                job.status === "queued" || job.status === "processing";
              return (
                <div
                  key={job.id}
                  className="rounded-2xl border border-[var(--mc-border)] bg-[var(--mc-surface)] p-4 transition hover:border-[var(--mc-ink-muted)]"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-bold">
                          #{job.id}
                        </span>
                        <span className="text-sm font-bold">
                          {job.template_name}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${sm.cls}`}
                        >
                          {isWorking && (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          )}
                          {sm.label}
                          {job.status === "queued" && job.queue_position > 0
                            ? `（排第 ${job.queue_position} 位）`
                            : ""}
                        </span>
                        <span className="rounded-full bg-[var(--mc-surface-muted)] px-2 py-0.5 font-mono text-[10px]">
                          {TIER_LABELS[job.speed_tier]}通道 · -{job.credits_cost} 积分
                        </span>
                      </div>

                      <p className="line-clamp-1 text-xs text-[var(--mc-ink-muted)]">
                        {job.script_text}
                      </p>

                      <div className="flex flex-wrap items-center gap-3 font-mono text-[10px] text-[var(--mc-ink-muted)]">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3 w-3" />
                          {new Date(job.created_at).toLocaleString("zh-CN", {
                            hour12: false,
                          })}
                        </span>
                        <span>{job.stage_label}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      {job.status === "completed" && job.scene_spec ? (
                        <button
                          type="button"
                          onClick={() => openPlayerModal(job)}
                          className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[var(--mc-ink)] px-4 py-2 text-xs font-bold text-[var(--mc-surface)] hover:opacity-90"
                        >
                          <Play className="h-3.5 w-3.5 text-[var(--mc-accent)]" />
                          在线观看 & 局部改字
                        </button>
                      ) : isWorking ? (
                        <span className="font-mono text-xs font-bold">
                          {job.progress_percent}%
                        </span>
                      ) : null}
                    </div>
                  </div>

                  {isWorking && (
                    <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-[var(--mc-border)]">
                      <div
                        className="h-full rounded-full bg-[var(--mc-accent)] transition-all duration-300"
                        style={{ width: `${Math.max(8, job.progress_percent)}%` }}
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 在线观看 + 局部修改文字工作弹窗 */}
      {viewingJob && editingSpec && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label="在线观看与局部修改文字"
          onClick={() => setViewingJob(null)}
        >
          <div
            className="flex max-h-[92vh] w-full max-w-[1120px] flex-col overflow-hidden rounded-3xl border border-[var(--mc-border)] bg-[var(--mc-surface)] text-[var(--mc-ink)] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* 头部 */}
            <div className="flex items-center justify-between border-b border-[var(--mc-border)] px-6 py-4">
              <div>
                <h3 className="text-base font-extrabold">
                  在线预览 & 局部改字 · 任务 #{viewingJob.id}（
                  {editingSpec.templateName}）
                </h3>
                <p className="text-[11px] text-[var(--mc-ink-muted)]">
                  直接修改右侧任意一幕文字，左侧画布毫秒级实时更新，保存不重扣积分
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={savingSpec}
                  onClick={() => void handleSaveEditedSpec()}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[var(--mc-accent)] px-4 py-1.5 text-xs font-bold text-[var(--mc-accent-ink)] disabled:opacity-50"
                >
                  {savingSpec ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Save className="h-3.5 w-3.5" />
                  )}
                  保存文字修改
                </button>
                <button
                  type="button"
                  onClick={() => setViewingJob(null)}
                  aria-label="关闭播放器"
                  className="cursor-pointer rounded-full p-1.5 text-[var(--mc-ink-muted)] hover:bg-[var(--mc-surface-muted)]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* 主体两栏：左实时播放器，右分镜局部改字 */}
            <div className="grid flex-1 gap-6 overflow-y-auto p-6 lg:grid-cols-12">
              <div className="lg:col-span-7">
                <MotionCanvasPlayer
                  spec={editingSpec}
                  activeSceneIdx={activeSceneIdx}
                />
              </div>

              <div className="space-y-3 lg:col-span-5">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold">
                    <Edit3 className="h-3.5 w-3.5" />
                    分镜局部文字编辑（共 {editingSpec.scenes.length} 幕）
                  </span>
                  <label className="inline-flex items-center gap-1.5 font-mono text-[11px]">
                    高光色
                    <input
                      type="color"
                      value={editingSpec.accentColor}
                      onChange={(e) =>
                        setEditingSpec({
                          ...editingSpec,
                          accentColor: e.target.value,
                        })
                      }
                      className="h-4 w-4 cursor-pointer border-0 bg-transparent"
                    />
                  </label>
                </div>

                <div className="max-h-[430px] space-y-3 overflow-y-auto pr-1">
                  {editingSpec.scenes.map((scene, idx) => (
                    <div
                      key={scene.id}
                      onClick={() => setActiveSceneIdx(idx)}
                      className={`space-y-2 rounded-2xl border p-3.5 text-xs transition ${
                        activeSceneIdx === idx
                          ? "border-[var(--mc-ink)] bg-[var(--mc-surface-muted)]"
                          : "border-[var(--mc-border)] bg-[var(--mc-bg)]"
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono font-bold">
                          第 {idx + 1} 幕 ({scene.startSec.toFixed(1)}s ~{" "}
                          {(scene.startSec + scene.durationSec).toFixed(1)}s)
                        </span>
                        <span className="text-[10px] text-[var(--mc-ink-muted)]">
                          点击定格到本幕
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="mb-0.5 block text-[10px] text-[var(--mc-ink-muted)]">
                            角标 / Kicker
                          </label>
                          <input
                            type="text"
                            value={scene.kicker}
                            onChange={(e) =>
                              updateSceneField(idx, "kicker", e.target.value)
                            }
                            className="w-full rounded-lg border border-[var(--mc-border)] bg-[var(--mc-surface)] px-2.5 py-1 text-xs"
                          />
                        </div>
                        {editingSpec.templateId === "data-pulse" && (
                          <div>
                            <label className="mb-0.5 block text-[10px] text-[var(--mc-ink-muted)]">
                              展示数值
                            </label>
                            <input
                              type="text"
                              value={scene.metricValue}
                              onChange={(e) =>
                                updateSceneField(
                                  idx,
                                  "metricValue",
                                  e.target.value
                                )
                              }
                              className="w-full rounded-lg border border-[var(--mc-border)] bg-[var(--mc-surface)] px-2.5 py-1 font-mono text-xs"
                            />
                          </div>
                        )}
                      </div>

                      <div>
                        <label className="mb-0.5 block text-[10px] text-[var(--mc-ink-muted)]">
                          主标题（大字）
                        </label>
                        <input
                          type="text"
                          value={scene.headline}
                          onChange={(e) =>
                            updateSceneField(idx, "headline", e.target.value)
                          }
                          className="w-full rounded-lg border border-[var(--mc-border)] bg-[var(--mc-surface)] px-2.5 py-1.5 text-xs font-semibold"
                        />
                      </div>

                      <div>
                        <label className="mb-0.5 block text-[10px] text-[var(--mc-ink-muted)]">
                          副标题 / 说明文案
                        </label>
                        <textarea
                          rows={2}
                          value={scene.subtitle}
                          onChange={(e) =>
                            updateSceneField(idx, "subtitle", e.target.value)
                          }
                          className="w-full rounded-lg border border-[var(--mc-border)] bg-[var(--mc-surface)] px-2.5 py-1.5 text-xs"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 会员拦截 / 积分不足 / 并发限流弹窗 */}
      <MembershipGateModal
        reason={gateReason}
        onClose={() => setGateReason(null)}
      />
    </main>
  );
}
