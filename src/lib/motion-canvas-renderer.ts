import type { WorkbenchScene, WorkbenchSceneSpec } from "@/types/template";

const dotBgCache = new Map<string, HTMLCanvasElement>();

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

export function formatMotionClock(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

/** 预渲染纸艺点阵背景到离屏画布（按尺寸模块级复用，杜绝每帧 460+ 次路径提交） */
function getDotGridBg(W: number, H: number): HTMLCanvasElement {
  const key = `${W}x${H}`;
  const cached = dotBgCache.get(key);
  if (cached) return cached;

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
  dotBgCache.set(key, off);
  return off;
}

/** 绘制 16-bit 像素小人（支持眨眼、说话张嘴、角色切换与主题色配件） */
function drawPixelCharacter(
  ctx: CanvasRenderingContext2D,
  originX: number,
  originY: number,
  px: number,
  accent: string,
  variant: number,
  isBlinking: boolean,
  isMouthOpen: boolean
) {
  const hair = variant % 2 === 0 ? "#F59E0B" : "#A78BFA";
  const hairShadow = variant % 2 === 0 ? "#B45309" : "#6D28D9";
  const skin = "#FDE2C4";
  const body = variant % 2 === 0 ? "#334155" : "#1E293B";
  const outline = "#090D1F";

  const put = (gx: number, gy: number, w: number, h: number, color: string) => {
    ctx.fillStyle = color;
    ctx.fillRect(
      Math.round(originX + gx * px),
      Math.round(originY + gy * px),
      Math.round(w * px),
      Math.round(h * px)
    );
  };

  put(3, 0, 8, 1, outline);
  put(2, 1, 10, 2, hair);
  put(1, 3, 12, 2, hair);
  put(2, 4, 2, 2, hairShadow);
  put(10, 4, 2, 2, hairShadow);

  put(1, 2, 1, 4, accent);
  put(12, 2, 1, 4, accent);
  put(3, 1, 8, 1, accent);

  put(3, 4, 8, 6, skin);
  put(2, 5, 1, 4, outline);
  put(11, 5, 1, 4, outline);

  if (isBlinking) {
    put(4, 6, 2, 1, outline);
    put(8, 6, 2, 1, outline);
  } else {
    put(4, 5, 2, 2, outline);
    put(8, 5, 2, 2, outline);
    put(4, 5, 1, 1, "#FFFFFF");
    put(8, 5, 1, 1, "#FFFFFF");
  }

  put(3, 7, 1, 1, "#FDA4AF");
  put(10, 7, 1, 1, "#FDA4AF");

  if (isMouthOpen) {
    put(6, 8, 2, 1.5, "#BE123C");
  } else {
    put(6, 8, 2, 1, outline);
  }

  put(2, 10, 10, 2, accent);
  put(9, 12, 2, 2, accent);
  put(2, 12, 10, 5, body);
  put(1, 12, 1, 4, outline);
  put(12, 12, 1, 4, outline);
  put(4, 13, 2, 2, "#F8FAFC");
}

export function locateMotionSceneIndex(
  scenes: WorkbenchScene[],
  t: number
): number {
  if (scenes.length === 0) return 0;
  for (let i = 0; i < scenes.length; i++) {
    const s = scenes[i];
    if (t >= s.startSec && t < s.startSec + s.durationSec) {
      return i;
    }
  }
  return scenes.length - 1;
}

export interface DrawMotionFrameOptions {
  refImg?: HTMLImageElement | null;
  showProgressBar?: boolean;
  showWatermark?: boolean;
}

/**
 * 统一动效帧绘制纯函数：
 * 自动将物理 Canvas 尺寸映射到 spec.width x spec.height 逻辑坐标系，
 * 既可用于 1080p/720p 全分辨率播放导出，也可用于低分辨率缩略图零 CDN 成本渲染。
 */
export function drawMotionFrame(
  canvas: HTMLCanvasElement,
  spec: WorkbenchSceneSpec,
  t: number,
  options: DrawMotionFrameOptions = {}
): void {
  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) return;

  // 统一使用模板逻辑设计坐标系，确保 480p / 720p / 1080p 与低清缩略图均按矢量等比无损缩放
  const defaultLogicW =
    spec.aspectRatio === "9:16"
      ? 720
      : spec.aspectRatio === "1:1"
        ? 960
        : 1280;
  const defaultLogicH =
    spec.aspectRatio === "9:16"
      ? 1280
      : spec.aspectRatio === "1:1"
        ? 960
        : 720;
  const W = Math.max(1, spec.designWidth || defaultLogicW);
  const H = Math.max(1, spec.designHeight || defaultLogicH);
  const scaleX = canvas.width / W;
  const scaleY = canvas.height / H;

  const totalDur = Math.max(1, spec.totalDurationSec || 6);
  const accent = spec.accentColor || "#2563EB";
  const accentInk = getContrastInk(accent);
  const refImg = options.refImg ?? null;
  const showProgressBar = options.showProgressBar ?? true;
  const showWatermark = options.showWatermark ?? true;

  const sceneIdx = locateMotionSceneIndex(spec.scenes, t);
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
    sceneIdx < spec.scenes.length - 1 ? Math.min(1, timeLeft / 0.28) : 1;
  const stageAlpha = Math.max(0, Math.min(1, enter * 1.15) * exitFade);

  ctx.save();
  ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";

  if (spec.templateId === "popup-quote") {
    // ---- 模板 1：极简纸艺金句卡 ----
    ctx.drawImage(getDotGridBg(W, H), 0, 0);

    const floatY = Math.sin(t * 2.0) * 3.0;
    const cardW = W * 0.82;
    const cardH = H * 0.72;
    const cardX = (W - cardW) / 2;
    const cardY = (H - cardH) / 2 + (1 - pop) * 26 + floatY;

    ctx.save();
    ctx.globalAlpha = stageAlpha;

    ctx.fillStyle = "rgba(15, 23, 42, 0.045)";
    drawRoundedRect(ctx, cardX - 6, cardY + 22, cardW + 12, cardH + 6, 36);
    ctx.fill();

    ctx.fillStyle = "rgba(15, 23, 42, 0.075)";
    drawRoundedRect(ctx, cardX + 2, cardY + 12, cardW - 4, cardH, 32);
    ctx.fill();

    ctx.fillStyle = "#FFFFFF";
    drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 30);
    ctx.fill();

    ctx.strokeStyle = "rgba(17,17,17,0.07)";
    ctx.lineWidth = 2;
    drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 30);
    ctx.stroke();

    const hasRef = Boolean(refImg);
    const textMaxW = hasRef ? cardW * 0.54 : cardW - 112;
    if (refImg) {
      const imgBoxW = cardW * 0.34;
      const imgBoxH = cardH * 0.76;
      const imgX = cardX + cardW - imgBoxW - 40;
      const imgY = cardY + (cardH - imgBoxH) / 2;
      ctx.save();
      drawRoundedRect(ctx, imgX, imgY, imgBoxW, imgBoxH, 20);
      ctx.clip();
      drawImageCover(ctx, refImg, imgX, imgY, imgBoxW, imgBoxH);
      ctx.restore();
      ctx.strokeStyle = "rgba(17,17,17,0.08)";
      ctx.lineWidth = 1.5;
      drawRoundedRect(ctx, imgX, imgY, imgBoxW, imgBoxH, 20);
      ctx.stroke();
    }

    ctx.font = "700 18px ui-monospace, SFMono-Regular, monospace";
    const kickerText = scene.kicker || String(sceneIdx + 1).padStart(2, "0");
    const kickerW = Math.max(58, ctx.measureText(kickerText).width + 32);
    ctx.fillStyle = accent;
    drawRoundedRect(ctx, cardX + 56, cardY + 46, kickerW, 36, 10);
    ctx.fill();
    ctx.fillStyle = accentInk;
    ctx.textBaseline = "middle";
    ctx.fillText(kickerText, cardX + 72, cardY + 64);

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

    if (hasSub) {
      ctx.fillStyle = "#52525B";
      ctx.font = "500 26px 'PingFang SC', 'Microsoft YaHei', sans-serif";
      const subLines = wrapText(ctx, scene.subtitle, textMaxW).slice(0, 3);
      const subBaseY = titleBaseY + hLines.length * 70 + 26;
      subLines.forEach((ln, i) => {
        ctx.fillText(ln, cardX + 56, subBaseY + i * 40);
      });
    }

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

    if (refImg) {
      ctx.save();
      ctx.globalAlpha = 0.16;
      drawImageCover(ctx, refImg, 0, 0, W, H);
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
          ctx.fillText(ln, leftX, 210 + hLines.length * 68 + 34 + i * 38);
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

      ctx.fillStyle = i === sceneIdx ? "#F8FAFC" : "rgba(255,255,255,0.45)";
      ctx.font = "600 13px ui-monospace, SFMono-Regular, monospace";
      ctx.textAlign = "center";
      ctx.fillText(String(i + 1).padStart(2, "0"), bx + bw / 2, barBaseY + 24);
      ctx.textAlign = "left";
    });

    ctx.restore();
  } else if (spec.templateId === "split-comparison") {
    // ---- 模板 4：双栏对比卡片 ----
    const grad = ctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, "#0A0E17");
    grad.addColorStop(1, "#121826");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    const glow = ctx.createRadialGradient(
      W * 0.78,
      H * 0.5,
      20,
      W * 0.78,
      H * 0.5,
      420
    );
    glow.addColorStop(0, `${accent}36`);
    glow.addColorStop(1, "transparent");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);

    if (refImg) {
      ctx.save();
      ctx.globalAlpha = 0.14;
      drawImageCover(ctx, refImg, 0, 0, W, H);
      ctx.restore();
    }

    ctx.save();
    ctx.globalAlpha = stageAlpha;

    const kickerText =
      scene.kicker || `VS ${String(sceneIdx + 1).padStart(2, "0")}`;
    ctx.font = "700 18px ui-monospace, SFMono-Regular, monospace";
    const kw = Math.max(92, ctx.measureText(kickerText).width + 38);
    ctx.fillStyle = "rgba(255,255,255,0.08)";
    drawRoundedRect(ctx, (W - kw) / 2, 46, kw, 38, 19);
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.16)";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = "#F8FAFC";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(kickerText, W / 2, 65);

    const cardW = W * 0.41;
    const cardH = H * 0.64;
    const cardY = 126;
    const slideOffset = (1 - pop) * 44;
    const leftX = W * 0.06 - slideOffset;
    const rightX = W * 0.53 + slideOffset;

    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = "rgba(255,255,255,0.045)";
    ctx.strokeStyle = "rgba(255,255,255,0.12)";
    ctx.lineWidth = 1.8;
    drawRoundedRect(ctx, leftX, cardY, cardW, cardH, 28);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "rgba(248, 113, 113, 0.9)";
    ctx.beginPath();
    ctx.arc(leftX + 42, cardY + 52, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#94A3B8";
    ctx.font = "700 17px ui-monospace, SFMono-Regular, monospace";
    ctx.fillText(
      scene.leftLabel || "BEFORE · 传统方式",
      leftX + 60,
      cardY + 58
    );

    const leftBody =
      scene.leftText?.trim() || scene.subtitle?.trim() || scene.headline;
    ctx.fillStyle = "#CBD5E1";
    ctx.font = "700 34px 'PingFang SC', 'Microsoft YaHei', sans-serif";
    const lLines = wrapText(ctx, leftBody, cardW - 76).slice(0, 4);
    const lStartY = cardY + cardH * 0.44 - ((lLines.length - 1) * 52) / 2;
    lLines.forEach((ln, i) => {
      ctx.fillText(ln, leftX + 38, lStartY + i * 54);
    });

    ctx.fillStyle = `${accent}1F`;
    ctx.strokeStyle = `${accent}99`;
    ctx.lineWidth = 2;
    drawRoundedRect(ctx, rightX, cardY, cardW, cardH, 28);
    ctx.fill();
    ctx.stroke();

    const rightLabelText = scene.rightLabel || "AFTER · 推荐方案";
    ctx.font = "700 16px ui-monospace, SFMono-Regular, monospace";
    const rlW = Math.min(
      cardW - 76,
      ctx.measureText(rightLabelText).width + 28
    );
    ctx.fillStyle = accent;
    drawRoundedRect(ctx, rightX + 38, cardY + 34, rlW, 34, 10);
    ctx.fill();
    ctx.fillStyle = accentInk;
    ctx.textBaseline = "middle";
    ctx.fillText(rightLabelText, rightX + 52, cardY + 51);

    ctx.textBaseline = "alphabetic";
    const rightBody = scene.rightText?.trim() || scene.headline;
    ctx.fillStyle = "#FFFFFF";
    ctx.font = "800 38px 'PingFang SC', 'Microsoft YaHei', sans-serif";
    const rLines = wrapText(ctx, rightBody, cardW - 76).slice(0, 4);
    const rStartY = cardY + cardH * 0.46 - ((rLines.length - 1) * 56) / 2;
    rLines.forEach((ln, i) => {
      ctx.fillText(ln, rightX + 38, rStartY + i * 58);
    });

    const vsR = 38 * (0.85 + 0.15 * pop);
    const pulseR = vsR + 10 + Math.sin(t * 4.5) * 4;
    ctx.save();
    ctx.globalAlpha = stageAlpha * 0.28;
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.arc(W / 2, cardY + cardH / 2, pulseR, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.arc(W / 2, cardY + cardH / 2, vsR, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#0A0E17";
    ctx.lineWidth = 6;
    ctx.stroke();

    ctx.fillStyle = accentInk;
    ctx.font = "900 24px ui-monospace, SFMono-Regular, monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("VS", W / 2, cardY + cardH / 2 + 1);

    const totalDotW = spec.scenes.length * 30 - 12;
    const dotStartX = (W - totalDotW) / 2;
    spec.scenes.forEach((_, idx) => {
      ctx.fillStyle = idx === sceneIdx ? accent : "rgba(255,255,255,0.22)";
      drawRoundedRect(
        ctx,
        dotStartX + idx * 30,
        H - 52,
        idx === sceneIdx ? 22 : 8,
        8,
        4
      );
      ctx.fill();
    });

    ctx.restore();
  } else if (spec.templateId === "story-timeline") {
    // ---- 模板 5：演进节点时间轴 ----
    ctx.fillStyle = "#0D111A";
    ctx.fillRect(0, 0, W, H);

    ctx.strokeStyle = "rgba(255,255,255,0.035)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let gx = 80; gx < W; gx += 80) {
      ctx.moveTo(gx, 0);
      ctx.lineTo(gx, H);
    }
    for (let gy = 80; gy < H; gy += 80) {
      ctx.moveTo(0, gy);
      ctx.lineTo(W, gy);
    }
    ctx.stroke();

    const topGlow = ctx.createRadialGradient(
      W * 0.5,
      120,
      10,
      W * 0.5,
      120,
      480
    );
    topGlow.addColorStop(0, `${accent}2E`);
    topGlow.addColorStop(1, "transparent");
    ctx.fillStyle = topGlow;
    ctx.fillRect(0, 0, W, H);

    const count = Math.max(1, spec.scenes.length);
    const railLeft = 120;
    const railRight = W - 120;
    const railY = 126;
    const stepX = count > 1 ? (railRight - railLeft) / (count - 1) : 0;
    const nodeX = (idx: number) => (count > 1 ? railLeft + idx * stepX : W / 2);

    ctx.strokeStyle = "rgba(255,255,255,0.16)";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(railLeft, railY);
    ctx.lineTo(railRight, railY);
    ctx.stroke();

    const prevIdx = Math.max(0, sceneIdx - 1);
    const beamEndX =
      count > 1
        ? nodeX(prevIdx) + (nodeX(sceneIdx) - nodeX(prevIdx)) * enter
        : W / 2;
    ctx.strokeStyle = accent;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(railLeft, railY);
    ctx.lineTo(beamEndX, railY);
    ctx.stroke();

    spec.scenes.forEach((s, i) => {
      const nx = nodeX(i);
      const reached = i <= sceneIdx;
      const isCur = i === sceneIdx;
      if (isCur) {
        ctx.save();
        ctx.globalAlpha = 0.3;
        ctx.fillStyle = accent;
        ctx.beginPath();
        ctx.arc(nx, railY, 20 + Math.sin(t * 4) * 3, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      ctx.fillStyle = reached ? accent : "#1E2638";
      ctx.beginPath();
      ctx.arc(nx, railY, isCur ? 11 : 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = reached ? "#FFFFFF" : "rgba(255,255,255,0.3)";
      ctx.lineWidth = isCur ? 3 : 1.5;
      ctx.stroke();

      ctx.fillStyle = isCur
        ? "#FFFFFF"
        : reached
          ? "rgba(255,255,255,0.75)"
          : "rgba(255,255,255,0.38)";
      ctx.font = isCur
        ? "800 16px ui-monospace, SFMono-Regular, monospace"
        : "600 14px ui-monospace, SFMono-Regular, monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "alphabetic";
      const label = (s.kicker || `0${i + 1}`).slice(0, 10);
      ctx.fillText(label, nx, railY - 26);
    });

    ctx.save();
    ctx.globalAlpha = stageAlpha;
    ctx.textAlign = "left";
    const cardX = 88;
    const cardY = 204 + (1 - pop) * 26;
    const cardW = W - 176;
    const cardH = 440;

    ctx.fillStyle = "rgba(255,255,255,0.045)";
    ctx.strokeStyle = "rgba(255,255,255,0.12)";
    ctx.lineWidth = 1.6;
    drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 30);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = accent;
    drawRoundedRect(ctx, cardX + 36, cardY + 46, 6, cardH - 92, 3);
    ctx.fill();

    const hasRef = Boolean(refImg);
    const textMaxW = hasRef ? cardW * 0.53 : cardW - 130;
    if (refImg) {
      const imgW = cardW * 0.34;
      const imgH = cardH * 0.74;
      const imgX = cardX + cardW - imgW - 44;
      const imgY = cardY + (cardH - imgH) / 2;
      ctx.save();
      drawRoundedRect(ctx, imgX, imgY, imgW, imgH, 20);
      ctx.clip();
      drawImageCover(ctx, refImg, imgX, imgY, imgW, imgH);
      ctx.restore();
      ctx.strokeStyle = "rgba(255,255,255,0.16)";
      ctx.lineWidth = 1.5;
      drawRoundedRect(ctx, imgX, imgY, imgW, imgH, 20);
      ctx.stroke();
    }

    const tagText = scene.kicker || `STEP 0${sceneIdx + 1}`;
    ctx.font = "700 18px ui-monospace, SFMono-Regular, monospace";
    const tagW = Math.max(88, ctx.measureText(tagText).width + 34);
    ctx.fillStyle = accent;
    drawRoundedRect(ctx, cardX + 68, cardY + 52, tagW, 38, 12);
    ctx.fill();
    ctx.fillStyle = accentInk;
    ctx.textBaseline = "middle";
    ctx.fillText(tagText, cardX + 85, cardY + 71);

    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = "#F8FAFC";
    ctx.font = "800 46px 'PingFang SC', 'Microsoft YaHei', sans-serif";
    const hLines = wrapText(ctx, scene.headline, textMaxW).slice(0, 2);
    const hBaseY = cardY + 178;
    hLines.forEach((ln, i) => {
      ctx.fillText(ln, cardX + 68, hBaseY + i * 64 + (1 - enter) * 14);
    });

    if (scene.subtitle?.trim()) {
      ctx.fillStyle = "#94A3B8";
      ctx.font = "500 26px 'PingFang SC', 'Microsoft YaHei', sans-serif";
      wrapText(ctx, scene.subtitle, textMaxW)
        .slice(0, 3)
        .forEach((ln, i) => {
          ctx.fillText(
            ln,
            cardX + 68,
            hBaseY + hLines.length * 64 + 34 + i * 40
          );
        });
    }

    ctx.restore();
  } else if (spec.templateId === "audiogram-wave") {
    // ---- 模板 6：播客声波字幕卡 ----
    const grad = ctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, "#110E18");
    grad.addColorStop(1, "#1B1429");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    if (refImg) {
      ctx.save();
      ctx.globalAlpha = 0.16;
      drawImageCover(ctx, refImg, 0, 0, W, H);
      ctx.restore();
    }

    const aura = ctx.createRadialGradient(
      W / 2,
      H * 0.3,
      20,
      W / 2,
      H * 0.3,
      W * 0.45
    );
    aura.addColorStop(0, `${accent}44`);
    aura.addColorStop(1, "transparent");
    ctx.fillStyle = aura;
    ctx.fillRect(0, 0, W, H);

    ctx.fillStyle = "rgba(255,255,255,0.08)";
    drawRoundedRect(ctx, 56, 48, 210, 40, 20);
    ctx.fill();
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.arc(80, 68, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#F8FAFC";
    ctx.font = "700 16px ui-monospace, SFMono-Regular, monospace";
    ctx.textBaseline = "middle";
    ctx.fillText(
      `PODCAST · ${scene.kicker || `EP.0${sceneIdx + 1}`}`,
      96,
      68
    );

    ctx.textAlign = "right";
    ctx.fillStyle = "rgba(255,255,255,0.68)";
    ctx.fillText(
      `${formatMotionClock(t)} / ${formatMotionClock(totalDur)}`,
      W - 56,
      68
    );
    ctx.textAlign = "left";

    const discX = W / 2;
    const discY = H * 0.29;
    const discR = Math.min(W, H) * 0.125;
    ctx.save();
    ctx.translate(discX, discY);
    ctx.rotate(t * 0.55);

    if (refImg) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(0, 0, discR, 0, Math.PI * 2);
      ctx.clip();
      drawImageCover(ctx, refImg, -discR, -discR, discR * 2, discR * 2);
      ctx.restore();
    } else {
      const discGrad = ctx.createRadialGradient(0, 0, 12, 0, 0, discR);
      discGrad.addColorStop(0, accent);
      discGrad.addColorStop(0.38, "#1E1A2E");
      discGrad.addColorStop(0.7, "#0F0D18");
      discGrad.addColorStop(1, "#262038");
      ctx.fillStyle = discGrad;
      ctx.beginPath();
      ctx.arc(0, 0, discR, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.strokeStyle = "rgba(255,255,255,0.16)";
    ctx.lineWidth = 1.5;
    for (const ratio of [0.55, 0.75, 0.92]) {
      ctx.beginPath();
      ctx.arc(0, 0, discR * ratio, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.fillStyle = "#110E18";
    ctx.beginPath();
    ctx.arc(0, 0, discR * 0.18, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.restore();

    const waveCenterY = H * 0.5;
    const barCount = 32;
    const waveTotalW = W - 140;
    const barGap = 8;
    const barW = (waveTotalW - barGap * (barCount - 1)) / barCount;
    const waveStartX = (W - waveTotalW) / 2;
    const maxBarH = H * 0.135;

    for (let i = 0; i < barCount; i++) {
      const norm = Math.abs(
        (i - (barCount - 1) / 2) / ((barCount - 1) / 2)
      );
      const envelope = Math.pow(Math.max(0.12, 1 - norm * 0.78), 1.25);
      const osc =
        0.5 +
        0.28 * Math.sin(t * 7.2 + i * 0.58) +
        0.22 * Math.cos(t * 11.4 - i * 0.92);
      const bh = Math.max(12, maxBarH * envelope * (0.28 + 0.72 * osc));
      const bx = waveStartX + i * (barW + barGap);
      ctx.fillStyle = norm < 0.45 ? accent : "rgba(255,255,255,0.72)";
      drawRoundedRect(ctx, bx, waveCenterY - bh / 2, barW, bh, barW / 2);
      ctx.fill();
    }

    ctx.save();
    ctx.globalAlpha = stageAlpha;
    const subCardX = 56;
    const subCardY = H * 0.61;
    const subCardW = W - 112;
    const subCardH = H * 0.31;

    ctx.fillStyle = "rgba(255,255,255,0.06)";
    ctx.strokeStyle = "rgba(255,255,255,0.14)";
    ctx.lineWidth = 1.5;
    drawRoundedRect(ctx, subCardX, subCardY, subCardW, subCardH, 28);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = "#FFFFFF";
    ctx.font = "800 40px 'PingFang SC', 'Microsoft YaHei', sans-serif";
    const hLines = wrapText(ctx, scene.headline, subCardW - 84).slice(0, 2);
    const hY = scene.subtitle?.trim()
      ? subCardY + 94
      : subCardY + subCardH * 0.52;
    hLines.forEach((ln, i) => {
      ctx.fillText(ln, W / 2, hY + i * 54 + (1 - enter) * 14);
    });

    if (scene.subtitle?.trim()) {
      ctx.fillStyle = "rgba(226,232,240,0.82)";
      ctx.font = "500 25px 'PingFang SC', 'Microsoft YaHei', sans-serif";
      wrapText(ctx, scene.subtitle, subCardW - 96)
        .slice(0, 3)
        .forEach((ln, i) => {
          ctx.fillText(ln, W / 2, hY + hLines.length * 54 + 26 + i * 38);
        });
    }

    ctx.restore();
  } else if (spec.templateId === "pixel-dialogue") {
    // ---- 模板 7：像素角色对话框 ----
    ctx.imageSmoothingEnabled = false;
    const skyBands = ["#090D22", "#0E1533", "#141E46", "#1C295A"];
    const bandH = Math.ceil((H * 0.64) / skyBands.length);
    skyBands.forEach((c, idx) => {
      ctx.fillStyle = c;
      ctx.fillRect(0, idx * bandH, W, bandH + 2);
    });

    const stars = [
      [96, 64, 6],
      [232, 112, 4],
      [384, 56, 6],
      [520, 128, 4],
      [672, 72, 8],
      [820, 104, 4],
      [968, 60, 6],
      [1128, 92, 6],
      [1184, 168, 4],
      [448, 176, 4],
    ];
    stars.forEach(([sx, sy, sz], i) => {
      const blink = Math.sin(t * 3.5 + i * 1.7) > -0.25 ? 0.9 : 0.25;
      ctx.fillStyle = i % 3 === 0 ? accent : "#FDE68A";
      ctx.globalAlpha = blink;
      ctx.fillRect(sx, sy, sz, sz);
    });
    ctx.globalAlpha = 1;

    const floorY = Math.round(H * 0.56);
    ctx.fillStyle = "#1E293B";
    ctx.fillRect(0, floorY, W, H - floorY);
    ctx.fillStyle = "#334155";
    ctx.fillRect(0, floorY, W, 8);
    ctx.fillStyle = "rgba(255,255,255,0.06)";
    for (let bx = 0; bx < W; bx += 64) {
      ctx.fillRect(bx, floorY + 16, 56, 16);
      ctx.fillRect(bx + 32, floorY + 40, 56, 16);
    }

    if (refImg) {
      const frameW = 300;
      const frameH = 196;
      const frameX = W - frameW - 88;
      const frameY = 128;
      ctx.fillStyle = "#FFFFFF";
      ctx.fillRect(frameX - 8, frameY - 8, frameW + 16, frameH + 16);
      ctx.fillStyle = "#0F172A";
      ctx.fillRect(frameX - 4, frameY - 4, frameW + 8, frameH + 8);
      ctx.save();
      ctx.beginPath();
      ctx.rect(frameX, frameY, frameW, frameH);
      ctx.clip();
      drawImageCover(ctx, refImg, frameX, frameY, frameW, frameH);
      ctx.restore();
    }

    const fullLine = [scene.headline, scene.subtitle]
      .filter((v) => v && v.trim())
      .join(" ");
    const chars = Array.from(fullLine);
    const typeDuration = Math.max(0.8, scene.durationSec * 0.68);
    const typeRatio = Math.min(1, localT / typeDuration);
    const visibleCount = Math.max(1, Math.floor(chars.length * typeRatio));
    const visibleText = chars.slice(0, visibleCount).join("");
    const isTyping = visibleCount < chars.length;

    const hopY = isTyping ? (Math.floor(t * 7) % 2 === 0 ? -8 : 0) : 0;
    const isBlinking = t % 3.1 > 2.94;
    const isMouthOpen = isTyping && Math.floor(t * 10) % 2 === 0;
    drawPixelCharacter(
      ctx,
      126,
      172 + hopY,
      14,
      accent,
      sceneIdx,
      isBlinking,
      isMouthOpen
    );

    const bubbleX = 338;
    const bubbleY = 186 + Math.round(Math.sin(t * 4) * 3);
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(bubbleX, bubbleY, 64, 40);
    ctx.fillStyle = "#0F1630";
    ctx.fillRect(bubbleX + 4, bubbleY + 4, 56, 32);
    ctx.fillStyle = accent;
    ctx.font = "900 20px ui-monospace, SFMono-Regular, monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(isTyping ? "..." : "!", bubbleX + 32, bubbleY + 21);

    ctx.save();
    ctx.globalAlpha = stageAlpha;
    const boxX = 64;
    const boxY = 442;
    const boxW = W - 128;
    const boxH = 216;

    ctx.fillStyle = "rgba(0,0,0,0.45)";
    ctx.fillRect(boxX + 10, boxY + 10, boxW, boxH);
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(boxX, boxY, boxW, boxH);
    ctx.fillStyle = "#0F1630";
    ctx.fillRect(boxX + 6, boxY + 6, boxW - 12, boxH - 12);
    ctx.strokeStyle = "rgba(255,255,255,0.22)";
    ctx.lineWidth = 2;
    ctx.strokeRect(boxX + 14, boxY + 14, boxW - 28, boxH - 28);

    const speaker = scene.kicker || (sceneIdx % 2 === 0 ? "小像素" : "助手");
    ctx.font = "800 22px 'PingFang SC', ui-monospace, monospace";
    const plateW = Math.max(136, ctx.measureText(speaker).width + 44);
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(boxX + 24, boxY - 28, plateW + 8, 48);
    ctx.fillStyle = accent;
    ctx.fillRect(boxX + 28, boxY - 24, plateW, 40);
    ctx.fillStyle = accentInk;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(speaker, boxX + 48, boxY - 4);

    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = "#F8FAFC";
    ctx.font = "700 34px 'PingFang SC', 'Microsoft YaHei', monospace";
    const dLines = wrapText(ctx, visibleText, boxW - 104).slice(0, 3);
    dLines.forEach((ln, i) => {
      ctx.fillText(ln, boxX + 44, boxY + 86 + i * 50);
    });

    if (!isTyping && Math.floor(t * 3) % 2 === 0) {
      ctx.fillStyle = accent;
      const cx = boxX + boxW - 52;
      const cy = boxY + boxH - 38;
      ctx.fillRect(cx - 10, cy - 8, 20, 5);
      ctx.fillRect(cx - 6, cy - 3, 12, 5);
      ctx.fillRect(cx - 2, cy + 2, 4, 5);
    }

    ctx.restore();
  } else {
    // ---- 模板 3：竖屏 9:16 口播高亮字幕 ----
    ctx.fillStyle = "#0F1115";
    ctx.fillRect(0, 0, W, H);

    if (refImg) {
      ctx.save();
      ctx.globalAlpha = 0.34;
      drawImageCover(ctx, refImg, 0, 0, W, H);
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

  if (showProgressBar) {
    ctx.fillStyle = "rgba(255,255,255,0.16)";
    ctx.fillRect(0, H - 6, W, 6);
    ctx.fillStyle = accent;
    ctx.fillRect(0, H - 6, W * Math.min(1, t / totalDur), 6);
  }

  if (showWatermark && spec.watermark) {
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
}
