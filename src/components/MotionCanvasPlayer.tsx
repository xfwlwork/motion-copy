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

function easeOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - c, 3);
}

function easeOutBack(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  const c1 = 1.2;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(c - 1, 3) + c1 * Math.pow(c - 1, 2);
}

/** 根据背景色相对亮度自动选择可读反色文字 */
function getContrastInk(hexColor: string): string {
  const clean = hexColor.replace("#", "").trim();
  const full =
    clean.length === 3
      ? clean
          .split("")
          .map((ch) => ch + ch)
          .join("")
      : clean;
  if (full.length !== 6) return "#FFFFFF";
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  if ([r, g, b].some(Number.isNaN)) return "#FFFFFF";
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum > 0.62 ? "#111111" : "#FFFFFF";
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  if (!text) return [];
  const chars = Array.from(text);
  const lines: string[] = [];
  let line = "";
  for (const ch of chars) {
    const test = line + ch;
    if (ctx.measureText(test).width > maxWidth && line.length > 0) {
      lines.push(line);
      line = ch;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, Math.max(0, radius));
  ctx.closePath();
}

/** 等比居中裁剪绘制（object-cover） */
function drawImageCover(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  w: number,
  h: number
) {
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  if (!iw || !ih) return;
  const targetRatio = w / h;
  const imgRatio = iw / ih;
  let sx = 0;
  let sy = 0;
  let sw = iw;
  let sh = ih;
  if (imgRatio > targetRatio) {
    sw = ih * targetRatio;
    sx = (iw - sw) / 2;
  } else {
    sh = iw / targetRatio;
    sy = (ih - sh) / 2;
  }
  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
}

/** 解析指标字符串实现 Count-Up 数字滚动增长 */
function formatAnimatedMetric(raw: string, progress: number): string {
  const trimmed = (raw || "98%").trim();
  const match = trimmed.match(/^([^\d-]*)(\d+(?:,\d{3})*(?:\.\d+)?)(.*)$/);
  if (!match) return trimmed;
  const [, prefix, numPart, suffix] = match;
  const hasComma = numPart.includes(",");
  const decimalPlaces = numPart.includes(".")
    ? numPart.split(".")[1].length
    : 0;
  const target = parseFloat(numPart.replace(/,/g, ""));
  if (!Number.isFinite(target)) return trimmed;
  const current = target * progress;
  const formatted =
    decimalPlaces > 0
      ? current.toFixed(decimalPlaces)
      : Math.round(current).toString();
  const withComma = hasComma
    ? formatted.replace(/\B(?=(\d{3})+(?!\d))/g, ",")
    : formatted;
  return `${prefix}${withComma}${suffix}`;
}

export function MotionCanvasPlayer({
  spec,
  seekTarget,
  onActiveSceneChange,
}: MotionCanvasPlayerProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const refImgRef = useRef<HTMLImageElement | null>(null);
  const dotBgCacheRef = useRef<{
    w: number;
    h: number;
    canvas: HTMLCanvasElement;
  } | null>(null);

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

  // 预渲染纸艺点阵背景到离屏画布（全生命周期仅生成 1 次，杜绝每帧 460+ 次路径提交）
  const getDotGridBg = useCallback((W: number, H: number): HTMLCanvasElement => {
    const cached = dotBgCacheRef.current;
    if (cached && cached.w === W && cached.h === H) {
      return cached.canvas;
    }
    const off = document.createElement("canvas");
    off.width = W;
    off.height = H;
    const octx = off.getContext("2d");
    if (octx) {
      octx.fillStyle = "#F3F4F6";
      octx.fillRect(0, 0, W, H);
      octx.fillStyle = "rgba(17,17,17,0.07)";
      octx.beginPath();
      for (let gx = 40; gx < W; gx += 44) {
        for (let gy = 40; gy < H; gy += 44) {
          octx.moveTo(gx + 1.3, gy);
          octx.arc(gx, gy, 1.3, 0, Math.PI * 2);
        }
      }
      octx.fill();
    }
    dotBgCacheRef.current = { w: W, h: H, canvas: off };
    return off;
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

  const locateSceneIndex = useCallback(
    (t: number): number => {
      if (spec.scenes.length === 0) return 0;
      for (let i = 0; i < spec.scenes.length; i++) {
        const s = spec.scenes[i];
        if (t >= s.startSec && t < s.startSec + s.durationSec) {
          return i;
        }
      }
      return spec.scenes.length - 1;
    },
    [spec.scenes]
  );

  const drawFrame = useCallback(
    (t: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d", { alpha: false });
      if (!ctx) return;

      const W = canvas.width;
      const H = canvas.height;
      const accent = spec.accentColor || "#2563EB";
      const accentInk = getContrastInk(accent);

      const sceneIdx = locateSceneIndex(t);
      const scene: WorkbenchScene = spec.scenes[sceneIdx] ?? {
        id: "s1",
        index: 1,
        startSec: 0,
        durationSec: totalDur,
        kicker: "01",
        headline: spec.globalTitle || "MotionCopy",
        subtitle: "",
        highlight: "",
        metricValue: "100%",
        metricPercent: 80,
      };

      const localT = Math.max(0, t - scene.startSec);
      const enter = easeOutCubic(Math.min(1, localT / 0.5));
      const pop = easeOutBack(Math.min(1, localT / 0.56));
      const timeLeft = Math.max(0, scene.durationSec - localT);
      const exitFade =
        sceneIdx < spec.scenes.length - 1
          ? Math.min(1, timeLeft / 0.28)
          : 1;
      const stageAlpha = Math.max(0, Math.min(1, enter * 1.15) * exitFade);

      ctx.save();
      ctx.textBaseline = "alphabetic";
      ctx.textAlign = "left";

      if (spec.templateId === "popup-quote") {
        // ---- 模板 1：极简纸艺金句卡（离屏底图 + 轻量双层投影 + 60fps 丝滑悬浮） ----
        ctx.drawImage(getDotGridBg(W, H), 0, 0);

        const floatY = Math.sin(t * 2.0) * 3.0;
        const cardW = W * 0.82;
        const cardH = H * 0.72;
        const cardX = (W - cardW) / 2;
        const cardY = (H - cardH) / 2 + (1 - pop) * 26 + floatY;

        ctx.save();
        ctx.globalAlpha = stageAlpha;

        // 零模糊成本的双层柔和投影（替代高开销 shadowBlur = 44）
        ctx.fillStyle = "rgba(15, 23, 42, 0.045)";
        drawRoundedRect(ctx, cardX - 6, cardY + 22, cardW + 12, cardH + 6, 36);
        ctx.fill();

        ctx.fillStyle = "rgba(15, 23, 42, 0.075)";
        drawRoundedRect(ctx, cardX + 2, cardY + 12, cardW - 4, cardH, 32);
        ctx.fill();

        // 纯白大圆角悬浮卡主体
        ctx.fillStyle = "#FFFFFF";
        drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 30);
        ctx.fill();

        ctx.strokeStyle = "rgba(17,17,17,0.07)";
        ctx.lineWidth = 2;
        drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 30);
        ctx.stroke();

        // 若有参考图，右侧等比居中裁剪展示
        const hasRef = Boolean(refImgRef.current);
        const textMaxW = hasRef ? cardW * 0.54 : cardW - 112;
        if (refImgRef.current) {
          const imgBoxW = cardW * 0.34;
          const imgBoxH = cardH * 0.76;
          const imgX = cardX + cardW - imgBoxW - 40;
          const imgY = cardY + (cardH - imgBoxH) / 2;
          ctx.save();
          drawRoundedRect(ctx, imgX, imgY, imgBoxW, imgBoxH, 20);
          ctx.clip();
          drawImageCover(ctx, refImgRef.current, imgX, imgY, imgBoxW, imgBoxH);
          ctx.restore();
          ctx.strokeStyle = "rgba(17,17,17,0.08)";
          ctx.lineWidth = 1.5;
          drawRoundedRect(ctx, imgX, imgY, imgBoxW, imgBoxH, 20);
          ctx.stroke();
        }

        // 顶部极简序号胶囊
        ctx.font = "700 18px ui-monospace, SFMono-Regular, monospace";
        const kickerText = scene.kicker || String(sceneIdx + 1).padStart(2, "0");
        const kickerW = Math.max(58, ctx.measureText(kickerText).width + 32);
        ctx.fillStyle = accent;
        drawRoundedRect(ctx, cardX + 56, cardY + 46, kickerW, 36, 10);
        ctx.fill();
        ctx.fillStyle = accentInk;
        ctx.textBaseline = "middle";
        ctx.fillText(kickerText, cardX + 72, cardY + 64);

        // 大标题 + 丝滑高亮底条
        ctx.textBaseline = "alphabetic";
        ctx.font = "800 50px 'PingFang SC', 'Microsoft YaHei', sans-serif";
        const hLines = wrapText(ctx, scene.headline, textMaxW).slice(0, 2);
        const hasSub = Boolean(scene.subtitle?.trim());
        const titleBaseY = hasSub ? cardY + 178 : cardY + cardH * 0.5;
        hLines.forEach((ln, i) => {
          const ly = titleBaseY + i * 70;
          const lw = ctx.measureText(ln).width;
          ctx.save();
          ctx.globalAlpha = stageAlpha * 0.22;
          ctx.fillStyle = accent;
          drawRoundedRect(ctx, cardX + 52, ly - 14, lw * enter + 8, 20, 6);
          ctx.fill();
          ctx.restore();
          ctx.fillStyle = "#111111";
          ctx.fillText(ln, cardX + 56, ly);
        });

        // 副文案
        if (hasSub) {
          ctx.fillStyle = "#52525B";
          ctx.font = "500 26px 'PingFang SC', 'Microsoft YaHei', sans-serif";
          const subLines = wrapText(ctx, scene.subtitle, textMaxW).slice(0, 3);
          const subBaseY = titleBaseY + hLines.length * 70 + 26;
          subLines.forEach((ln, i) => {
            ctx.fillText(ln, cardX + 56, subBaseY + i * 40);
          });
        }

        // 底部页码指示点
        spec.scenes.forEach((_, idx) => {
          ctx.fillStyle = idx === sceneIdx ? "#111111" : "#D4D4D8";
          drawRoundedRect(
            ctx,
            cardX + 56 + idx * 32,
            cardY + cardH - 46,
            idx === sceneIdx ? 22 : 9,
            9,
            4.5
          );
          ctx.fill();
        });

        ctx.restore();
      } else if (spec.templateId === "data-pulse") {
        // ---- 模板 2：科技风数据增长卡片 ----
        const grad = ctx.createLinearGradient(0, 0, W, H);
        grad.addColorStop(0, "#0B0E14");
        grad.addColorStop(1, "#131926");
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, W, H);

        const rad = ctx.createRadialGradient(
          W * 0.78,
          H * 0.24,
          12,
          W * 0.78,
          H * 0.24,
          360
        );
        rad.addColorStop(0, `${accent}40`);
        rad.addColorStop(1, "transparent");
        ctx.fillStyle = rad;
        ctx.fillRect(0, 0, W, H);

        if (refImgRef.current) {
          ctx.save();
          ctx.globalAlpha = 0.16;
          drawImageCover(ctx, refImgRef.current, 0, 0, W, H);
          ctx.restore();
        }

        ctx.save();
        ctx.globalAlpha = stageAlpha;

        const leftX = 80;
        const leftW = W * 0.48;
        ctx.fillStyle = accent;
        ctx.font = "700 18px ui-monospace, SFMono-Regular, monospace";
        ctx.fillText(
          `${scene.kicker || String(sceneIdx + 1).padStart(2, "0")} · METRIC`,
          leftX,
          132
        );

        ctx.fillStyle = "#F8FAFC";
        ctx.font = "800 50px 'PingFang SC', 'Microsoft YaHei', sans-serif";
        const hLines = wrapText(ctx, scene.headline, leftW).slice(0, 2);
        hLines.forEach((ln, i) => {
          ctx.fillText(ln, leftX, 210 + i * 68 + (1 - enter) * 18);
        });

        if (scene.subtitle?.trim()) {
          ctx.fillStyle = "#94A3B8";
          ctx.font = "500 25px 'PingFang SC', 'Microsoft YaHei', sans-serif";
          wrapText(ctx, scene.subtitle, leftW)
            .slice(0, 3)
            .forEach((ln, i) => {
              ctx.fillText(
                ln,
                leftX,
                210 + hLines.length * 68 + 34 + i * 38
              );
            });
        }

        const panelX = W * 0.59;
        const panelY = 104;
        const panelW = W * 0.34;
        const panelH = H - 208;
        ctx.fillStyle = "rgba(255,255,255,0.05)";
        ctx.strokeStyle = "rgba(255,255,255,0.12)";
        ctx.lineWidth = 1.5;
        drawRoundedRect(ctx, panelX, panelY, panelW, panelH, 26);
        ctx.fill();
        ctx.stroke();

        const animatedMetric = formatAnimatedMetric(
          scene.metricValue || "98%",
          easeOutCubic(Math.min(1, localT / 0.72))
        );
        const metricMaxW = panelW - 64;
        let metricFontSize = 66;
        ctx.font = `800 ${metricFontSize}px ui-monospace, SFMono-Regular, monospace`;
        while (
          ctx.measureText(animatedMetric).width > metricMaxW &&
          metricFontSize > 30
        ) {
          metricFontSize -= 4;
          ctx.font = `800 ${metricFontSize}px ui-monospace, SFMono-Regular, monospace`;
        }
        ctx.fillStyle = accent;
        ctx.fillText(animatedMetric, panelX + 32, panelY + 106);

        const barAreaX = panelX + 32;
        const barAreaW = panelW - 64;
        const barBaseY = panelY + panelH - 46;
        const barMaxH = panelH - 210;
        const count = Math.max(1, spec.scenes.length);
        const gap = Math.max(12, Math.min(24, barAreaW * 0.06));
        const bw = Math.min(54, (barAreaW - gap * (count - 1)) / count);
        const totalBarsW = bw * count + gap * (count - 1);
        const startBx = barAreaX + (barAreaW - totalBarsW) / 2;

        spec.scenes.forEach((s, i) => {
          const bx = startBx + i * (bw + gap);
          const pct = Math.max(20, Math.min(100, s.metricPercent || 60));
          const targetH = (pct / 100) * barMaxH;
          const curH = targetH * (i === sceneIdx ? pop : 0.72);
          ctx.fillStyle = i === sceneIdx ? accent : "rgba(255,255,255,0.18)";
          drawRoundedRect(ctx, bx, barBaseY - curH, bw, curH, 10);
          ctx.fill();

          ctx.fillStyle =
            i === sceneIdx ? "#F8FAFC" : "rgba(255,255,255,0.45)";
          ctx.font = "600 13px ui-monospace, SFMono-Regular, monospace";
          ctx.textAlign = "center";
          ctx.fillText(
            String(i + 1).padStart(2, "0"),
            bx + bw / 2,
            barBaseY + 24
          );
          ctx.textAlign = "left";
        });

        ctx.restore();
      } else {
        // ---- 模板 3：竖屏 9:16 口播高亮字幕 ----
        ctx.fillStyle = "#0F1115";
        ctx.fillRect(0, 0, W, H);

        if (refImgRef.current) {
          ctx.save();
          ctx.globalAlpha = 0.34;
          drawImageCover(ctx, refImgRef.current, 0, 0, W, H);
          ctx.restore();
        }

        const vg = ctx.createLinearGradient(0, 0, 0, H);
        vg.addColorStop(0, "rgba(15,17,21,0.62)");
        vg.addColorStop(0.5, "rgba(15,17,21,0.34)");
        vg.addColorStop(1, "rgba(15,17,21,0.92)");
        ctx.fillStyle = vg;
        ctx.fillRect(0, 0, W, H);

        ctx.save();
        ctx.globalAlpha = stageAlpha;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";

        const kickerText = scene.kicker || String(sceneIdx + 1).padStart(2, "0");
        ctx.font = "700 20px ui-monospace, SFMono-Regular, monospace";
        const kw = Math.max(96, ctx.measureText(kickerText).width + 44);
        ctx.fillStyle = accent;
        drawRoundedRect(ctx, (W - kw) / 2, 168, kw, 44, 22);
        ctx.fill();
        ctx.fillStyle = accentInk;
        ctx.fillText(kickerText, W / 2, 190);

        const scale = 0.9 + 0.1 * pop;
        ctx.save();
        ctx.translate(W / 2, H * 0.46);
        ctx.scale(scale, scale);
        ctx.font = "900 62px 'PingFang SC', 'Microsoft YaHei', sans-serif";
        const hLines = wrapText(ctx, scene.headline, W - 128).slice(0, 3);
        const lineStep = 94;
        hLines.forEach((ln, i) => {
          const cy = (i - (hLines.length - 1) / 2) * lineStep;
          if (i === 0) {
            const lw = ctx.measureText(ln).width;
            ctx.fillStyle = accent;
            drawRoundedRect(ctx, -lw / 2 - 22, cy - 42, lw + 44, 84, 18);
            ctx.fill();
            ctx.fillStyle = accentInk;
          } else {
            ctx.fillStyle = "#FFFFFF";
          }
          ctx.fillText(ln, 0, cy);
        });
        ctx.restore();

        if (scene.subtitle?.trim()) {
          ctx.font = "600 30px 'PingFang SC', 'Microsoft YaHei', sans-serif";
          const subLines = wrapText(ctx, scene.subtitle, W - 140).slice(0, 3);
          const boxH = subLines.length * 46 + 34;
          const boxY = H * 0.72;
          ctx.fillStyle = "rgba(15, 17, 21, 0.56)";
          drawRoundedRect(ctx, 48, boxY, W - 96, boxH, 20);
          ctx.fill();
          ctx.fillStyle = "rgba(255,255,255,0.92)";
          subLines.forEach((ln, i) => {
            ctx.fillText(ln, W / 2, boxY + 40 + i * 46);
          });
        }

        ctx.restore();
      }

      // 底部全局细进度条
      ctx.fillStyle = "rgba(255,255,255,0.16)";
      ctx.fillRect(0, H - 6, W, 6);
      ctx.fillStyle = accent;
      ctx.fillRect(0, H - 6, W * Math.min(1, t / totalDur), 6);

      // 免费档水印
      if (spec.watermark) {
        ctx.fillStyle = "rgba(17,17,17,0.68)";
        drawRoundedRect(ctx, W - 196, 20, 174, 30, 15);
        ctx.fill();
        ctx.fillStyle = "#FFFFFF";
        ctx.font = "600 13px ui-monospace, SFMono-Regular, monospace";
        ctx.textBaseline = "middle";
        ctx.textAlign = "center";
        ctx.fillText("MotionCopy · Free", W - 109, 35);
      }

      ctx.restore();
    },
    [spec, totalDur, locateSceneIndex, getDotGridBg, refImgVersion]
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
