"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Download, Loader2, Pause, Play, RotateCcw } from "lucide-react";
import type { WorkbenchScene, WorkbenchSceneSpec } from "@/types/template";

interface MotionCanvasPlayerProps {
  spec: WorkbenchSceneSpec;
  activeSceneIdx?: number;
  onActiveSceneChange?: (idx: number) => void;
}

function easeOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - c, 3);
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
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
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.closePath();
}

export function MotionCanvasPlayer({
  spec,
  activeSceneIdx,
  onActiveSceneChange,
}: MotionCanvasPlayerProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const refImgRef = useRef<HTMLImageElement | null>(null);
  const [playing, setPlaying] = useState(true);
  const [currentTime, setCurrentTime] = useState(0);
  const [exporting, setExporting] = useState(false);

  const totalDur = Math.max(1, spec.totalDurationSec || 6);

  // 加载用户上传的参考图片
  useEffect(() => {
    if (!spec.referenceImageUrl) {
      refImgRef.current = null;
      return;
    }
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      refImgRef.current = img;
    };
    img.src = spec.referenceImageUrl;
  }, [spec.referenceImageUrl]);

  // 外部选中某一幕时自动定位到该幕（方便局部改字即时查看）
  useEffect(() => {
    if (activeSceneIdx === undefined) return;
    const target = spec.scenes[activeSceneIdx];
    if (target) {
      setCurrentTime(target.startSec + Math.min(1.0, target.durationSec * 0.45));
    }
  }, [activeSceneIdx, spec.scenes]);

  const drawFrame = useCallback(
    (t: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      const W = canvas.width;
      const H = canvas.height;
      const accent = spec.accentColor || "#C5F038";

      // 定位当前分镜
      let sceneIdx = spec.scenes.length - 1;
      for (let i = 0; i < spec.scenes.length; i++) {
        const s = spec.scenes[i];
        if (t >= s.startSec && t < s.startSec + s.durationSec) {
          sceneIdx = i;
          break;
        }
      }
      const scene: WorkbenchScene = spec.scenes[Math.max(0, sceneIdx)] ?? {
        id: "s1",
        index: 1,
        startSec: 0,
        durationSec: totalDur,
        kicker: "PART 01",
        headline: spec.globalTitle || "MotionCopy",
        subtitle: "",
        highlight: "",
        metricValue: "100%",
        metricPercent: 80,
      };
      const localT = Math.max(0, t - scene.startSec);
      const localProgress = Math.min(1, localT / Math.max(0.1, scene.durationSec));
      const enter = easeOutCubic(Math.min(1, localT / 0.55));

      ctx.save();

      if (spec.templateId === "popup-quote") {
        // ---- 模板 1：定格纸艺金句卡（12fps 步进微抖动） ----
        const stepFrame = Math.floor(t * 12);
        const jitterX = Math.sin(stepFrame * 12.9898) * 1.4;
        const jitterY = Math.cos(stepFrame * 78.233) * 1.4;

        ctx.fillStyle = "#F5F0E6";
        ctx.fillRect(0, 0, W, H);

        // 纸张格纹底衬
        ctx.strokeStyle = "rgba(24,24,24,0.05)";
        ctx.lineWidth = 1;
        for (let gx = 40; gx < W; gx += 48) {
          ctx.beginPath();
          ctx.moveTo(gx, 0);
          ctx.lineTo(gx, H);
          ctx.stroke();
        }
        for (let gy = 40; gy < H; gy += 48) {
          ctx.beginPath();
          ctx.moveTo(0, gy);
          ctx.lineTo(W, gy);
          ctx.stroke();
        }

        // 立体翻转纸卡阴影与主体
        const cardW = W * 0.8;
        const cardH = H * 0.68;
        const cardX = (W - cardW) / 2 + jitterX;
        const cardY = (H - cardH) / 2 + (1 - enter) * 42 + jitterY;

        ctx.fillStyle = "rgba(24,24,24,0.12)";
        drawRoundedRect(ctx, cardX + 12, cardY + 14, cardW, cardH, 28);
        ctx.fill();

        ctx.fillStyle = "#FFFDF9";
        ctx.strokeStyle = "#181818";
        ctx.lineWidth = 3;
        drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 28);
        ctx.fill();
        ctx.stroke();

        // 若有参考图，在右侧作为贴纸插图展示
        const hasRef = Boolean(refImgRef.current);
        const textMaxW = hasRef ? cardW * 0.56 : cardW - 96;
        if (refImgRef.current) {
          const imgBoxW = cardW * 0.32;
          const imgBoxH = cardH * 0.72;
          const imgX = cardX + cardW - imgBoxW - 36;
          const imgY = cardY + (cardH - imgBoxH) / 2;
          ctx.save();
          drawRoundedRect(ctx, imgX, imgY, imgBoxW, imgBoxH, 18);
          ctx.clip();
          ctx.drawImage(refImgRef.current, imgX, imgY, imgBoxW, imgBoxH);
          ctx.restore();
          ctx.strokeStyle = "#181818";
          ctx.lineWidth = 2;
          drawRoundedRect(ctx, imgX, imgY, imgBoxW, imgBoxH, 18);
          ctx.stroke();
        }

        // 顶部拉条标签
        ctx.fillStyle = accent;
        drawRoundedRect(ctx, cardX + 48, cardY + 42, 138, 34, 17);
        ctx.fill();
        ctx.fillStyle = "#181818";
        ctx.font = "bold 16px monospace";
        ctx.fillText(scene.kicker, cardX + 68, cardY + 64);

        // 大标题（带荧光下划线）
        ctx.fillStyle = "#181818";
        ctx.font = "800 50px 'PingFang SC', 'Microsoft YaHei', sans-serif";
        const hLines = wrapText(ctx, scene.headline, textMaxW).slice(0, 2);
        hLines.forEach((ln, i) => {
          const ly = cardY + 150 + i * 68;
          const lw = ctx.measureText(ln).width;
          ctx.fillStyle = accent;
          ctx.fillRect(cardX + 48, ly - 12, lw * enter, 18);
          ctx.fillStyle = "#181818";
          ctx.fillText(ln, cardX + 48, ly);
        });

        // 副标题
        ctx.fillStyle = "#5E5B53";
        ctx.font = "500 26px 'PingFang SC', 'Microsoft YaHei', sans-serif";
        const subLines = wrapText(ctx, scene.subtitle, textMaxW).slice(0, 3);
        subLines.forEach((ln, i) => {
          ctx.fillText(ln, cardX + 48, cardY + 290 + i * 38);
        });

        // 底部页码指示点
        spec.scenes.forEach((_, idx) => {
          ctx.fillStyle = idx === sceneIdx ? "#181818" : "#D6D1C5";
          drawRoundedRect(
            ctx,
            cardX + 48 + idx * 34,
            cardY + cardH - 48,
            idx === sceneIdx ? 24 : 10,
            10,
            5
          );
          ctx.fill();
        });
      } else if (spec.templateId === "data-pulse") {
        // ---- 模板 2：科技风数据增长卡片 ----
        const grad = ctx.createLinearGradient(0, 0, W, H);
        grad.addColorStop(0, "#090D16");
        grad.addColorStop(1, "#111827");
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, W, H);

        // 柔光氛围球
        const rad = ctx.createRadialGradient(W * 0.78, H * 0.22, 10, W * 0.78, H * 0.22, 340);
        rad.addColorStop(0, `${accent}44`);
        rad.addColorStop(1, "transparent");
        ctx.fillStyle = rad;
        ctx.fillRect(0, 0, W, H);

        if (refImgRef.current) {
          ctx.save();
          ctx.globalAlpha = 0.18;
          ctx.drawImage(refImgRef.current, 0, 0, W, H);
          ctx.restore();
        }

        // 左列指标文字
        ctx.fillStyle = accent;
        ctx.font = "bold 20px monospace";
        ctx.fillText(`${scene.kicker} · LIVE METRIC`, 84, 120);

        ctx.fillStyle = "#F8FAFC";
        ctx.font = "800 54px 'PingFang SC', 'Microsoft YaHei', sans-serif";
        const hLines = wrapText(ctx, scene.headline, W * 0.52).slice(0, 2);
        hLines.forEach((ln, i) => {
          ctx.fillText(ln, 84, 198 + i * 68);
        });

        ctx.fillStyle = "#94A3B8";
        ctx.font = "500 26px 'PingFang SC', 'Microsoft YaHei', sans-serif";
        wrapText(ctx, scene.subtitle, W * 0.52)
          .slice(0, 3)
          .forEach((ln, i) => {
            ctx.fillText(ln, 84, 346 + i * 38);
          });

        // 右侧数据增长仪表与柱状图
        const panelX = W * 0.62;
        const panelY = 120;
        const panelW = W * 0.31;
        const panelH = H - 240;
        ctx.fillStyle = "rgba(255,255,255,0.06)";
        ctx.strokeStyle = "rgba(255,255,255,0.14)";
        ctx.lineWidth = 2;
        drawRoundedRect(ctx, panelX, panelY, panelW, panelH, 26);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = accent;
        ctx.font = "800 68px monospace";
        ctx.fillText(scene.metricValue || "98%", panelX + 36, panelY + 110);

        // 动态增长柱状条
        const barBaseY = panelY + panelH - 56;
        const barMaxH = panelH - 220;
        spec.scenes.slice(0, 4).forEach((s, i) => {
          const bw = 44;
          const bx = panelX + 36 + i * 74;
          const targetH = (Math.max(20, s.metricPercent || 60) / 100) * barMaxH;
          const curH = targetH * (i === sceneIdx ? enter : 0.72);
          ctx.fillStyle = i === sceneIdx ? accent : "rgba(255,255,255,0.2)";
          drawRoundedRect(ctx, bx, barBaseY - curH, bw, curH, 10);
          ctx.fill();
        });
      } else {
        // ---- 模板 3：竖屏 9:16 口播高亮字幕 ----
        ctx.fillStyle = "#121216";
        ctx.fillRect(0, 0, W, H);

        if (refImgRef.current) {
          ctx.save();
          ctx.globalAlpha = 0.32;
          ctx.drawImage(refImgRef.current, 0, 0, W, H);
          ctx.restore();
        }

        const vg = ctx.createLinearGradient(0, 0, 0, H);
        vg.addColorStop(0, "rgba(18,18,22,0.55)");
        vg.addColorStop(0.5, "rgba(18,18,22,0.3)");
        vg.addColorStop(1, "rgba(18,18,22,0.92)");
        ctx.fillStyle = vg;
        ctx.fillRect(0, 0, W, H);

        // 顶部标签
        ctx.fillStyle = accent;
        drawRoundedRect(ctx, (W - 180) / 2, 160, 180, 42, 21);
        ctx.fill();
        ctx.fillStyle = "#181818";
        ctx.font = "bold 20px monospace";
        ctx.textAlign = "center";
        ctx.fillText(scene.kicker, W / 2, 188);

        // 居中弹跳大字
        const scale = 0.88 + 0.12 * enter;
        ctx.save();
        ctx.translate(W / 2, H * 0.48);
        ctx.scale(scale, scale);
        ctx.fillStyle = "#FFFFFF";
        ctx.font = "900 66px 'PingFang SC', 'Microsoft YaHei', sans-serif";
        const hLines = wrapText(ctx, scene.headline, W - 120).slice(0, 3);
        hLines.forEach((ln, i) => {
          const y = (i - (hLines.length - 1) / 2) * 86;
          if (i === 0) {
            const lw = ctx.measureText(ln).width;
            ctx.fillStyle = accent;
            drawRoundedRect(ctx, -lw / 2 - 16, y - 54, lw + 32, 72, 16);
            ctx.fill();
            ctx.fillStyle = "#181818";
          } else {
            ctx.fillStyle = "#FFFFFF";
          }
          ctx.fillText(ln, 0, y);
        });
        ctx.restore();

        // 底部字幕条
        ctx.fillStyle = "rgba(255,255,255,0.88)";
        ctx.font = "600 32px 'PingFang SC', 'Microsoft YaHei', sans-serif";
        wrapText(ctx, scene.subtitle, W - 120)
          .slice(0, 3)
          .forEach((ln, i) => {
            ctx.fillText(ln, W / 2, H * 0.72 + i * 48);
          });
        ctx.textAlign = "left";
      }

      // 底部全局进度细条
      ctx.fillStyle = "rgba(255,255,255,0.18)";
      ctx.fillRect(0, H - 8, W, 8);
      ctx.fillStyle = accent;
      ctx.fillRect(0, H - 8, W * Math.min(1, t / totalDur), 8);

      // 免费档位角标水印（SVIP / 极速通道自动去水印）
      if (spec.watermark) {
        ctx.fillStyle = "rgba(24,24,24,0.65)";
        drawRoundedRect(ctx, W - 210, 20, 186, 32, 16);
        ctx.fill();
        ctx.fillStyle = "#FFFFFF";
        ctx.font = "bold 14px monospace";
        ctx.fillText("MotionCopy · Free", W - 192, 41);
      }

      // 局部幕进度指示
      if (localProgress >= 0 && onActiveSceneChange) {
        // 仅在渲染需要时由播放循环同步
      }

      ctx.restore();
    },
    [spec, totalDur, onActiveSceneChange]
  );

  // 实时绘制当前帧
  useEffect(() => {
    drawFrame(currentTime);
  }, [currentTime, drawFrame]);

  // 播放循环
  useEffect(() => {
    if (!playing) return;
    let rafId = 0;
    let lastTs = performance.now();

    const tick = (now: number) => {
      const dt = (now - lastTs) / 1000;
      lastTs = now;
      setCurrentTime((prev) => {
        const next = prev + dt;
        return next >= totalDur ? 0 : next;
      });
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [playing, totalDur]);

  // 浏览器端零服务器算力录制导出 WebM
  async function handleExportWebM() {
    const canvas = canvasRef.current;
    if (!canvas || typeof MediaRecorder === "undefined") return;
    setExporting(true);
    setPlaying(false);
    try {
      const stream = canvas.captureStream(30);
      const mimeType = MediaRecorder.isTypeSupported("video/webm;codecs=vp9")
        ? "video/webm;codecs=vp9"
        : "video/webm";
      const recorder = new MediaRecorder(stream, { mimeType });
      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };

      const donePromise = new Promise<Blob>((resolve) => {
        recorder.onstop = () => resolve(new Blob(chunks, { type: mimeType }));
      });

      recorder.start();
      const fps = 30;
      const totalFrames = Math.ceil(totalDur * fps);
      for (let f = 0; f <= totalFrames; f++) {
        drawFrame(f / fps);
        await new Promise((r) => setTimeout(r, 1000 / fps));
      }
      recorder.stop();
      const blob = await donePromise;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${spec.templateId}-${Date.now()}.webm`;
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setExporting(false);
      setPlaying(true);
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-center overflow-hidden rounded-2xl border border-[var(--mc-border)] bg-[#0f0f12]">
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
      <div className="flex flex-wrap items-center gap-2.5 rounded-2xl border border-[var(--mc-border)] bg-[var(--mc-bg)] px-3.5 py-2.5">
        <button
          type="button"
          onClick={() => setPlaying((p) => !p)}
          aria-label={playing ? "暂停播放" : "继续播放"}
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
            setCurrentTime(0);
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
          value={currentTime}
          onChange={(e) => {
            setPlaying(false);
            setCurrentTime(Number(e.target.value));
          }}
          aria-label="拖动时间轴"
          className="mc-slider flex-1"
        />

        <span className="tabular-nums font-mono text-[11px] text-[var(--mc-ink-muted)]">
          {currentTime.toFixed(1)}s / {totalDur.toFixed(1)}s
        </span>

        <button
          type="button"
          disabled={exporting}
          onClick={() => void handleExportWebM()}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[var(--mc-accent)] px-3.5 py-1.5 text-xs font-bold text-[var(--mc-accent-ink)] disabled:opacity-50"
        >
          {exporting ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Download className="h-3.5 w-3.5" />
          )}
          {exporting ? "录制导出中..." : "导出 WebM"}
        </button>
      </div>
    </div>
  );
}
