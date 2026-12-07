"use client";

import { memo, useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, Loader2, Play, Sparkles } from "lucide-react";
import {
  isDirectorFilmSpec,
  type AnyWorkbenchSpec,
  type WorkbenchSceneSpec,
} from "@/types/template";
import { drawMotionFrame } from "@/lib/motion-canvas-renderer";

interface WorkbenchThumbPreviewProps {
  spec: AnyWorkbenchSpec | null;
  status: string;
  accentColor?: string | null;
  progressPercent?: number;
  /** 预留：未来接入服务端渲染后可直接展示静态首帧图 */
  posterUrl?: string | null;
  /** 预留：未来接入服务端渲染后可在悬停时播放低码率预览视频 */
  previewVideoUrl?: string | null;
  onClick?: () => void;
}

const MAX_THUMB_EDGE = 480;
const HOVER_FPS_INTERVAL_MS = 1000 / 24;

/**
 * 零 CDN 成本的作品缩略图预览舞台（React.memo 隔离父级重渲染）：
 * - 默认静止态：低分辨率 Canvas 一次性渲染 t=0.75s 黄金首帧（画完即停，0 CPU 占用）
 * - 鼠标悬停态：以 24fps 轻量实时播放该作品的真实动效预览，切后台/移开自动停止
 */
export const WorkbenchThumbPreview = memo(function WorkbenchThumbPreview({
  spec,
  status,
  accentColor,
  progressPercent = 0,
  posterUrl,
  previewVideoUrl,
  onClick,
}: WorkbenchThumbPreviewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const refImgRef = useRef<HTMLImageElement | null>(null);
  const [inView, setInView] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [refImgVersion, setRefImgVersion] = useState(0);

  const isWorking = status === "queued" || status === "processing";
  const isFailed = status === "failed";
  const directorSpec = isDirectorFilmSpec(spec) ? spec : null;
  const legacySpec: WorkbenchSceneSpec | null =
    spec && !isDirectorFilmSpec(spec) ? spec : null;
  const canRenderCanvas =
    status === "completed" && Boolean(legacySpec) && !posterUrl;

  // 计算缩略画布物理尺寸（最长边 <= 480px，大幅降低显存与绘制开销）
  const { thumbW, thumbH, posterTime, totalDur } = useMemo(() => {
    const logicW = spec?.width || 1280;
    const logicH = spec?.height || 720;
    const scale = Math.min(1, MAX_THUMB_EDGE / Math.max(logicW, logicH));
    const firstDur = legacySpec?.scenes?.[0]?.durationSec ?? 2.6;
    return {
      thumbW: Math.max(64, Math.round(logicW * scale)),
      thumbH: Math.max(64, Math.round(logicH * scale)),
      posterTime: Math.min(0.85, Math.max(0.45, firstDur * 0.36)),
      totalDur: Math.max(1, spec?.totalDurationSec || 6),
    };
  }, [spec, legacySpec]);

  // 视口懒绘制：滚出视口时同步取消悬停态
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setInView(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        if (entry.isIntersecting) {
          setInView(true);
        } else {
          setHovered(false);
        }
      },
      { rootMargin: "120px" }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // 切后台自动取消悬停播放
  useEffect(() => {
    if (!hovered) return;
    const onVisibility = () => {
      if (document.hidden) setHovered(false);
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [hovered]);

  // 异步加载可选参考图
  useEffect(() => {
    if (!inView || !legacySpec?.referenceImageUrl) {
      refImgRef.current = null;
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
    img.src = legacySpec.referenceImageUrl;
    return () => {
      cancelled = true;
    };
  }, [inView, legacySpec?.referenceImageUrl]);

  // 默认静止态一次性绘制黄金首帧；悬停时以 24fps 轻量播放真实动效
  useEffect(() => {
    if (!inView || !canRenderCanvas || !legacySpec) return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    if (!hovered) {
      drawMotionFrame(canvas, legacySpec, posterTime, {
        refImg: refImgRef.current,
        showProgressBar: false,
        showWatermark: false,
      });
      return;
    }

    let rafId = 0;
    let t = 0;
    let lastTs = performance.now();
    let lastPaintTs = 0;

    drawMotionFrame(canvas, legacySpec, 0, {
      refImg: refImgRef.current,
      showProgressBar: true,
      showWatermark: false,
    });

    const tick = (now: number) => {
      const dt = Math.min(0.08, Math.max(0, (now - lastTs) / 1000));
      lastTs = now;
      t += dt;
      if (t >= totalDur) t = 0;

      if (now - lastPaintTs >= HOVER_FPS_INTERVAL_MS) {
        lastPaintTs = now;
        drawMotionFrame(canvas, legacySpec, t, {
          refImg: refImgRef.current,
          showProgressBar: true,
          showWatermark: false,
        });
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [inView, canRenderCanvas, legacySpec, hovered, posterTime, totalDur, refImgVersion]);

  const accent =
    legacySpec?.accentColor ||
    directorSpec?.brandKitSnapshot?.accent ||
    accentColor ||
    "#2563EB";
  const isLightStage =
    legacySpec?.templateId === "popup-quote" ||
    directorSpec?.motionStyleId === "paper-stopmotion" ||
    directorSpec?.motionStyleId === "3d-popup-stage";
  const clickable = Boolean(onClick && status === "completed" && spec);

  return (
    <div
      ref={containerRef}
      onMouseEnter={() => {
        if (canRenderCanvas || previewVideoUrl) setHovered(true);
      }}
      onMouseLeave={() => setHovered(false)}
      onClick={clickable ? onClick : undefined}
      role={clickable ? "button" : undefined}
      tabIndex={clickable ? 0 : undefined}
      onKeyDown={
        clickable
          ? (e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onClick?.();
              }
            }
          : undefined
      }
      className={`group/thumb relative flex aspect-[16/10] w-full items-center justify-center overflow-hidden rounded-[16px] transition ${
        isLightStage ? "bg-[#ECEEF2]" : "bg-[#0B0E14]"
      } ${clickable ? "cursor-pointer" : ""}`}
    >
      {/* 极微弱主题色环境背光（用于 9:16 与 1:1 画幅两侧衬托） */}
      {!isLightStage && (
        <div
          className="pointer-events-none absolute inset-0 opacity-20"
          style={{
            background: `radial-gradient(circle at 50% 50%, ${accent}, transparent 72%)`,
          }}
        />
      )}

      {/* 1. 预留静态首帧 / 低码率预览视频通道 */}
      {posterUrl && (!hovered || !previewVideoUrl) ? (
        /* eslint-disable-next-line @next/next/no-img-element */
        <img
          src={posterUrl}
          alt="作品首帧"
          loading="lazy"
          className="relative z-10 max-h-full max-w-full object-contain"
        />
      ) : previewVideoUrl && hovered ? (
        <video
          src={previewVideoUrl}
          autoPlay
          loop
          muted
          playsInline
          className="relative z-10 max-h-full max-w-full object-contain"
        />
      ) : directorSpec && status === "completed" ? (
        /* 2b. V2.0 AI 导演模式作品卡片封面（点击进入隔离沙箱播放与局部重绘） */
        <div
          className={`relative z-10 flex h-full w-full flex-col justify-between p-4 ${
            isLightStage ? "text-zinc-900" : "text-white"
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span
              className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-mono text-[10px] font-bold"
              style={{
                backgroundColor: isLightStage ? "#18181B" : "rgba(255,255,255,0.12)",
                color: "#FFFFFF",
              }}
            >
              <Sparkles className="h-2.5 w-2.5" style={{ color: accent }} />
              AI 导演 · {directorSpec.shots.length} 镜
            </span>
            <span className="font-mono text-[10px] opacity-70">
              {directorSpec.motionStyleName}
            </span>
          </div>
          <div className="my-auto py-1">
            <p className="line-clamp-2 text-sm font-extrabold leading-snug tracking-tight">
              {directorSpec.globalTitle}
            </p>
            <div
              className="mt-2 h-1 w-12 rounded-full"
              style={{ backgroundColor: accent }}
            />
          </div>
          <div className="h-3" />
        </div>
      ) : canRenderCanvas && legacySpec ? (
        /* 2. 零 CDN 成本低分辨率 Canvas 首帧 + Hover 实时预览 */
        <canvas
          ref={canvasRef}
          width={thumbW}
          height={thumbH}
          className={
            legacySpec.aspectRatio === "9:16"
              ? "relative z-10 h-[92%] w-auto rounded-lg object-contain shadow-lg ring-1 ring-white/10"
              : legacySpec.aspectRatio === "1:1"
                ? "relative z-10 h-[92%] w-auto rounded-lg object-contain shadow-md ring-1 ring-white/10"
                : "relative z-10 h-full w-full object-cover"
          }
        />
      ) : isWorking ? (
        <div className="relative z-10 flex flex-col items-center gap-2 text-xs text-white/80">
          <Loader2 className="h-5 w-5 animate-spin" />
          <span className="font-mono font-bold tabular-nums">
            {progressPercent}%
          </span>
        </div>
      ) : isFailed ? (
        <div className="relative z-10 flex flex-col items-center gap-1.5 text-xs text-rose-300/90">
          <AlertCircle className="h-5 w-5" />
          <span>生成失败</span>
        </div>
      ) : (
        <div className="relative z-10 text-xs text-white/45">暂无预览</div>
      )}

      {/* 左上角悬停实时预览状态角标 */}
      {canRenderCanvas && hovered && (
        <span className="pointer-events-none absolute left-2.5 top-2.5 z-20 inline-flex items-center gap-1.5 rounded-full bg-black/75 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-white">
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
          预览中
        </span>
      )}

      {/* 右下角分辨率、画幅与时长胶囊 */}
      {spec && status === "completed" && (
        <span className="pointer-events-none absolute bottom-2 right-2 z-20 rounded-full bg-black/75 px-2 py-0.5 font-mono text-[10px] font-medium text-white/95 tabular-nums">
          {spec.resolution ? `${spec.resolution} · ` : ""}
          {spec.aspectRatio} · {totalDur.toFixed(1)}s
        </span>
      )}

      {/* 悬停轻播放浮标 */}
      {clickable && !hovered && (
        <span className="pointer-events-none absolute bottom-2 left-2 z-20 inline-flex items-center gap-1 rounded-full bg-black/70 px-2 py-0.5 text-[10px] font-medium text-white/90 opacity-90 transition group-hover/thumb:opacity-0">
          <Play className="h-2.5 w-2.5 fill-current" />
          悬停预览
        </span>
      )}
    </div>
  );
});
