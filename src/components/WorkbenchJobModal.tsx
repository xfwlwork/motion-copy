"use client";

import { useDeferredValue, useEffect, useRef, useState } from "react";
import { Clock, Loader2, Save, X } from "lucide-react";
import {
  isDirectorFilmSpec,
  isDirectorTemplateId,
  type WorkbenchJobRecord,
  type WorkbenchSceneSpec,
} from "@/types/template";
import { apiFetch } from "@/lib/api-client";
import { MotionCanvasPlayer } from "@/components/MotionCanvasPlayer";
import { DirectorJobModal } from "@/components/DirectorJobModal";
import {
  formatElapsedDuration,
  formatFullDateTime,
  formatRelativeTime,
} from "@/lib/time-format";

interface WorkbenchJobModalProps {
  jobId: number | null;
  initialJob?: WorkbenchJobRecord | null;
  onClose: () => void;
  onSaved?: (updated: WorkbenchJobRecord) => void;
  onToast?: (msg: string) => void;
}

function cloneSpec(spec: WorkbenchSceneSpec): WorkbenchSceneSpec {
  if (typeof structuredClone === "function") {
    return structuredClone(spec);
  }
  return JSON.parse(JSON.stringify(spec)) as WorkbenchSceneSpec;
}

export function WorkbenchJobModal({
  jobId,
  initialJob,
  onClose,
  onSaved,
  onToast,
}: WorkbenchJobModalProps) {
  const [job, setJob] = useState<WorkbenchJobRecord | null>(initialJob ?? null);
  const [editingSpec, setEditingSpec] = useState<WorkbenchSceneSpec | null>(
    null
  );
  // 延迟向 Canvas 播放器同步编辑态，保证快速中文打字与拖色盘 0 卡顿
  const deferredSpec = useDeferredValue(editingSpec);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activeSceneIdx, setActiveSceneIdx] = useState<number>(0);
  const [seekTarget, setSeekTarget] = useState<{
    sceneIdx: number;
    nonce: number;
  } | null>(null);
  const [savingSpec, setSavingSpec] = useState(false);

  const initialJobRef = useRef(initialJob);
  initialJobRef.current = initialJob;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const isDirectorJob =
    isDirectorTemplateId(job?.template_id) ||
    isDirectorTemplateId(initialJob?.template_id) ||
    isDirectorFilmSpec(job?.scene_spec) ||
    isDirectorFilmSpec(initialJob?.scene_spec);

  // 仅在切换 jobId 时初始化，避免保存回调更新 initialJob 引用时重复深拷贝并跳回第一幕
  useEffect(() => {
    if (jobId === null) {
      setJob(null);
      setEditingSpec(null);
      setErrorMsg(null);
      setLoading(false);
      return;
    }

    const init = initialJobRef.current;
    if (
      init &&
      init.id === jobId &&
      (isDirectorTemplateId(init.template_id) || isDirectorFilmSpec(init.scene_spec))
    ) {
      setJob(init);
      setEditingSpec(null);
      setLoading(false);
      return;
    }

    const ctrl = new AbortController();
    setActiveSceneIdx(0);
    setSeekTarget(null);
    setErrorMsg(null);

    if (init && init.id === jobId && init.scene_spec && !isDirectorFilmSpec(init.scene_spec)) {
      setJob(init);
      setEditingSpec(cloneSpec(init.scene_spec));
      setLoading(false);
      return;
    }

    setJob(init && init.id === jobId ? init : null);
    setEditingSpec(null);
    setLoading(true);

    apiFetch<WorkbenchJobRecord>(`/workbench/jobs/${jobId}`, {
      signal: ctrl.signal,
    })
      .then((detail) => {
        if (ctrl.signal.aborted) return;
        setJob(detail);
        if (isDirectorTemplateId(detail.template_id) || isDirectorFilmSpec(detail.scene_spec)) {
          return;
        }
        if (detail.scene_spec) {
          setEditingSpec(cloneSpec(detail.scene_spec));
        } else {
          setErrorMsg("该作品暂未生成可编辑的分镜数据");
        }
      })
      .catch((err) => {
        if (ctrl.signal.aborted) return;
        setErrorMsg(err instanceof Error ? err.message : "加载作品详情失败");
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoading(false);
      });

    return () => {
      ctrl.abort();
    };
  }, [jobId]);

  useEffect(() => {
    if (jobId === null || isDirectorJob) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseRef.current();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [jobId, isDirectorJob]);

  if (jobId === null) return null;

  if (isDirectorJob) {
    return (
      <DirectorJobModal
        jobId={jobId}
        initialJob={job ?? initialJob}
        onClose={onClose}
        onSaved={onSaved}
        onToast={onToast}
      />
    );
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
    field:
      | "kicker"
      | "headline"
      | "subtitle"
      | "metricValue"
      | "leftLabel"
      | "leftText"
      | "rightLabel"
      | "rightText",
    value: string
  ) {
    setEditingSpec((prev) => {
      if (!prev) return prev;
      const nextScenes = prev.scenes.map((s, i) => {
        if (i !== idx) return s;
        if (field === "leftText") {
          return { ...s, leftText: value, subtitle: value };
        }
        if (field === "rightText") {
          return { ...s, rightText: value, headline: value };
        }
        return { ...s, [field]: value };
      });
      return { ...prev, scenes: nextScenes };
    });
  }

  async function handleSaveEditedSpec() {
    if (!job || !editingSpec) return;
    setSavingSpec(true);
    try {
      const updated = await apiFetch<WorkbenchJobRecord>(
        `/workbench/jobs/${job.id}/spec`,
        {
          method: "PATCH",
          body: JSON.stringify({ scene_spec: editingSpec }),
        }
      );
      setJob(updated);
      onSaved?.(updated);
      onToast?.("已保存修改");
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : "保存失败");
    } finally {
      setSavingSpec(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="在线预览与改字"
      onClick={onClose}
    >
      <div
        className="mc-card flex max-h-[92vh] w-full max-w-[1080px] flex-col overflow-hidden rounded-[26px] text-[var(--mc-ink)] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--mc-border)]/70 px-6 py-4">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="mc-index-badge">
              {String(jobId).padStart(2, "0")}
            </span>
            <h3 className="text-sm font-bold">
              {editingSpec?.templateName ?? job?.template_name ?? "加载作品中..."}
            </h3>
            {editingSpec && (
              <span className="rounded-full bg-[var(--mc-surface-muted)] px-2.5 py-0.5 font-mono text-[10px] font-medium text-[var(--mc-ink-muted)] tabular-nums">
                {editingSpec.resolution ?? "720p"} · {editingSpec.width}×
                {editingSpec.height} · {editingSpec.totalDurationSec.toFixed(1)}s
              </span>
            )}
            {job?.created_at && (
              <span
                title={`创建时间：${formatFullDateTime(job.created_at)}${job.finished_at ? `\n完成时间：${formatFullDateTime(job.finished_at)}` : ""}`}
                className="inline-flex items-center gap-1 font-mono text-[11px] text-[var(--mc-ink-muted)] tabular-nums"
              >
                <Clock className="h-3 w-3" />
                {formatRelativeTime(job.finished_at ?? job.created_at)}
                {(() => {
                  const elapsed = formatElapsedDuration(
                    job.started_at,
                    job.finished_at
                  );
                  return elapsed ? ` · 耗时 ${elapsed}` : "";
                })()}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            {editingSpec && (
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
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭"
              className="cursor-pointer rounded-full p-1.5 text-[var(--mc-ink-muted)] hover:bg-[var(--mc-surface-muted)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {loading ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 py-24 text-xs text-[var(--mc-ink-muted)]">
            <Loader2 className="h-5 w-5 animate-spin" />
            <span>正在加载分镜数据...</span>
          </div>
        ) : errorMsg || !editingSpec ? (
          <div className="flex flex-1 items-center justify-center py-20 text-xs text-rose-500">
            {errorMsg ?? "无法加载该作品"}
          </div>
        ) : (
          <div className="grid flex-1 gap-6 overflow-y-auto p-6 lg:grid-cols-12">
            <div className="lg:col-span-7">
              <MotionCanvasPlayer
                spec={deferredSpec ?? editingSpec}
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
                      placeholder={
                        editingSpec.templateId === "pixel-dialogue"
                          ? "角色名"
                          : editingSpec.templateId === "story-timeline"
                            ? "节点标签（如 STEP 01 / 2026）"
                            : editingSpec.templateId === "audiogram-wave"
                              ? "播客期号（如 EP.01）"
                              : "角标"
                      }
                      className="w-full rounded-xl border border-[var(--mc-border)] bg-[var(--mc-surface)] px-2.5 py-1.5 text-xs focus:border-[var(--mc-ink)] focus:outline-none"
                    />
                    {editingSpec.templateId === "split-comparison" ? (
                      <>
                        <input
                          type="text"
                          value={scene.leftText ?? scene.subtitle ?? ""}
                          onChange={(e) =>
                            updateSceneField(idx, "leftText", e.target.value)
                          }
                          placeholder="左栏（旧方案 / 痛点）"
                          className="w-full rounded-xl border border-[var(--mc-border)] bg-[var(--mc-surface)] px-2.5 py-1.5 text-xs focus:border-[var(--mc-ink)] focus:outline-none"
                        />
                        <input
                          type="text"
                          value={scene.rightText ?? scene.headline ?? ""}
                          onChange={(e) =>
                            updateSceneField(idx, "rightText", e.target.value)
                          }
                          placeholder="右栏（新方案 / 亮点）"
                          className="w-full rounded-xl border border-[var(--mc-border)] bg-[var(--mc-surface)] px-2.5 py-1.5 text-xs font-semibold focus:border-[var(--mc-ink)] focus:outline-none"
                        />
                      </>
                    ) : (
                      <>
                        <input
                          type="text"
                          value={scene.headline}
                          onChange={(e) =>
                            updateSceneField(idx, "headline", e.target.value)
                          }
                          placeholder={
                            editingSpec.templateId === "pixel-dialogue"
                              ? "对话前半句"
                              : editingSpec.templateId === "audiogram-wave"
                                ? "播客金句主标题"
                                : "主标题"
                          }
                          className="w-full rounded-xl border border-[var(--mc-border)] bg-[var(--mc-surface)] px-2.5 py-1.5 text-xs font-semibold focus:border-[var(--mc-ink)] focus:outline-none"
                        />
                        <input
                          type="text"
                          value={scene.subtitle}
                          onChange={(e) =>
                            updateSceneField(idx, "subtitle", e.target.value)
                          }
                          placeholder={
                            editingSpec.templateId === "pixel-dialogue"
                              ? "对话后半句（可选）"
                              : editingSpec.templateId === "audiogram-wave"
                                ? "同步字幕文案"
                                : "副文案"
                          }
                          className="w-full rounded-xl border border-[var(--mc-border)] bg-[var(--mc-surface)] px-2.5 py-1.5 text-xs focus:border-[var(--mc-ink)] focus:outline-none"
                        />
                      </>
                    )}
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
        )}
      </div>
    </div>
  );
}
