"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
import type { ExportFormat } from "@/lib/export-encoders";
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

/** 计算与预览视口匹配的物理画布尺寸，避免在 400px 预览框中超采样绘制 1080p */
function computePreviewResolution(
  spec: WorkbenchSceneSpec,
  dpr: number
): { width: number; height: number } {
  const safeDpr = Math.max(1, Math.min(2, dpr || 1));
  const maxCssH =
    spec.aspectRatio === "9:16"
      ? 460
      : spec.aspectRatio === "1:1"
        ? 420
        : 380;
  const targetH = Math.min(spec.height, Math.round(maxCssH * safeDpr));
  const ratio = spec.width / Math.max(1, spec.height);
  const targetW = Math.min(spec.width, Math.max(16, Math.round(targetH * ratio)));
  return {
    width: Math.max(16, targetW & ~1),
    height: Math.max(16, targetH & ~1),
  };
}

export function MotionCanvasPlayer({
  spec,
  seekTarget,
  onActiveSceneChange,
}: MotionCanvasPlayerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sliderRef = useRef<HTMLInputElement>(null);
  const clockRef = useRef<HTMLSpanElement>(null);
  const refImgRef = useRef<HTMLImageElement | null>(null);

  // 高频时间轴与最新 spec 全部由 ref 驱动，播放期 0 次 React 重渲染
  const specRef = useRef<WorkbenchSceneSpec>(spec);
  specRef.current = spec;
  const timeRef = useRef<number>(0);
  const lastSceneIdxRef = useRef<number>(-1);
  const scenesRef = useRef<WorkbenchScene[]>(spec.scenes);
  scenesRef.current = spec.scenes;
  const onSceneChangeRef = useRef(onActiveSceneChange);
  onSceneChangeRef.current = onActiveSceneChange;

  const [playing, setPlaying] = useState(true);
  const [inView, setInView] = useState(true);
  const [docVisible, setDocVisible] = useState(true);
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
  const statusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const exportMenuRef = useRef<HTMLDivElement>(null);

  const totalDur = Math.max(1, spec.totalDurationSec || 6);
  const previewSize = useMemo(
    () =>
      computePreviewResolution(
        spec,
        typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1.5
      ),
    [spec.width, spec.height, spec.aspectRatio]
  );

  // 卸载清理导出状态定时器
  useEffect(() => {
    return () => {
      if (statusTimerRef.current) clearTimeout(statusTimerRef.current);
    };
  }, []);

  // 监听页面可见性与视口交叉状态：后台或滚出视口时自动停 rAF
  useEffect(() => {
    const onVisibility = () => setDocVisible(!document.hidden);
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]) setInView(entries[0].isIntersecting);
      },
      { rootMargin: "120px" }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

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

  // 直接更新进度条与时钟 DOM，避免播放期间触发 React 重渲染
  const syncTimelineDom = useCallback((t: number, dur: number) => {
    if (sliderRef.current) {
      sliderRef.current.value = String(t);
    }
    if (clockRef.current) {
      clockRef.current.textContent = `${t.toFixed(1)}s / ${dur.toFixed(1)}s`;
    }
  }, []);

  const drawFrame = useCallback((t: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    drawMotionFrame(canvas, specRef.current, t, {
      refImg: refImgRef.current,
      showProgressBar: true,
      showWatermark: true,
    });
  }, []);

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

  // 外部显式点击某幕时跳转并暂停定格
  useEffect(() => {
    if (!seekTarget) return;
    const target = scenesRef.current[seekTarget.sceneIdx];
    if (target) {
      const nextT = target.startSec + Math.min(1.05, target.durationSec * 0.45);
      timeRef.current = nextT;
      lastSceneIdxRef.current = seekTarget.sceneIdx;
      setPlaying(false);
      syncTimelineDom(nextT, Math.max(1, specRef.current.totalDurationSec || 6));
      drawFrame(nextT);
    }
  }, [seekTarget, drawFrame, syncTimelineDom]);

  // spec 或参考图更新时，合并到下一帧原地重绘（不拆建播放 rAF 循环）
  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      const clampedT = Math.min(timeRef.current, totalDur);
      timeRef.current = clampedT;
      syncTimelineDom(clampedT, totalDur);
      drawFrame(clampedT);
    });
    return () => cancelAnimationFrame(raf);
  }, [spec, refImgVersion, previewSize, totalDur, drawFrame, syncTimelineDom]);

  // 60fps 零 React 重渲染播放循环（仅在播放中 + 视口内 + 前台标签页运行）
  useEffect(() => {
    if (!playing || !inView || !docVisible || exportingFormat) return;
    let rafId = 0;
    let lastTs = performance.now();
    let lastUiSync = 0;

    const tick = (now: number) => {
      const curSpec = specRef.current;
      const curDur = Math.max(1, curSpec.totalDurationSec || 6);
      const dt = Math.min(0.05, Math.max(0, (now - lastTs) / 1000));
      lastTs = now;
      let next = timeRef.current + dt;
      if (next >= curDur) next = 0;
      timeRef.current = next;

      drawFrame(next);

      const idx = locateMotionSceneIndex(curSpec.scenes, next);
      if (idx !== lastSceneIdxRef.current) {
        lastSceneIdxRef.current = idx;
        onSceneChangeRef.current?.(idx);
      }

      if (now - lastUiSync >= 80) {
        lastUiSync = now;
        syncTimelineDom(next, curDur);
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [playing, inView, docVisible, exportingFormat, drawFrame, syncTimelineDom]);

  const showExportStatus = useCallback((kind: "ok" | "error", text: string) => {
    setExportStatus({ kind, text });
    if (statusTimerRef.current) clearTimeout(statusTimerRef.current);
    statusTimerRef.current = setTimeout(() => {
      setExportStatus((cur) => (cur?.text === text ? null : cur));
    }, 3400);
  }, []);

  // 使用 Web Worker 流式编码 GIF（不可用时无缝降级为主线程流式分块编码）
  async function encodeGifWithWorkerOrFallback(
    off: HTMLCanvasElement,
    octx: CanvasRenderingContext2D,
    gw: number,
    gh: number,
    fps: number,
    curSpec: WorkbenchSceneSpec,
    curDur: number
  ): Promise<Blob | null> {
    const totalFrames = Math.max(2, Math.ceil(curDur * fps));
    const delayCs = Math.round(100 / fps);

    // 优先 Web Worker 零拷贝移交帧像素，彻底释放主线程
    if (typeof Worker !== "undefined") {
      let worker: Worker | null = null;
      try {
        worker = new Worker(
          new URL("../lib/gif-encoder.worker.ts", import.meta.url),
          { type: "module" }
        );
        const w = worker;
        const sendAndWait = <T,>(
          payload: unknown,
          expectType: string,
          transfer?: Transferable[]
        ) =>
          new Promise<T>((resolve, reject) => {
            const onMsg = (ev: MessageEvent) => {
              if (ev.data?.type === "error") {
                cleanup();
                reject(new Error(ev.data.message || "GIF Worker error"));
              } else if (ev.data?.type === expectType) {
                cleanup();
                resolve(ev.data as T);
              }
            };
            const onErr = (err: ErrorEvent) => {
              cleanup();
              reject(err.error || new Error(err.message));
            };
            const cleanup = () => {
              w.removeEventListener("message", onMsg);
              w.removeEventListener("error", onErr);
            };
            w.addEventListener("message", onMsg);
            w.addEventListener("error", onErr);
            if (transfer && transfer.length > 0) {
              w.postMessage(payload, transfer);
            } else {
              w.postMessage(payload);
            }
          });

        await sendAndWait({ type: "init", width: gw, height: gh, delayCs }, "ready");

        for (let f = 0; f < totalFrames; f++) {
          if (cancelExportRef.current) {
            w.terminate();
            return null;
          }
          drawMotionFrame(off, curSpec, Math.min(curDur - 0.01, f / fps), {
            refImg: refImgRef.current,
            showProgressBar: true,
            showWatermark: true,
          });
          const rgba = octx.getImageData(0, 0, gw, gh).data;
          const rgbaBuffer = rgba.buffer;
          await sendAndWait(
            { type: "frame", index: f, rgbaBuffer },
            "frame_done",
            [rgbaBuffer]
          );
          setExportProgress(Math.round(((f + 1) / totalFrames) * 96));
        }

        if (cancelExportRef.current) {
          w.terminate();
          return null;
        }
        const done = await sendAndWait<{ blob: Blob }>({ type: "finish" }, "done");
        w.terminate();
        return done.blob;
      } catch {
        worker?.terminate();
        // 回退至主线程优化版流式编码
      }
    }

    const { createGifStreamEncoder } = await import("@/lib/export-encoders");
    const encoder = createGifStreamEncoder(gw, gh, delayCs);
    for (let f = 0; f < totalFrames; f++) {
      if (cancelExportRef.current) return null;
      drawMotionFrame(off, curSpec, Math.min(curDur - 0.01, f / fps), {
        refImg: refImgRef.current,
        showProgressBar: true,
        showWatermark: true,
      });
      const imgData = octx.getImageData(0, 0, gw, gh).data;
      encoder.addRgbaFrame(imgData);
      setExportProgress(Math.round(((f + 1) / totalFrames) * 96));
      await new Promise((r) => setTimeout(r, 0));
    }
    if (cancelExportRef.current) return null;
    return encoder.finishBlob();
  }

  // 多格式统一导出：MP4 / WebM / GIF / PNG / SRT / JSON（按需懒加载编码器）
  async function handleExport(format: ExportFormat) {
    if (exportingFormat) return;
    setExportMenuOpen(false);
    setExportStatus(null);

    const curSpec = specRef.current;
    const curDur = Math.max(1, curSpec.totalDurationSec || 6);
    const baseName = `${curSpec.templateId}-${Date.now()}`;
    const encoders = await import("@/lib/export-encoders");

    // 1. 瞬时格式：PNG 当前帧（独立目标分辨率离屏导出）/ SRT 字幕 / JSON 分镜
    if (format === "png") {
      const off = document.createElement("canvas");
      off.width = curSpec.width;
      off.height = curSpec.height;
      drawMotionFrame(off, curSpec, timeRef.current, {
        refImg: refImgRef.current,
        showProgressBar: true,
        showWatermark: true,
      });
      off.toBlob((blob) => {
        if (!blob) {
          showExportStatus("error", "PNG 导出失败");
          return;
        }
        encoders.triggerBlobDownload(blob, `${baseName}.png`);
        showExportStatus("ok", `已导出 PNG 封面（${curSpec.width}×${curSpec.height}）`);
      }, "image/png");
      return;
    }

    if (format === "srt") {
      const srt = encoders.buildSrtFromSpec(curSpec);
      const blob = new Blob([`\uFEFF${srt}`], {
        type: "text/plain;charset=utf-8",
      });
      encoders.triggerBlobDownload(blob, `${baseName}.srt`);
      showExportStatus("ok", "已导出 SRT 字幕");
      return;
    }

    if (format === "json") {
      const blob = new Blob([JSON.stringify(curSpec, null, 2)], {
        type: "application/json;charset=utf-8",
      });
      encoders.triggerBlobDownload(blob, `${baseName}.json`);
      showExportStatus("ok", "已导出 JSON 分镜");
      return;
    }

    // 2. GIF 动图（480p 直接离屏渲染 + Web Worker 流式 LZW 零阻塞）
    if (format === "gif") {
      cancelExportRef.current = false;
      setExportingFormat("gif");
      setExportProgress(0);
      setPlaying(false);
      try {
        const scale = Math.min(1, 480 / Math.max(curSpec.width, curSpec.height));
        const gw = Math.max(16, Math.round(curSpec.width * scale));
        const gh = Math.max(16, Math.round(curSpec.height * scale));
        const off = document.createElement("canvas");
        off.width = gw;
        off.height = gh;
        const octx = off.getContext("2d", { willReadFrequently: true });
        if (!octx) throw new Error("Canvas 上下文不可用");

        const blob = await encodeGifWithWorkerOrFallback(
          off,
          octx,
          gw,
          gh,
          10,
          curSpec,
          curDur
        );
        if (!blob) {
          showExportStatus("ok", "已取消导出");
          return;
        }
        setExportProgress(100);
        encoders.triggerBlobDownload(blob, `${baseName}.gif`);
        showExportStatus("ok", `已导出 GIF（${gw}×${gh}）`);
      } catch {
        showExportStatus("error", "GIF 编码失败，请重试");
      } finally {
        setExportingFormat(null);
        setExportProgress(0);
        setPlaying(true);
      }
      return;
    }

    // 3. MP4 / WebM 视频（独立离屏 Canvas + 墙钟同步防止慢动作漂移 + 完整释放 track）
    if (typeof MediaRecorder === "undefined") {
      showExportStatus("error", "当前浏览器不支持视频录制，请使用 Chrome / Edge");
      return;
    }
    const mimeType = encoders.pickSupportedVideoMime(format);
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

    let stream: MediaStream | null = null;
    try {
      const fps = 30;
      const exportCanvas = document.createElement("canvas");
      exportCanvas.width = curSpec.width;
      exportCanvas.height = curSpec.height;
      drawMotionFrame(exportCanvas, curSpec, 0, {
        refImg: refImgRef.current,
        showProgressBar: true,
        showWatermark: true,
      });

      stream = exportCanvas.captureStream(fps);
      const recorder = new MediaRecorder(stream, {
        mimeType,
        videoBitsPerSecond: 5_000_000,
      });
      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };

      const donePromise = new Promise<Blob>((resolve, reject) => {
        recorder.onstop = () => resolve(new Blob(chunks, { type: mimeType }));
        recorder.onerror = () =>
          reject(new Error("MediaRecorder 录制异常"));
      });

      recorder.start();
      const startWall = performance.now();
      let lastPct = -1;

      await new Promise<void>((resolve) => {
        const step = () => {
          if (cancelExportRef.current) {
            resolve();
            return;
          }
          const elapsedSec = (performance.now() - startWall) / 1000;
          const clampedSec = Math.min(curDur, elapsedSec);
          drawMotionFrame(exportCanvas, curSpec, clampedSec, {
            refImg: refImgRef.current,
            showProgressBar: true,
            showWatermark: true,
          });
          const pct = Math.min(99, Math.round((clampedSec / curDur) * 100));
          if (pct !== lastPct) {
            lastPct = pct;
            setExportProgress(pct);
          }
          if (elapsedSec >= curDur) {
            resolve();
            return;
          }
          requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      });

      if (recorder.state !== "inactive") {
        recorder.stop();
      }
      const blob = await donePromise;
      if (cancelExportRef.current) {
        showExportStatus("ok", "已取消导出");
        return;
      }
      setExportProgress(100);
      encoders.triggerBlobDownload(blob, `${baseName}.${format}`);
      showExportStatus(
        "ok",
        `已导出 ${format.toUpperCase()} 视频（${curSpec.width}×${curSpec.height}）`
      );
    } catch {
      showExportStatus("error", `${format.toUpperCase()} 录制失败，请改选 WebM`);
    } finally {
      if (stream) {
        stream.getTracks().forEach((tr) => tr.stop());
      }
      setExportingFormat(null);
      setExportProgress(0);
      setPlaying(true);
    }
  }

  return (
    <div ref={containerRef} className="space-y-3">
      <div className="flex items-center justify-center overflow-hidden rounded-[20px] bg-[#0B0E14]">
        <canvas
          ref={canvasRef}
          width={previewSize.width}
          height={previewSize.height}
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
            syncTimelineDom(0, totalDur);
            drawFrame(0);
            setPlaying(true);
          }}
          aria-label="重播"
          className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full border border-[var(--mc-border)] bg-[var(--mc-surface)] text-[var(--mc-ink)]"
        >
          <RotateCcw className="h-3.5 w-3.5" />
        </button>

        <input
          ref={sliderRef}
          type="range"
          min={0}
          max={totalDur}
          step={0.05}
          defaultValue={0}
          onChange={(e) => {
            setPlaying(false);
            const nextT = Number(e.target.value);
            timeRef.current = nextT;
            syncTimelineDom(nextT, totalDur);
            drawFrame(nextT);
            const idx = locateMotionSceneIndex(specRef.current.scenes, nextT);
            lastSceneIdxRef.current = idx;
            onSceneChangeRef.current?.(idx);
          }}
          aria-label="时间轴"
          className="mc-slider flex-1"
        />

        <span
          ref={clockRef}
          className="tabular-nums font-mono text-[11px] text-[var(--mc-ink-muted)]"
        >
          0.0s / {totalDur.toFixed(1)}s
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
