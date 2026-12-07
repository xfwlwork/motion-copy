"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ChevronDown,
  Code2,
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
  Wrench,
  X,
} from "lucide-react";
import type { DirectorFilmSpec, DirectorShotSpec } from "@/types/template";
import {
  createGifStreamEncoder,
  pickSupportedVideoMime,
  triggerBlobDownload,
  type ExportFormat,
} from "@/lib/export-encoders";
import {
  buildDirectorSrt,
  buildSandboxIframeSrcDoc,
  buildStandaloneFilmHtml,
  locateDirectorShot,
  resolveShotProps,
} from "@/lib/sandbox-film-runtime";

type DirectorExportFormat = ExportFormat | "html";

const EXPORT_OPTIONS: Array<{
  id: DirectorExportFormat;
  label: string;
  tag: string;
  icon: typeof Film;
}> = [
  { id: "mp4", label: "MP4", tag: "通用视频", icon: Film },
  { id: "webm", label: "WebM", tag: "高清视频", icon: Film },
  { id: "gif", label: "GIF", tag: "循环动图", icon: Sparkles },
  { id: "html", label: "HTML", tag: "独立离线工程", icon: Code2 },
  { id: "png", label: "PNG", tag: "当前帧封面", icon: ImageIcon },
  { id: "srt", label: "SRT", tag: "时间轴字幕", icon: FileText },
  { id: "json", label: "JSON", tag: "导演工程源码", icon: FileCode },
];

interface SandboxFilmPlayerProps {
  spec: DirectorFilmSpec;
  seekTarget?: { shotIdx: number; nonce: number } | null;
  onActiveShotChange?: (idx: number) => void;
  onQuickFixShot?: (shot: DirectorShotSpec, errorMsg: string) => void;
}

let cachedThreeSource: string | null = null;
let threeFetchPromise: Promise<string> | null = null;

function loadOfflineThreeSource(): Promise<string> {
  if (cachedThreeSource !== null) return Promise.resolve(cachedThreeSource);
  if (!threeFetchPromise) {
    threeFetchPromise = fetch("/vendor/three.min.js")
      .then((res) => (res.ok ? res.text() : ""))
      .then((txt) => {
        cachedThreeSource = txt;
        return txt;
      })
      .catch(() => "");
  }
  return threeFetchPromise;
}

export function SandboxFilmPlayer({
  spec,
  seekTarget,
  onActiveShotChange,
  onQuickFixShot,
}: SandboxFilmPlayerProps) {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const sliderRef = useRef<HTMLInputElement>(null);
  const clockRef = useRef<HTMLSpanElement>(null);
  const exportMenuRef = useRef<HTMLDivElement>(null);

  const specRef = useRef<DirectorFilmSpec>(spec);
  specRef.current = spec;
  const timeRef = useRef<number>(0);
  const lastShotIdxRef = useRef<number>(-1);
  const onShotChangeRef = useRef(onActiveShotChange);
  onShotChangeRef.current = onActiveShotChange;

  const sandboxReadyRef = useRef(false);
  const reqSeqRef = useRef(1);
  const pendingCaptureRef = useRef<
    Map<
      number,
      {
        resolve: (bitmap?: ImageBitmap) => void;
        reject: (err: Error) => void;
        timer: ReturnType<typeof setTimeout>;
      }
    >
  >(new Map());

  const [threeSource, setThreeSource] = useState<string | null>(cachedThreeSource);
  const [sandboxReady, setSandboxReady] = useState(false);
  const [playing, setPlaying] = useState(true);
  const [runtimeError, setRuntimeError] = useState<{
    shotId: string;
    message: string;
  } | null>(null);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [exportingFormat, setExportingFormat] =
    useState<DirectorExportFormat | null>(null);
  const [exportProgress, setExportProgress] = useState(0);
  const [exportStatus, setExportStatus] = useState<{
    kind: "ok" | "error";
    text: string;
  } | null>(null);
  const cancelExportRef = useRef(false);

  useEffect(() => {
    if (threeSource !== null) return;
    let cancelled = false;
    void loadOfflineThreeSource().then((src) => {
      if (!cancelled) setThreeSource(src);
    });
    return () => {
      cancelled = true;
    };
  }, [threeSource]);

  const srcDoc = useMemo(
    () => (threeSource !== null ? buildSandboxIframeSrcDoc(threeSource) : ""),
    [threeSource]
  );
  const totalDur = Math.max(0.5, spec.totalDurationSec || 6);

  const readyShotCount = useMemo(
    () => spec.shots.filter((s) => s.status === "ready" && Boolean(s.code)).length,
    [spec.shots]
  );

  // 监听来自隔离 iframe 沙箱的回执消息
  useEffect(() => {
    function onMessage(ev: MessageEvent) {
      if (ev.source !== iframeRef.current?.contentWindow) return;
      const msg = ev.data;
      if (!msg || typeof msg !== "object") return;

      if (msg.type === "SANDBOX_BOOTED") {
        sandboxReadyRef.current = true;
        setSandboxReady(true);
        return;
      }

      if (msg.type === "FRAME_DONE") {
        const reqId = Number(msg.requestId);
        const pending = pendingCaptureRef.current.get(reqId);
        if (pending) {
          clearTimeout(pending.timer);
          pendingCaptureRef.current.delete(reqId);
          pending.resolve(msg.bitmap as ImageBitmap | undefined);
        }
        return;
      }

      if (msg.type === "SHOT_ERROR") {
        const reqId = Number(msg.requestId);
        const errMsg = String(msg.message || "镜头脚本执行异常");
        const pending = pendingCaptureRef.current.get(reqId);
        if (pending) {
          clearTimeout(pending.timer);
          pendingCaptureRef.current.delete(reqId);
          pending.reject(new Error(errMsg));
        }
        const shotId = String(msg.shotKey || "").split(":r")[0] || "unknown";
        setRuntimeError({ shotId, message: errMsg });
      }
    }

    window.addEventListener("message", onMessage);
    return () => {
      window.removeEventListener("message", onMessage);
      for (const [, p] of pendingCaptureRef.current.entries()) {
        clearTimeout(p.timer);
        p.reject(new Error("播放器已卸载"));
      }
      pendingCaptureRef.current.clear();
    };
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

  const syncTimelineDom = useCallback((t: number, dur: number) => {
    if (sliderRef.current) sliderRef.current.value = String(t);
    if (clockRef.current) {
      clockRef.current.textContent = `${t.toFixed(1)}s / ${dur.toFixed(1)}s`;
    }
  }, []);

  const postRenderFrame = useCallback(
    (
      t: number,
      opts?: {
        width?: number;
        height?: number;
        transferBitmap?: boolean;
        awaitAck?: boolean;
      }
    ): Promise<ImageBitmap | undefined> => {
      const win = iframeRef.current?.contentWindow;
      if (!win || !sandboxReadyRef.current) {
        return Promise.resolve(undefined);
      }
      const curSpec = specRef.current;
      const located = locateDirectorShot(curSpec, t);
      if (located.index !== lastShotIdxRef.current && located.index >= 0) {
        lastShotIdxRef.current = located.index;
        onShotChangeRef.current?.(located.index);
      }

      // 若当前定位镜头尚未就绪，自动回退展示第一个已就绪镜头以便流式预览
      const shot =
        located.shot && located.shot.status === "ready" && located.shot.code
          ? located.shot
          : curSpec.shots.find((s) => s.status === "ready" && Boolean(s.code)) ??
            null;
      if (!shot) return Promise.resolve(undefined);

      const localTime =
        shot === located.shot
          ? located.localTime
          : t % Math.max(0.5, shot.durationSec || 3);

      const reqId = reqSeqRef.current++;
      const payload = {
        type: "RENDER_FRAME",
        requestId: reqId,
        shotKey: `${shot.id}:r${shot.revision}`,
        code: shot.code,
        width: opts?.width ?? Math.min(curSpec.width, 960),
        height:
          opts?.height ??
          Math.round(
            (Math.min(curSpec.width, 960) * curSpec.height) /
              Math.max(1, curSpec.width)
          ),
        t: localTime,
        duration: Math.max(0.2, shot.durationSec || 3),
        props: resolveShotProps(shot),
        showWatermark: Boolean(curSpec.watermark),
        transferBitmap: Boolean(opts?.transferBitmap),
      };

      if (!opts?.awaitAck && !opts?.transferBitmap) {
        win.postMessage(payload, "*");
        return Promise.resolve(undefined);
      }

      return new Promise<ImageBitmap | undefined>((resolve, reject) => {
        const timer = setTimeout(() => {
          pendingCaptureRef.current.delete(reqId);
          reject(new Error("单帧渲染超时（>1200ms），可能存在死循环或绘制过重"));
        }, 1200);
        pendingCaptureRef.current.set(reqId, { resolve, reject, timer });
        win.postMessage(payload, "*");
      });
    },
    []
  );

  // 当 spec 更新（如 overrides 修改或单镜重绘完成）时立即清错并重绘当前帧
  useEffect(() => {
    setRuntimeError(null);
    if (sandboxReady) {
      void postRenderFrame(timeRef.current);
      syncTimelineDom(timeRef.current, totalDur);
    }
  }, [spec, sandboxReady, postRenderFrame, syncTimelineDom, totalDur]);

  // 响应外部点击分镜卡片跳转
  useEffect(() => {
    if (!seekTarget) return;
    const shot = specRef.current.shots[seekTarget.shotIdx];
    if (!shot) return;
    timeRef.current = Math.max(0, shot.startSec + 0.05);
    syncTimelineDom(timeRef.current, totalDur);
    void postRenderFrame(timeRef.current);
  }, [seekTarget, postRenderFrame, syncTimelineDom, totalDur]);

  // 60fps 播放循环（导出时暂停实时循环，避免竞态）
  useEffect(() => {
    if (!sandboxReady || !playing || exportingFormat !== null || readyShotCount === 0) {
      return;
    }
    let rafId = 0;
    let lastTs = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.08, (now - lastTs) / 1000);
      lastTs = now;
      const dur = Math.max(0.5, specRef.current.totalDurationSec || 6);
      timeRef.current = (timeRef.current + dt) % dur;
      syncTimelineDom(timeRef.current, dur);
      void postRenderFrame(timeRef.current);
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [sandboxReady, playing, exportingFormat, readyShotCount, postRenderFrame, syncTimelineDom]);

  const handleExport = useCallback(
    async (format: DirectorExportFormat) => {
      setExportMenuOpen(false);
      setExportStatus(null);
      const curSpec = specRef.current;
      const safeName =
        (curSpec.globalTitle || "motioncopy-director")
          .replace(/[\\/:*?"<>|\s]+/g, "-")
          .slice(0, 40) || "motioncopy-director";

      if (format === "json") {
        const blob = new Blob([JSON.stringify(curSpec, null, 2)], {
          type: "application/json;charset=utf-8",
        });
        triggerBlobDownload(blob, `${safeName}.director.json`);
        setExportStatus({ kind: "ok", text: "已导出导演工程 JSON" });
        return;
      }

      if (format === "srt") {
        const blob = new Blob([buildDirectorSrt(curSpec)], {
          type: "text/plain;charset=utf-8",
        });
        triggerBlobDownload(blob, `${safeName}.srt`);
        setExportStatus({ kind: "ok", text: "已导出 SRT 字幕文件" });
        return;
      }

      if (format === "html") {
        const htmlText = buildStandaloneFilmHtml(curSpec, threeSource ?? "");
        const blob = new Blob([htmlText], { type: "text/html;charset=utf-8" });
        triggerBlobDownload(blob, `${safeName}.film.html`);
        setExportStatus({ kind: "ok", text: "已导出离线独立 3D film.html 工程" });
        return;
      }

      if (readyShotCount === 0) {
        setExportStatus({ kind: "error", text: "尚无已就绪镜头可导出" });
        return;
      }

      cancelExportRef.current = false;
      setExportingFormat(format);
      setExportProgress(0);

      try {
        if (format === "png") {
          const bmp = await postRenderFrame(timeRef.current, {
            width: curSpec.width,
            height: curSpec.height,
            transferBitmap: true,
          });
          if (!bmp) throw new Error("未能捕获沙箱画帧");
          const c = document.createElement("canvas");
          c.width = curSpec.width;
          c.height = curSpec.height;
          const ctx = c.getContext("2d");
          if (!ctx) throw new Error("无法创建导出画布");
          ctx.drawImage(bmp, 0, 0, c.width, c.height);
          bmp.close();
          const blob = await new Promise<Blob | null>((res) =>
            c.toBlob(res, "image/png")
          );
          if (!blob) throw new Error("PNG 编码失败");
          triggerBlobDownload(blob, `${safeName}.png`);
          setExportStatus({ kind: "ok", text: "已导出当前帧 PNG 封面" });
          return;
        }

        if (format === "gif") {
          const gifFps = 10;
          const maxSide = 480;
          const scale = Math.min(1, maxSide / Math.max(curSpec.width, curSpec.height));
          const gw = Math.max(16, Math.round(curSpec.width * scale) & ~1);
          const gh = Math.max(16, Math.round(curSpec.height * scale) & ~1);
          const dur = Math.max(1, curSpec.totalDurationSec);
          const totalFrames = Math.max(1, Math.min(200, Math.ceil(dur * gifFps)));

          const c = document.createElement("canvas");
          c.width = gw;
          c.height = gh;
          const ctx = c.getContext("2d", { willReadFrequently: true });
          if (!ctx) throw new Error("无法创建 GIF 画布");

          const encoder = createGifStreamEncoder(gw, gh, Math.round(100 / gifFps));
          for (let i = 0; i < totalFrames; i++) {
            if (cancelExportRef.current) {
              setExportStatus({ kind: "error", text: "已取消 GIF 导出" });
              return;
            }
            const t = (i / totalFrames) * dur;
            const bmp = await postRenderFrame(t, {
              width: gw,
              height: gh,
              transferBitmap: true,
            });
            if (bmp) {
              ctx.drawImage(bmp, 0, 0, gw, gh);
              bmp.close();
              const imgData = ctx.getImageData(0, 0, gw, gh);
              encoder.addRgbaFrame(imgData.data);
            }
            setExportProgress(Math.round(((i + 1) / totalFrames) * 100));
          }
          const blob = encoder.finishBlob();
          triggerBlobDownload(blob, `${safeName}.gif`);
          setExportStatus({ kind: "ok", text: "已导出循环动图 GIF" });
          return;
        }

        // MP4 / WebM 视频导出（通过沙箱 ImageBitmap 零拷贝逐帧喂给 MediaRecorder）
        const mime = pickSupportedVideoMime(format);
        if (!mime) {
          throw new Error(
            format === "mp4"
              ? "当前浏览器不支持原生 MP4 录制，请切换 WebM 或导出独立 film.html"
              : "当前浏览器不支持 MediaRecorder 视频录制"
          );
        }

        const c = document.createElement("canvas");
        c.width = curSpec.width;
        c.height = curSpec.height;
        const ctx = c.getContext("2d");
        if (!ctx) throw new Error("无法创建视频录制画布");

        const fps = 30;
        const stream = c.captureStream(fps);
        const recorder = new MediaRecorder(stream, {
          mimeType: mime,
          videoBitsPerSecond: 6_000_000,
        });
        const chunks: BlobPart[] = [];
        recorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) chunks.push(ev.data);
        };
        const stopped = new Promise<void>((res) => {
          recorder.onstop = () => res();
        });

        recorder.start(200);
        const dur = Math.max(1, curSpec.totalDurationSec);
        const frameCount = Math.max(1, Math.ceil(dur * fps));
        const frameIntervalMs = 1000 / fps;

        for (let i = 0; i < frameCount; i++) {
          if (cancelExportRef.current) {
            recorder.stop();
            await stopped;
            setExportStatus({ kind: "error", text: `已取消 ${format.toUpperCase()} 导出` });
            return;
          }
          const startMs = performance.now();
          const t = (i / frameCount) * dur;
          const bmp = await postRenderFrame(t, {
            width: curSpec.width,
            height: curSpec.height,
            transferBitmap: true,
          });
          if (bmp) {
            ctx.drawImage(bmp, 0, 0, c.width, c.height);
            bmp.close();
          }
          setExportProgress(Math.round(((i + 1) / frameCount) * 100));
          const elapsed = performance.now() - startMs;
          if (elapsed < frameIntervalMs) {
            await new Promise((r) => setTimeout(r, frameIntervalMs - elapsed));
          }
        }

        recorder.stop();
        await stopped;
        const blob = new Blob(chunks, { type: mime });
        triggerBlobDownload(blob, `${safeName}.${format}`);
        setExportStatus({ kind: "ok", text: `已导出 ${format.toUpperCase()} 成片` });
      } catch (err) {
        setExportStatus({
          kind: "error",
          text: err instanceof Error ? err.message : "导出失败",
        });
      } finally {
        setExportingFormat(null);
        setExportProgress(0);
        void postRenderFrame(timeRef.current);
      }
    },
    [postRenderFrame, readyShotCount, threeSource]
  );

  const aspectClass =
    spec.aspectRatio === "9:16"
      ? "aspect-[9/16] max-h-[440px] mx-auto"
      : spec.aspectRatio === "1:1"
        ? "aspect-square max-h-[400px] mx-auto"
        : "aspect-video w-full";

  const errorShot = runtimeError
    ? spec.shots.find((s) => s.id === runtimeError.shotId) ?? null
    : null;

  return (
    <div className="space-y-3">
      {/* 隔离沙箱画布容器 */}
      <div
        className={`relative overflow-hidden rounded-2xl border border-zinc-200/80 bg-[#040711] shadow-inner ${aspectClass}`}
      >
        {srcDoc ? (
          <iframe
            ref={iframeRef}
            title="MotionCopy 3D 隔离动效沙箱"
            sandbox="allow-scripts"
            srcDoc={srcDoc}
            className="h-full w-full border-0 pointer-events-none select-none"
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-zinc-300">
            <Loader2 className="h-5 w-5 animate-spin text-sky-400" />
            <span className="text-xs">正在初始化离线 3D WebGL 引擎...</span>
          </div>
        )}

        {readyShotCount === 0 && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-zinc-950/80 text-zinc-200">
            <Loader2 className="h-6 w-6 animate-spin text-sky-400" />
            <span className="text-xs font-medium">
              AI 导演多线程绘制首镜中，完成后自动点亮预览...
            </span>
          </div>
        )}

        {runtimeError && (
          <div className="absolute inset-x-3 bottom-3 flex items-center justify-between gap-3 rounded-xl border border-rose-500/40 bg-zinc-950/92 px-3.5 py-2.5 text-xs text-rose-200 backdrop-blur">
            <div className="flex items-center gap-2 min-w-0">
              <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" />
              <span className="truncate">
                沙箱熔断：{runtimeError.message}
              </span>
            </div>
            {errorShot && onQuickFixShot && (
              <button
                type="button"
                onClick={() => onQuickFixShot(errorShot, runtimeError.message)}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-rose-500 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-rose-400"
              >
                <Wrench className="h-3 w-3" />
                AI 自动修复此镜
              </button>
            )}
          </div>
        )}
      </div>

      {/* 极简播放控制栏 + 7 格式导出 */}
      <div className="flex flex-wrap items-center gap-2.5 rounded-2xl border border-zinc-200 bg-white px-3.5 py-2.5">
        <button
          type="button"
          onClick={() => setPlaying((p) => !p)}
          disabled={readyShotCount === 0 || exportingFormat !== null}
          className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-zinc-900 text-white transition hover:bg-zinc-700 disabled:opacity-40"
          title={playing ? "暂停" : "播放"}
        >
          {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5 ml-0.5" />}
        </button>

        <button
          type="button"
          onClick={() => {
            timeRef.current = 0;
            syncTimelineDom(0, totalDur);
            void postRenderFrame(0);
          }}
          disabled={readyShotCount === 0 || exportingFormat !== null}
          className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-zinc-200 text-zinc-600 transition hover:bg-zinc-50 disabled:opacity-40"
          title="回到开头"
        >
          <RotateCcw className="h-3.5 w-3.5" />
        </button>

        <input
          ref={sliderRef}
          type="range"
          min={0}
          max={totalDur}
          step={0.02}
          defaultValue={0}
          disabled={readyShotCount === 0 || exportingFormat !== null}
          onChange={(e) => {
            const v = Number(e.target.value);
            timeRef.current = v;
            syncTimelineDom(v, totalDur);
            void postRenderFrame(v);
          }}
          className="h-1.5 flex-1 cursor-pointer accent-zinc-900"
        />

        <span
          ref={clockRef}
          className="min-w-[82px] text-right font-mono text-[11px] text-zinc-500"
        >
          0.0s / {totalDur.toFixed(1)}s
        </span>

        {/* 导出下拉菜单 */}
        <div ref={exportMenuRef} className="relative">
          {exportingFormat ? (
            <button
              type="button"
              onClick={() => {
                cancelExportRef.current = true;
              }}
              className="inline-flex items-center gap-1.5 rounded-full bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-rose-600"
            >
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>
                {exportingFormat.toUpperCase()} {exportProgress}%
              </span>
              <X className="h-3 w-3 opacity-80" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setExportMenuOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-full bg-zinc-900 px-3.5 py-1.5 text-xs font-medium text-white transition hover:bg-zinc-700"
            >
              <Download className="h-3.5 w-3.5" />
              <span>导出</span>
              <ChevronDown className="h-3.5 w-3.5 opacity-75" />
            </button>
          )}

          {exportMenuOpen && (
            <div className="absolute right-0 bottom-11 z-30 w-52 overflow-hidden rounded-2xl border border-zinc-200 bg-white p-1.5 shadow-xl">
              {EXPORT_OPTIONS.map((opt) => {
                const Icon = opt.icon;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => void handleExport(opt.id)}
                    className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left text-xs transition hover:bg-zinc-100"
                  >
                    <span className="inline-flex items-center gap-2 font-medium text-zinc-900">
                      <Icon className="h-3.5 w-3.5 text-zinc-500" />
                      {opt.label}
                    </span>
                    <span className="text-[11px] text-zinc-400">{opt.tag}</span>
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
            exportStatus.kind === "ok"
              ? "bg-emerald-50 text-emerald-700"
              : "bg-rose-50 text-rose-700"
          }`}
        >
          {exportStatus.text}
        </div>
      )}
    </div>
  );
}
