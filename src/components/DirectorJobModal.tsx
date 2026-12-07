"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CheckCircle2,
  Code2,
  Loader2,
  RefreshCw,
  Save,
  SlidersHorizontal,
  Sparkles,
  Wand2,
  X,
  AlertCircle,
} from "lucide-react";
import type {
  DirectorFilmSpec,
  DirectorShotSpec,
  WorkbenchJobRecord,
} from "@/types/template";
import { isDirectorFilmSpec } from "@/types/template";
import { apiFetch, getStoredToken } from "@/lib/api-client";
import { SandboxFilmPlayer } from "@/components/SandboxFilmPlayer";
import { useAuth } from "@/contexts/AuthContext";

interface DirectorJobModalProps {
  jobId: number;
  initialJob?: WorkbenchJobRecord | null;
  onClose: () => void;
  onSaved?: (updated: WorkbenchJobRecord) => void;
  onToast?: (msg: string) => void;
}

const QUICK_REWRITE_CHIPS = [
  "切换为暗黑金属 3D 雕塑发布会，慢速环绕推镜 + 紫色轮廓光",
  "改为 3D 立体书折叠舞台，暖阳软阴影 + 12fps 定格质感",
  "变为等距 3D 微缩架构世界，翡翠绿数据脉冲光球穿梭",
  "切换 3D 赛博都市摇臂拉升运镜，增强高光霓虹光束",
];

function cloneFilmSpec(spec: DirectorFilmSpec): DirectorFilmSpec {
  if (typeof structuredClone === "function") return structuredClone(spec);
  return JSON.parse(JSON.stringify(spec)) as DirectorFilmSpec;
}

export function DirectorJobModal({
  jobId,
  initialJob,
  onClose,
  onSaved,
  onToast,
}: DirectorJobModalProps) {
  const { user, refreshMe } = useAuth();
  const [job, setJob] = useState<WorkbenchJobRecord | null>(initialJob ?? null);
  const [filmSpec, setFilmSpec] = useState<DirectorFilmSpec | null>(
    initialJob && isDirectorFilmSpec(initialJob.scene_spec)
      ? cloneFilmSpec(initialJob.scene_spec)
      : null
  );
  const [loading, setLoading] = useState(!filmSpec);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activeShotIdx, setActiveShotIdx] = useState(0);
  const [seekTarget, setSeekTarget] = useState<{
    shotIdx: number;
    nonce: number;
  } | null>(null);

  const [rightTab, setRightTab] = useState<"overrides" | "regenerate">("overrides");
  const [savingOverrides, setSavingOverrides] = useState(false);
  const [instruction, setInstruction] = useState("");
  const [regenerating, setRegenerating] = useState(false);
  const [showCode, setShowCode] = useState(false);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const onSavedRef = useRef(onSaved);
  onSavedRef.current = onSaved;

  // 拉取最新详情
  useEffect(() => {
    const ctrl = new AbortController();
    apiFetch<WorkbenchJobRecord>(`/workbench/jobs/${jobId}`, {
      signal: ctrl.signal,
    })
      .then((detail) => {
        if (ctrl.signal.aborted) return;
        setJob(detail);
        if (isDirectorFilmSpec(detail.scene_spec)) {
          setFilmSpec(cloneFilmSpec(detail.scene_spec));
        }
      })
      .catch((err) => {
        if (ctrl.signal.aborted) return;
        setErrorMsg(err instanceof Error ? err.message : "加载导演工程失败");
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoading(false);
      });

    return () => ctrl.abort();
  }, [jobId]);

  // 任务处于 queued/processing 时通过 SSE 实时接收逐镜流式更新
  const isRunning = job?.status === "queued" || job?.status === "processing";
  useEffect(() => {
    if (!isRunning) return;
    const token = getStoredToken();
    if (!token) return;

    const ctrl = new AbortController();
    async function connectSse() {
      try {
        const res = await fetch(`/api/v1/workbench/jobs/${jobId}/stream`, {
          headers: { Authorization: `Bearer ${token}` },
          signal: ctrl.signal,
        });
        if (!res.ok || !res.body) return;
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";

        while (!ctrl.signal.aborted) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split("\n\n");
          buffer = frames.pop() ?? "";
          for (const frame of frames) {
            const dataLine = frame
              .split("\n")
              .find((l) => l.startsWith("data:"));
            if (!dataLine) continue;
            try {
              const payload = JSON.parse(dataLine.slice(5).trim()) as WorkbenchJobRecord;
              setJob(payload);
              if (isDirectorFilmSpec(payload.scene_spec)) {
                setFilmSpec(cloneFilmSpec(payload.scene_spec));
              }
              if (payload.status === "completed" || payload.status === "failed") {
                onSavedRef.current?.(payload);
                void refreshMe();
              }
            } catch {
              // 忽略单帧解析异常
            }
          }
        }
      } catch {
        // 连接取消或网络断开
      }
    }
    void connectSse();
    return () => ctrl.abort();
  }, [isRunning, jobId, refreshMe]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseRef.current();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const shots = filmSpec?.shots ?? [];
  const activeShot: DirectorShotSpec | null =
    shots[activeShotIdx] ?? shots[0] ?? null;

  const handleSelectShot = useCallback((idx: number) => {
    setActiveShotIdx(idx);
    setSeekTarget((prev) => ({ shotIdx: idx, nonce: (prev?.nonce ?? 0) + 1 }));
  }, []);

  const updateLocalOverride = useCallback(
    (key: string, value: string | number | boolean) => {
      setFilmSpec((prev) => {
        if (!prev || !prev.shots[activeShotIdx]) return prev;
        const next = cloneFilmSpec(prev);
        next.shots[activeShotIdx].overrides = {
          ...(next.shots[activeShotIdx].overrides || {}),
          [key]: value,
        };
        return next;
      });
    },
    [activeShotIdx]
  );

  const updateLocalDuration = useCallback(
    (newDur: number) => {
      setFilmSpec((prev) => {
        if (!prev || !prev.shots[activeShotIdx]) return prev;
        const next = cloneFilmSpec(prev);
        next.shots[activeShotIdx].durationSec = newDur;
        let cursor = 0;
        for (const s of next.shots) {
          s.startSec = Number(cursor.toFixed(2));
          cursor += Math.max(1, Number(s.durationSec) || 3);
        }
        next.totalDurationSec = Number(cursor.toFixed(2));
        return next;
      });
    },
    [activeShotIdx]
  );

  const handleSaveOverrides = useCallback(async () => {
    if (!activeShot || !filmSpec) return;
    setSavingOverrides(true);
    try {
      const updated = await apiFetch<WorkbenchJobRecord>(
        `/workbench/jobs/${jobId}/shots/${activeShot.id}/overrides`,
        {
          method: "PATCH",
          body: JSON.stringify({
            overrides: activeShot.overrides || {},
            duration_sec: activeShot.durationSec,
            title: activeShot.title,
          }),
        }
      );
      setJob(updated);
      if (isDirectorFilmSpec(updated.scene_spec)) {
        setFilmSpec(cloneFilmSpec(updated.scene_spec));
      }
      onSaved?.(updated);
      onToast?.("已保存微调参数（Overrides 隔离层 · 0 积分）");
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : "保存微调失败");
    } finally {
      setSavingOverrides(false);
    }
  }, [activeShot, filmSpec, jobId, onSaved, onToast]);

  const handleRegenerateShot = useCallback(
    async (customInstruction?: string, targetShotOverride?: DirectorShotSpec) => {
      const target = targetShotOverride ?? activeShot;
      if (!target) return;
      const text = (customInstruction ?? instruction).trim();
      if (!text) {
        onToast?.("请先输入想对这一镜做的修改要求");
        return;
      }
      setRegenerating(true);
      try {
        const updated = await apiFetch<WorkbenchJobRecord>(
          `/workbench/jobs/${jobId}/shots/${target.id}/regenerate`,
          {
            method: "POST",
            body: JSON.stringify({
              instruction: text,
              keep_slots: true,
            }),
          }
        );
        setJob(updated);
        if (isDirectorFilmSpec(updated.scene_spec)) {
          setFilmSpec(cloneFilmSpec(updated.scene_spec));
        }
        setInstruction("");
        onSaved?.(updated);
        void refreshMe();
        onToast?.(
          target.status === "failed"
            ? `已免费重试修复「${target.title}」`
            : `第 ${target.index + 1} 镜已局部重绘（Overrides 微调已保留）`
        );
      } catch (err) {
        onToast?.(err instanceof Error ? err.message : "单镜重绘失败");
      } finally {
        setRegenerating(false);
      }
    },
    [activeShot, instruction, jobId, onSaved, onToast, refreshMe]
  );

  const regenCost = useMemo(() => {
    const tier = user?.membership_tier ?? "free";
    if (tier === "svip") return 1;
    if (tier === "pro") return 2;
    return 3;
  }, [user?.membership_tier]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/60 p-4 backdrop-blur-sm">
      <div className="flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-[28px] border border-zinc-200 bg-[#F7F7F5] shadow-2xl">
        {/* 顶栏 */}
        <div className="flex items-center justify-between gap-4 border-b border-zinc-200/80 bg-white px-6 py-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full bg-zinc-900 px-2.5 py-0.5 text-[11px] font-semibold text-white">
                <Sparkles className="h-3 w-3 text-sky-400" />
                AI 导演 · 多线程沙箱
              </span>
              <h2 className="truncate text-base font-bold text-zinc-900">
                {filmSpec?.globalTitle || job?.template_name || `作品 #${jobId}`}
              </h2>
              {filmSpec && (
                <span className="rounded-full bg-zinc-100 px-2.5 py-0.5 text-[11px] font-medium text-zinc-600">
                  {filmSpec.motionStyleName} · {filmSpec.aspectRatio} ·{" "}
                  {filmSpec.totalDurationSec.toFixed(1)}s
                </span>
              )}
            </div>
            {job && (
              <p className="mt-1 text-xs text-zinc-500">
                {job.stage_label}
                {isRunning ? `（${job.progress_percent}%）` : ""}
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-zinc-200 bg-white text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-900"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* 主内容区 */}
        <div className="flex-1 overflow-y-auto p-5">
          {loading ? (
            <div className="flex h-80 flex-col items-center justify-center gap-3 text-zinc-500">
              <Loader2 className="h-6 w-6 animate-spin text-zinc-900" />
              <span className="text-xs">正在加载多线程导演工程...</span>
            </div>
          ) : errorMsg || !filmSpec ? (
            <div className="flex h-64 items-center justify-center text-sm text-rose-600">
              {errorMsg || "暂无可播放的导演工程数据"}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1.35fr_0.95fr]">
              {/* 左侧：隔离沙箱播放器 + 多镜流式时间轴 */}
              <div className="space-y-4">
                <SandboxFilmPlayer
                  spec={filmSpec}
                  seekTarget={seekTarget}
                  onActiveShotChange={setActiveShotIdx}
                  onQuickFixShot={(shot, errText) => {
                    setActiveShotIdx(shot.index);
                    setRightTab("regenerate");
                    void handleRegenerateShot(
                      `修复运行时错误：${errText}，保持原有动效风格并确保 frame() 无异常`,
                      shot
                    );
                  }}
                />

                {/* 底部多镜时间轴卡片 */}
                <div className="rounded-2xl border border-zinc-200/80 bg-white p-3.5">
                  <div className="mb-2.5 flex items-center justify-between">
                    <span className="text-xs font-semibold text-zinc-800">
                      多线程分镜时间轴（{shots.filter((s) => s.status === "ready").length}/
                      {shots.length} 镜就绪）
                    </span>
                    <span className="text-[11px] text-zinc-400">
                      点击分镜跳转预览或局部重绘
                    </span>
                  </div>

                  {shots.length === 0 ? (
                    <div className="flex items-center gap-2 rounded-xl bg-zinc-50 px-3 py-3 text-xs text-zinc-500">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      总导演正在规划分镜蓝图...
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                      {shots.map((sh, idx) => {
                        const isActive = idx === activeShotIdx;
                        return (
                          <button
                            key={sh.id}
                            type="button"
                            onClick={() => handleSelectShot(idx)}
                            className={`flex flex-col items-start rounded-xl border p-2.5 text-left transition ${
                              isActive
                                ? "border-zinc-900 bg-zinc-900 text-white"
                                : "border-zinc-200 bg-zinc-50/70 text-zinc-800 hover:border-zinc-300 hover:bg-white"
                            }`}
                          >
                            <div className="flex w-full items-center justify-between gap-1">
                              <span
                                className={`font-mono text-[10px] font-bold ${
                                  isActive ? "text-sky-300" : "text-zinc-400"
                                }`}
                              >
                                #{idx + 1} · {sh.durationSec.toFixed(1)}s
                              </span>
                              {sh.status === "ready" ? (
                                <CheckCircle2
                                  className={`h-3.5 w-3.5 ${
                                    isActive ? "text-emerald-400" : "text-emerald-500"
                                  }`}
                                />
                              ) : sh.status === "failed" ? (
                                <AlertCircle className="h-3.5 w-3.5 text-rose-500" />
                              ) : (
                                <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-500" />
                              )}
                            </div>
                            <span className="mt-1 line-clamp-1 text-xs font-semibold">
                              {sh.title}
                            </span>
                            <span
                              className={`mt-0.5 text-[10px] ${
                                isActive ? "text-zinc-300" : "text-zinc-400"
                              }`}
                            >
                              v{sh.revision} ·{" "}
                              {sh.status === "ready"
                                ? "就绪"
                                : sh.status === "failed"
                                  ? "失败（可免费重试）"
                                  : sh.status === "generating"
                                    ? "并发绘制中"
                                    : "排队中"}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              {/* 右侧：Overrides 隔离微调 + AI 单镜对话重绘 */}
              <div className="flex flex-col rounded-2xl border border-zinc-200/80 bg-white overflow-hidden">
                <div className="flex border-b border-zinc-200/80 p-1.5 bg-zinc-50">
                  <button
                    type="button"
                    onClick={() => setRightTab("overrides")}
                    className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold transition ${
                      rightTab === "overrides"
                        ? "bg-white text-zinc-900 shadow-sm"
                        : "text-zinc-500 hover:text-zinc-800"
                    }`}
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" />
                    微调参数（0 积分）
                  </button>
                  <button
                    type="button"
                    onClick={() => setRightTab("regenerate")}
                    className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold transition ${
                      rightTab === "regenerate"
                        ? "bg-white text-zinc-900 shadow-sm"
                        : "text-zinc-500 hover:text-zinc-800"
                    }`}
                  >
                    <Wand2 className="h-3.5 w-3.5" />
                    AI 单镜重绘
                  </button>
                </div>

                {!activeShot ? (
                  <div className="flex flex-1 items-center justify-center p-6 text-xs text-zinc-400">
                    等待首镜生成完成...
                  </div>
                ) : rightTab === "overrides" ? (
                  <div className="flex flex-1 flex-col justify-between p-4 space-y-4">
                    <div className="space-y-3.5 overflow-y-auto max-h-[430px] pr-1">
                      <div className="rounded-xl bg-zinc-50 px-3 py-2 text-[11px] text-zinc-500">
                        <strong className="text-zinc-800">Overrides 隔离层</strong>
                        ：此处修改仅作用于参数覆盖层，毫秒生效、0 积分，后续让 AI 重写本镜代码也不会冲掉你的手改内容。
                      </div>

                      {/* 镜头时长滑块 */}
                      <div>
                        <div className="mb-1 flex items-center justify-between text-xs">
                          <label className="font-medium text-zinc-700">本镜时长</label>
                          <span className="font-mono text-zinc-500">
                            {activeShot.durationSec.toFixed(1)}s
                          </span>
                        </div>
                        <input
                          type="range"
                          min={1.5}
                          max={10}
                          step={0.1}
                          value={activeShot.durationSec}
                          onChange={(e) => updateLocalDuration(Number(e.target.value))}
                          className="w-full accent-zinc-900"
                        />
                      </div>

                      {/* 按 slots 自动生成的动态控件 */}
                      {Object.entries(activeShot.slots || {}).map(([key, def]) => {
                        const currentVal =
                          activeShot.overrides?.[key] ?? def.default;
                        if (def.type === "color") {
                          return (
                            <div key={key} className="flex items-center justify-between gap-3">
                              <label className="text-xs font-medium text-zinc-700">
                                {def.label}
                              </label>
                              <div className="flex items-center gap-2">
                                <input
                                  type="color"
                                  value={String(currentVal)}
                                  onChange={(e) => updateLocalOverride(key, e.target.value)}
                                  className="h-7 w-9 cursor-pointer rounded border border-zinc-200 bg-transparent"
                                />
                                <span className="font-mono text-[11px] text-zinc-500">
                                  {String(currentVal)}
                                </span>
                              </div>
                            </div>
                          );
                        }
                        if (def.type === "number") {
                          return (
                            <div key={key}>
                              <div className="mb-1 flex items-center justify-between text-xs">
                                <label className="font-medium text-zinc-700">{def.label}</label>
                                <span className="font-mono text-zinc-500">
                                  {Number(currentVal).toFixed(1)}
                                </span>
                              </div>
                              <input
                                type="range"
                                min={def.min}
                                max={def.max}
                                step={def.step ?? 0.1}
                                value={Number(currentVal)}
                                onChange={(e) =>
                                  updateLocalOverride(key, Number(e.target.value))
                                }
                                className="w-full accent-zinc-900"
                              />
                            </div>
                          );
                        }
                        if (def.type === "boolean") {
                          return (
                            <label
                              key={key}
                              className="flex items-center justify-between text-xs font-medium text-zinc-700"
                            >
                              <span>{def.label}</span>
                              <input
                                type="checkbox"
                                checked={Boolean(currentVal)}
                                onChange={(e) => updateLocalOverride(key, e.target.checked)}
                                className="h-4 w-4 accent-zinc-900"
                              />
                            </label>
                          );
                        }
                        return (
                          <div key={key}>
                            <label className="mb-1 block text-xs font-medium text-zinc-700">
                              {def.label}
                            </label>
                            <textarea
                              rows={key === "subtitle" ? 2 : 1}
                              value={String(currentVal)}
                              onChange={(e) => updateLocalOverride(key, e.target.value)}
                              className="w-full rounded-xl border border-zinc-200 bg-zinc-50/70 px-3 py-2 text-xs text-zinc-900 outline-none focus:border-zinc-900 focus:bg-white"
                            />
                          </div>
                        );
                      })}
                    </div>

                    <button
                      type="button"
                      disabled={savingOverrides || isRunning}
                      onClick={() => void handleSaveOverrides()}
                      className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-zinc-900 py-2.5 text-xs font-semibold text-white transition hover:bg-zinc-700 disabled:opacity-40"
                    >
                      {savingOverrides ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Save className="h-3.5 w-3.5" />
                      )}
                      保存微调到云端（0 积分）
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-1 flex-col justify-between p-4 space-y-4">
                    <div className="space-y-3">
                      <div className="rounded-xl border border-zinc-200/80 bg-zinc-50 p-3 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-zinc-900">
                            当前选中：第 {activeShot.index + 1} 镜（v{activeShot.revision}）
                          </span>
                          <span className="rounded-full bg-zinc-200/80 px-2 py-0.5 text-[10px] font-medium text-zinc-700">
                            {activeShot.status === "failed"
                              ? "失败重试免费"
                              : `消耗 ${regenCost} 积分`}
                          </span>
                        </div>
                        <p className="mt-1.5 text-[11px] leading-relaxed text-zinc-500">
                          {activeShot.visualBrief}
                        </p>
                      </div>

                      <div>
                        <label className="mb-1.5 block text-xs font-semibold text-zinc-700">
                          告诉 AI 导演你想怎么改这一镜
                        </label>
                        <textarea
                          rows={4}
                          value={instruction}
                          onChange={(e) => setInstruction(e.target.value)}
                          placeholder="例：把背景换成深蓝工程蓝图网格，右边加一个动态雷达圆环，强调色改成翡翠绿..."
                          className="w-full rounded-xl border border-zinc-200 bg-zinc-50/70 p-3 text-xs text-zinc-900 outline-none focus:border-zinc-900 focus:bg-white"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <span className="text-[11px] font-medium text-zinc-400">
                          快捷导演指令
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          {QUICK_REWRITE_CHIPS.map((chip) => (
                            <button
                              key={chip}
                              type="button"
                              onClick={() => setInstruction(chip)}
                              className="rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-1 text-[11px] text-zinc-600 transition hover:border-zinc-900 hover:bg-white hover:text-zinc-900"
                            >
                              {chip}
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* 折叠式源码透视 */}
                      <div className="border-t border-zinc-100 pt-2">
                        <button
                          type="button"
                          onClick={() => setShowCode((v) => !v)}
                          className="inline-flex items-center gap-1.5 text-[11px] font-medium text-zinc-500 hover:text-zinc-900"
                        >
                          <Code2 className="h-3.5 w-3.5" />
                          {showCode ? "收起本镜 window.film 源码" : "查看本镜 window.film 源码"}
                        </button>
                        {showCode && (
                          <pre className="mt-2 max-h-40 overflow-auto rounded-xl bg-zinc-950 p-3 font-mono text-[10px] leading-relaxed text-zinc-200">
                            {activeShot.code || "// 尚未生成代码"}
                          </pre>
                        )}
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={regenerating || isRunning}
                      onClick={() => void handleRegenerateShot()}
                      className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-zinc-900 py-2.5 text-xs font-semibold text-white transition hover:bg-zinc-700 disabled:opacity-40"
                    >
                      {regenerating ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <RefreshCw className="h-3.5 w-3.5" />
                      )}
                      {activeShot.status === "failed"
                        ? "免费重试修复这一镜"
                        : `仅重绘第 ${activeShot.index + 1} 镜（保留其余镜头与手改）`}
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
