"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ChevronDown,
  Download,
  FileCode,
  FileText,
  Film,
  Image as ImageIcon,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  X,
} from "lucide-react";
import type { WorkbenchScene, WorkbenchSceneSpec } from "@/types/template";
import {
  buildSrtFromSpec,
  encodeGif89a,
  pickSupportedVideoMime,
  quantizeRgbaToPalette,
  triggerBlobDownload,
  type ExportFormat,
} from "@/lib/export-encoders";
import {
  drawMotionFrame,
  locateMotionSceneIndex,
} from "@/lib/motion-canvas-renderer";

const EXPORT_OPTIONS: Array<{
  id: ExportFormat;
  label: string;
  tag: string;
  icon: typeof Film;
}> = [
  { id: "mp4", label: "MP4", tag: "通用视频", icon: Film },
  { id: "webm", label: "WebM", tag: "高清视频", icon: Film },
  { id: "gif", label: "GIF", tag: "循环动图", icon: Sparkles },
  { id: "png", label: "PNG", tag: "当前帧封面", icon: ImageIcon },
  { id: "srt", label: "SRT", tag: "时间轴字幕", icon: FileText },
  { id: "json", label: "JSON", tag: "分镜工程", icon: FileCode },
];

interface MotionCanvasPlayerProps {
  spec: WorkbenchSceneSpec;
  seekTarget?: { sceneIdx: number; nonce: number } | null;
  onActiveSceneChange?: (idx: number) => void;
}

export function MotionCanvasPlayer({
  spec,
  seekTarget,
  onActiveSceneChange,
}: MotionCanvasPlayerProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const refImgRef = useRef<HTMLImageElement | null>(null);

  // 高频时间轴由 ref 驱动，避免 60fps 反复触发 React 重渲染
  const timeRef = useRef<number>(0);
  const lastSceneIdxRef = useRef<number>(-1);
  const scenesRef = useRef<WorkbenchScene[]>(spec.scenes);
  scenesRef.current = spec.scenes;
  const onSceneChangeRef = useRef(onActiveSceneChange);
  onSceneChangeRef.current = onActiveSceneChange;

  const [playing, setPlaying] = useState(true);
  const [uiTime, setUiTime] = useState(0);
  const [refImgVersion, setRefImgVersion] = useState(0);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [exportingFormat, setExportingFormat] = useState<ExportFormat | null>(
    null
  );
  const [exportProgress, setExportProgress] = useState(0);
  const [exportStatus, setExportStatus] = useState<{
    kind: "ok" | "error";
    text: string;
  } | null>(null);
  const cancelExportRef = useRef(false);
  const exportMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!exportMenuOpen) return;
    function onDocClick(e: MouseEvent) {
      if (
        exportMenuRef.current &&
        !exportMenuRef.current.contains(e.target as Node)
      ) {
        setExportMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [exportMenuOpen]);

  const totalDur = Math.max(1, spec.totalDurationSec || 6);

  // 加载参考图片并在完成后主动触发重绘
  useEffect(() => {
    if (!spec.referenceImageUrl) {
      refImgRef.current = null;
      setRefImgVersion((v) => v + 1);
      return;
    }
    let cancelled = false;
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      if (cancelled) return;
      refImgRef.current = img;
      setRefImgVersion((v) => v + 1);
    };
    img.onerror = () => {
      if (cancelled) return;
      refImgRef.current = null;
      setRefImgVersion((v) => v + 1);
    };
    img.src = spec.referenceImageUrl;
    return () => {
      cancelled = true;
    };
  }, [spec.referenceImageUrl]);

  const locateSceneIndex = useCallback(
    (t: number): number => locateMotionSceneIndex(spec.scenes, t),
    [spec.scenes]
  );

  const drawFrame = useCallback(
    (t: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      drawMotionFrame(canvas, spec, t, {
        refImg: refImgRef.current,
        showProgressBar: true,
        showWatermark: true,
      });
    },
    // refImgVersion 用于参考图异步加载完成后触发重绘
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [spec, refImgVersion]
  );

  // 外部显式点击某幕时跳转并暂停定格
  useEffect(() => {
    if (!seekTarget) return;
    const target = scenesRef.current[seekTarget.sceneIdx];
    if (target) {
      const nextT = target.startSec + Math.min(1.05, target.durationSec * 0.45);
      timeRef.current = nextT;
      lastSceneIdxRef.current = seekTarget.sceneIdx;
      setPlaying(false);
      setUiTime(nextT);
      drawFrame(nextT);
    }
  }, [seekTarget, drawFrame]);

  // 当 spec 内容修改或参考图加载完成时，立即在当前时间原地重绘（不触发跳帧）
  useEffect(() => {
    drawFrame(timeRef.current);
  }, [drawFrame]);

  // 60fps 零 React 重渲染直绘播放循环（滑块与秒数每 80ms 节流同步一次）
  useEffect(() => {
    if (!playing) return;
    let rafId = 0;
    let lastTs = performance.now();
    let lastUiSync = lastTs;

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0, (now - lastTs) / 1000));
      lastTs = now;
      let next = timeRef.current + dt;
      if (next >= totalDur) next = 0;
      timeRef.current = next;

      drawFrame(next);

      const idx = locateSceneIndex(next);
      if (idx !== lastSceneIdxRef.current) {
        lastSceneIdxRef.current = idx;
        onSceneChangeRef.current?.(idx);
      }

      if (now - lastUiSync >= 80) {
        lastUiSync = now;
        setUiTime(next);
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [playing, totalDur, drawFrame, locateSceneIndex]);

  const showExportStatus = useCallback((kind: "ok" | "error", text: string) => {
    setExportStatus({ kind, text });
    setTimeout(() => {
      setExportStatus((cur) => (cur?.text === text ? null : cur));
    }, 3200);
  }, []);

  // 多格式统一导出：MP4 / WebM / GIF / PNG / SRT / JSON
  async function handleExport(format: ExportFormat) {
    if (exportingFormat) return;
    setExportMenuOpen(false);
    setExportStatus(null);

    const canvas = canvasRef.current;
    const baseName = `${spec.templateId}-${Date.now()}`;

    // 1. 瞬时格式：PNG 当前帧 / SRT 字幕 / JSON 分镜
    if (format === "png") {
      if (!canvas) return;
      drawFrame(timeRef.current);
      canvas.toBlob((blob) => {
        if (!blob) {
          showExportStatus("error", "PNG 导出失败");
          return;
        }
        triggerBlobDownload(blob, `${baseName}.png`);
        showExportStatus("ok", "已导出 PNG 当前帧");
      }, "image/png");
      return;
    }

    if (format === "srt") {
      const srt = buildSrtFromSpec(spec);
      const blob = new Blob([`\uFEFF${srt}`], {
        type: "text/plain;charset=utf-8",
      });
      triggerBlobDownload(blob, `${baseName}.srt`);
      showExportStatus("ok", "已导出 SRT 字幕");
      return;
    }

    if (format === "json") {
      const blob = new Blob([JSON.stringify(spec, null, 2)], {
        type: "application/json;charset=utf-8",
      });
      triggerBlobDownload(blob, `${baseName}.json`);
      showExportStatus("ok", "已导出 JSON 分镜");
      return;
    }

    // 2. GIF 动图（纯前端 GIF89a + LZW，最长边 <= 480px，10fps）
    if (format === "gif") {
      if (!canvas) return;
      cancelExportRef.current = false;
      setExportingFormat("gif");
      setExportProgress(0);
      setPlaying(false);
      const savedTime = timeRef.current;
      try {
        const scale = Math.min(1, 480 / Math.max(spec.width, spec.height));
        const gw = Math.max(16, Math.round(spec.width * scale));
        const gh = Math.max(16, Math.round(spec.height * scale));
        const off = document.createElement("canvas");
        off.width = gw;
        off.height = gh;
        const octx = off.getContext("2d", { willReadFrequently: true });
        if (!octx) throw new Error("Canvas 上下文不可用");

        const fps = 10;
        const totalFrames = Math.max(2, Math.ceil(totalDur * fps));
        const quantizedFrames: Uint8Array[] = [];

        for (let f = 0; f < totalFrames; f++) {
          if (cancelExportRef.current) {
            showExportStatus("ok", "已取消导出");
            return;
          }
          drawFrame(Math.min(totalDur - 0.01, f / fps));
          octx.drawImage(canvas, 0, 0, gw, gh);
          const imgData = octx.getImageData(0, 0, gw, gh).data;
          quantizedFrames.push(quantizeRgbaToPalette(imgData));
          setExportProgress(Math.round(((f + 1) / totalFrames) * 85));
          // 让出主线程以实时刷新进度并响应取消按钮
          await new Promise((r) => setTimeout(r, 0));
        }

        if (cancelExportRef.current) {
          showExportStatus("ok", "已取消导出");
          return;
        }

        const gifBytes = encodeGif89a(gw, gh, quantizedFrames, Math.round(100 / fps));
        setExportProgress(100);
        const blob = new Blob([gifBytes.buffer as ArrayBuffer], {
          type: "image/gif",
        });
        triggerBlobDownload(blob, `${baseName}.gif`);
        showExportStatus("ok", `已导出 GIF（${gw}×${gh}）`);
      } catch {
        showExportStatus("error", "GIF 编码失败，请重试");
      } finally {
        timeRef.current = savedTime;
        drawFrame(savedTime);
        setExportingFormat(null);
        setExportProgress(0);
        setPlaying(true);
      }
      return;
    }

    // 3. MP4 / WebM 视频（浏览器原生 MediaRecorder 30fps）
    if (!canvas || typeof MediaRecorder === "undefined") {
      showExportStatus("error", "当前浏览器不支持视频录制，请使用 Chrome / Edge");
      return;
    }
    const mimeType = pickSupportedVideoMime(format);
    if (!mimeType) {
      showExportStatus(
        "error",
        format === "mp4"
          ? "当前浏览器暂不支持原生 MP4 录制，请改选 WebM 或 GIF"
          : "当前浏览器不支持 WebM 录制"
      );
      return;
    }

    cancelExportRef.current = false;
    setExportingFormat(format);
    setExportProgress(0);
    setPlaying(false);
    const savedTime = timeRef.current;

    try {
      const fps = 30;
      const stream = canvas.captureStream(fps);
      const recorder = new MediaRecorder(stream, {
        mimeType,
        videoBitsPerSecond: 5_000_000,
      });
      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };

      const donePromise = new Promise<Blob>((resolve) => {
        recorder.onstop = () => resolve(new Blob(chunks, { type: mimeType }));
      });

      recorder.start();
      const totalFrames = Math.max(1, Math.ceil(totalDur * fps));
      for (let f = 0; f <= totalFrames; f++) {
        if (cancelExportRef.current) {
          recorder.stop();
          await donePromise;
          showExportStatus("ok", "已取消导出");
          return;
        }
        drawFrame(Math.min(totalDur, f / fps));
        if (f % 4 === 0 || f === totalFrames) {
          setExportProgress(Math.round((f / totalFrames) * 100));
        }
        await new Promise((r) => setTimeout(r, 1000 / fps));
      }
      recorder.stop();
      const blob = await donePromise;
      triggerBlobDownload(blob, `${baseName}.${format}`);
      showExportStatus("ok", `已导出 ${format.toUpperCase()} 视频`);
    } catch {
      showExportStatus("error", `${format.toUpperCase()} 录制失败，请改选 WebM`);
    } finally {
      timeRef.current = savedTime;
      drawFrame(savedTime);
      setExportingFormat(null);
      setExportProgress(0);
      setPlaying(true);
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-center overflow-hidden rounded-[20px] bg-[#0B0E14]">
        <canvas
          ref={canvasRef}
          width={spec.width}
          height={spec.height}
          className={
            spec.aspectRatio === "9:16"
              ? "max-h-[460px] w-auto object-contain"
              : spec.aspectRatio === "1:1"
                ? "max-h-[420px] w-auto object-contain"
                : "h-auto max-h-[380px] w-full object-contain"
          }
        />
      </div>

      {/* 播放与时间轴控制条 */}
      <div className="flex flex-wrap items-center gap-2.5 rounded-2xl bg-[var(--mc-surface-muted)] px-3.5 py-2.5">
        <button
          type="button"
          onClick={() => setPlaying((p) => !p)}
          aria-label={playing ? "暂停" : "播放"}
          className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full bg-[var(--mc-ink)] text-[var(--mc-surface)]"
        >
          {playing ? (
            <Pause className="h-3.5 w-3.5" />
          ) : (
            <Play className="h-3.5 w-3.5 translate-x-[0.5px]" />
          )}
        </button>

        <button
          type="button"
          onClick={() => {
            timeRef.current = 0;
            setUiTime(0);
            drawFrame(0);
            setPlaying(true);
          }}
          aria-label="重播"
          className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full border border-[var(--mc-border)] bg-[var(--mc-surface)] text-[var(--mc-ink)]"
        >
          <RotateCcw className="h-3.5 w-3.5" />
        </button>

        <input
          type="range"
          min={0}
          max={totalDur}
          step={0.05}
          value={uiTime}
          onChange={(e) => {
            setPlaying(false);
            const nextT = Number(e.target.value);
            timeRef.current = nextT;
            setUiTime(nextT);
            drawFrame(nextT);
            const idx = locateSceneIndex(nextT);
            lastSceneIdxRef.current = idx;
            onActiveSceneChange?.(idx);
          }}
          aria-label="时间轴"
          className="mc-slider flex-1"
        />

        <span className="tabular-nums font-mono text-[11px] text-[var(--mc-ink-muted)]">
          {uiTime.toFixed(1)}s / {totalDur.toFixed(1)}s
        </span>

        <div ref={exportMenuRef} className="relative flex items-center gap-1.5">
          {exportingFormat ? (
            <>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--mc-ink)] px-3.5 py-1.5 font-mono text-xs font-semibold text-[var(--mc-surface)] tabular-nums">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                {exportingFormat.toUpperCase()} {exportProgress}%
              </span>
              <button
                type="button"
                onClick={() => {
                  cancelExportRef.current = true;
                }}
                aria-label="取消导出"
                className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border border-[var(--mc-border)] bg-[var(--mc-surface)] text-[var(--mc-ink-muted)] hover:text-rose-600"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => setExportMenuOpen((v) => !v)}
              aria-expanded={exportMenuOpen}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[var(--mc-ink)] px-3.5 py-1.5 text-xs font-semibold text-[var(--mc-surface)] transition hover:opacity-90"
            >
              <Download className="h-3.5 w-3.5" />
              导出
              <ChevronDown className="h-3.5 w-3.5 opacity-75" />
            </button>
          )}

          {exportMenuOpen && !exportingFormat && (
            <div className="mc-card absolute bottom-full right-0 z-30 mb-2 w-48 overflow-hidden rounded-2xl p-1.5 text-[var(--mc-ink)] shadow-xl">
              {EXPORT_OPTIONS.map((opt) => {
                const Icon = opt.icon;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => void handleExport(opt.id)}
                    className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs transition hover:bg-[var(--mc-surface-muted)]"
                  >
                    <span className="inline-flex items-center gap-2 font-semibold">
                      <Icon className="h-3.5 w-3.5 text-[var(--mc-ink-muted)]" />
                      {opt.label}
                    </span>
                    <span className="text-[10px] text-[var(--mc-ink-muted)]">
                      {opt.tag}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {exportStatus && (
        <div
          className={`rounded-xl px-3 py-2 text-xs ${
            exportStatus.kind === "error"
              ? "bg-rose-50 text-rose-600"
              : "bg-emerald-50 text-emerald-700"
          }`}
        >
          {exportStatus.text}
        </div>
      )}
    </div>
  );
}
