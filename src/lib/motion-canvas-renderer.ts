import type { WorkbenchScene, WorkbenchSceneSpec } from "@/types/template";

const MAX_BG_CACHE = 16;
const MAX_WRAP_CACHE = 384;
const MAX_MEASURE_CACHE = 512;

const ctxCache = new WeakMap<HTMLCanvasElement, CanvasRenderingContext2D>();
const refImgCoverCache = new WeakMap<
  HTMLImageElement,
  Map<string, HTMLCanvasElement>
>();
const staticBgCache = new Map<string, HTMLCanvasElement>();
const contrastInkCache = new Map<string, string>();
const wrapTextCache = new Map<string, { lines: string[]; widths: number[] }>();
const textWidthCache = new Map<string, number>();
const metricFontCache = new Map<string, number>();
const parsedMetricCache = new Map<
  string,
  {
    prefix: string;
    target: number;
    suffix: string;
    hasComma: boolean;
    decimalPlaces: number;
  } | null
>();

const AUDIOGRAM_BAR_COUNT = 32;
const AUDIOGRAM_ENVELOPES = new Float32Array(AUDIOGRAM_BAR_COUNT);
const AUDIOGRAM_IS_ACCENT = new Uint8Array(AUDIOGRAM_BAR_COUNT);
for (let i = 0; i < AUDIOGRAM_BAR_COUNT; i++) {
  const norm = Math.abs(
    (i - (AUDIOGRAM_BAR_COUNT - 1) / 2) / ((AUDIOGRAM_BAR_COUNT - 1) / 2)
  );
  AUDIOGRAM_ENVELOPES[i] = Math.pow(Math.max(0.12, 1 - norm * 0.78), 1.25);
  AUDIOGRAM_IS_ACCENT[i] = norm < 0.45 ? 1 : 0;
}
const DISC_RING_RATIOS = [0.55, 0.75, 0.92] as const;
const PIXEL_SKY_BANDS = ["#090D22", "#0E1533", "#141E46", "#1C295A"] as const;
const PIXEL_STARS: ReadonlyArray<readonly [number, number, number]> = [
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

function setLru<K, V>(map: Map<K, V>, key: K, val: V, limit: number): V {
  if (map.has(key)) {
    map.delete(key);
  } else if (map.size >= limit) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
  map.set(key, val);
  return val;
}

function get2dContext(canvas: HTMLCanvasElement): CanvasRenderingContext2D | null {
  let ctx = ctxCache.get(canvas);
  if (!ctx) {
    const created = canvas.getContext("2d", { alpha: false });
    if (!created) return null;
    ctx = created;
    ctxCache.set(canvas, created);
  }
  return ctx;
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

/** 根据背景色相对亮度自动选择可读反色文字（带模块级缓存） */
function getContrastInk(hexColor: string): string {
  const cached = contrastInkCache.get(hexColor);
  if (cached) return cached;
  const clean = hexColor.replace("#", "").trim();
  const full =
    clean.length === 3
      ? `${clean[0]}${clean[0]}${clean[1]}${clean[1]}${clean[2]}${clean[2]}`
      : clean;
  if (full.length !== 6) return setLru(contrastInkCache, hexColor, "#FFFFFF", 64);
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) {
    return setLru(contrastInkCache, hexColor, "#FFFFFF", 64);
  }
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return setLru(contrastInkCache, hexColor, lum > 0.62 ? "#111111" : "#FFFFFF", 64);
}

function measureTextCached(ctx: CanvasRenderingContext2D, text: string): number {
  const key = `${ctx.font}|${text}`;
  const cached = textWidthCache.get(key);
  if (cached !== undefined) return cached;
  const w = ctx.measureText(text).width;
  return setLru(textWidthCache, key, w, MAX_MEASURE_CACHE);
}

function wrapTextCached(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): { lines: string[]; widths: number[] } {
  if (!text) return { lines: [], widths: [] };
  const qMaxW = Math.round(maxWidth);
  const key = `${ctx.font}|${qMaxW}|${text}`;
  const cached = wrapTextCache.get(key);
  if (cached) return cached;

  const chars = Array.from(text);
  const lines: string[] = [];
  const widths: number[] = [];
  let line = "";
  let lineW = 0;
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const test = line + ch;
    const testW = ctx.measureText(test).width;
    if (testW > maxWidth && line.length > 0) {
      lines.push(line);
      widths.push(lineW);
      line = ch;
      lineW = ctx.measureText(ch).width;
    } else {
      line = test;
      lineW = testW;
    }
  }
  if (line) {
    lines.push(line);
    widths.push(lineW);
  }
  return setLru(wrapTextCache, key, { lines, widths }, MAX_WRAP_CACHE);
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

/** 等比居中裁剪绘制（object-cover），自动按目标尺寸缓存离屏缩略位图避免每帧 4K 降采样 */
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

  const cw = Math.max(16, Math.round(w));
  const ch = Math.max(16, Math.round(h));
  if (typeof document !== "undefined" && (iw > cw * 1.4 || ih > ch * 1.4)) {
    let bySize = refImgCoverCache.get(img);
    if (!bySize) {
      bySize = new Map();
      refImgCoverCache.set(img, bySize);
    }
    const sizeKey = `${cw}x${ch}`;
    let cachedCanvas = bySize.get(sizeKey);
    if (!cachedCanvas) {
      const off = document.createElement("canvas");
      off.width = cw;
      off.height = ch;
      const octx = off.getContext("2d");
      if (octx) {
        const targetRatio = cw / ch;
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
        octx.imageSmoothingEnabled = true;
        octx.drawImage(img, sx, sy, sw, sh, 0, 0, cw, ch);
        cachedCanvas = setLru(bySize, sizeKey, off, 6);
      }
    }
    if (cachedCanvas) {
      ctx.drawImage(cachedCanvas, x, y, w, h);
      return;
    }
  }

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

/** 解析指标字符串实现 Count-Up 数字滚动增长（缓存正则解析与终值短路） */
function formatAnimatedMetric(raw: string, progress: number): string {
  const trimmed = (raw || "98%").trim();
  if (progress >= 0.999) return trimmed;
  let parsed = parsedMetricCache.get(trimmed);
  if (parsed === undefined) {
    const match = trimmed.match(/^([^\d-]*)(\d+(?:,\d{3})*(?:\.\d+)?)(.*)$/);
    if (!match) {
      parsed = null;
    } else {
      const [, prefix, numPart, suffix] = match;
      const target = parseFloat(numPart.replace(/,/g, ""));
      parsed = Number.isFinite(target)
        ? {
            prefix,
            target,
            suffix,
            hasComma: numPart.includes(","),
            decimalPlaces: numPart.includes(".") ? numPart.split(".")[1].length : 0,
          }
        : null;
    }
    setLru(parsedMetricCache, trimmed, parsed, 128);
  }
  if (!parsed) return trimmed;
  const current = parsed.target * progress;
  const formatted =
    parsed.decimalPlaces > 0
      ? current.toFixed(parsed.decimalPlaces)
      : Math.round(current).toString();
  const withComma = parsed.hasComma
    ? formatted.replace(/\B(?=(\d{3})+(?!\d))/g, ",")
    : formatted;
  return `${parsed.prefix}${withComma}${parsed.suffix}`;
}

export function formatMotionClock(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

/** 统一静态背景离屏缓存（覆盖 7 套模板纯静态渐变/光晕/点阵/网格/像素地板） */
function getStaticBgCanvas(
  key: string,
  W: number,
  H: number,
  painter: (octx: CanvasRenderingContext2D) => void
): HTMLCanvasElement {
  const cached = staticBgCache.get(key);
  if (cached) return cached;
  const off = document.createElement("canvas");
  off.width = W;
  off.height = H;
  const octx = off.getContext("2d");
  if (octx) painter(octx);
  return setLru(staticBgCache, key, off, MAX_BG_CACHE);
}

function getDotGridBg(W: number, H: number): HTMLCanvasElement {
  return getStaticBgCanvas(`popup-quote|${W}x${H}`, W, H, (octx) => {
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
  });
}

function getDataPulseBg(W: number, H: number, accent: string): HTMLCanvasElement {
  return getStaticBgCanvas(`data-pulse|${W}x${H}|${accent}`, W, H, (octx) => {
    const grad = octx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, "#0B0E14");
    grad.addColorStop(1, "#131926");
    octx.fillStyle = grad;
    octx.fillRect(0, 0, W, H);

    const rad = octx.createRadialGradient(
      W * 0.78,
      H * 0.24,
      12,
      W * 0.78,
      H * 0.24,
      360
    );
    rad.addColorStop(0, `${accent}40`);
    rad.addColorStop(1, "transparent");
    octx.fillStyle = rad;
    octx.fillRect(0, 0, W, H);
  });
}

function getSplitComparisonBg(
  W: number,
  H: number,
  accent: string
): HTMLCanvasElement {
  return getStaticBgCanvas(
    `split-comparison|${W}x${H}|${accent}`,
    W,
    H,
    (octx) => {
      const grad = octx.createLinearGradient(0, 0, W, H);
      grad.addColorStop(0, "#0A0E17");
      grad.addColorStop(1, "#121826");
      octx.fillStyle = grad;
      octx.fillRect(0, 0, W, H);

      const glow = octx.createRadialGradient(
        W * 0.78,
        H * 0.5,
        20,
        W * 0.78,
        H * 0.5,
        420
      );
      glow.addColorStop(0, `${accent}36`);
      glow.addColorStop(1, "transparent");
      octx.fillStyle = glow;
      octx.fillRect(0, 0, W, H);
    }
  );
}

function getStoryTimelineBg(
  W: number,
  H: number,
  accent: string
): HTMLCanvasElement {
  return getStaticBgCanvas(
    `story-timeline|${W}x${H}|${accent}`,
    W,
    H,
    (octx) => {
      octx.fillStyle = "#0D111A";
      octx.fillRect(0, 0, W, H);

      octx.strokeStyle = "rgba(255,255,255,0.035)";
      octx.lineWidth = 1;
      octx.beginPath();
      for (let gx = 80; gx < W; gx += 80) {
        octx.moveTo(gx, 0);
        octx.lineTo(gx, H);
      }
      for (let gy = 80; gy < H; gy += 80) {
        octx.moveTo(0, gy);
        octx.lineTo(W, gy);
      }
      octx.stroke();

      const topGlow = octx.createRadialGradient(W * 0.5, 120, 10, W * 0.5, 120, 480);
      topGlow.addColorStop(0, `${accent}2E`);
      topGlow.addColorStop(1, "transparent");
      octx.fillStyle = topGlow;
      octx.fillRect(0, 0, W, H);
    }
  );
}

function getAudiogramBaseBg(W: number, H: number): HTMLCanvasElement {
  return getStaticBgCanvas(`audiogram-base|${W}x${H}`, W, H, (octx) => {
    const grad = octx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, "#110E18");
    grad.addColorStop(1, "#1B1429");
    octx.fillStyle = grad;
    octx.fillRect(0, 0, W, H);
  });
}

function getAudiogramAuraOverlay(
  W: number,
  H: number,
  accent: string
): HTMLCanvasElement {
  return getStaticBgCanvas(
    `audiogram-aura|${W}x${H}|${accent}`,
    W,
    H,
    (octx) => {
      const aura = octx.createRadialGradient(
        W / 2,
        H * 0.3,
        20,
        W / 2,
        H * 0.3,
        W * 0.45
      );
      aura.addColorStop(0, `${accent}44`);
      aura.addColorStop(1, "transparent");
      octx.fillStyle = aura;
      octx.fillRect(0, 0, W, H);
    }
  );
}

function getAudiogramDiscTexture(
  discR: number,
  accent: string
): HTMLCanvasElement {
  const size = Math.ceil(discR * 2) + 4;
  return getStaticBgCanvas(`audiogram-disc|${size}|${accent}`, size, size, (octx) => {
    const c = size / 2;
    const discGrad = octx.createRadialGradient(c, c, 12, c, c, discR);
    discGrad.addColorStop(0, accent);
    discGrad.addColorStop(0.38, "#1E1A2E");
    discGrad.addColorStop(0.7, "#0F0D18");
    discGrad.addColorStop(1, "#262038");
    octx.fillStyle = discGrad;
    octx.beginPath();
    octx.arc(c, c, discR, 0, Math.PI * 2);
    octx.fill();
  });
}

function getPixelStaticBg(W: number, H: number): HTMLCanvasElement {
  return getStaticBgCanvas(`pixel-bg|${W}x${H}`, W, H, (octx) => {
    const bandH = Math.ceil((H * 0.64) / PIXEL_SKY_BANDS.length);
    for (let idx = 0; idx < PIXEL_SKY_BANDS.length; idx++) {
      octx.fillStyle = PIXEL_SKY_BANDS[idx];
      octx.fillRect(0, idx * bandH, W, bandH + 2);
    }
    const floorY = Math.round(H * 0.56);
    octx.fillStyle = "#1E293B";
    octx.fillRect(0, floorY, W, H - floorY);
    octx.fillStyle = "#334155";
    octx.fillRect(0, floorY, W, 8);
    octx.fillStyle = "rgba(255,255,255,0.06)";
    for (let bx = 0; bx < W; bx += 64) {
      octx.fillRect(bx, floorY + 16, 56, 16);
      octx.fillRect(bx + 32, floorY + 40, 56, 16);
    }
  });
}

function getTiktokOverlayBg(W: number, H: number): HTMLCanvasElement {
  return getStaticBgCanvas(`tiktok-overlay|${W}x${H}`, W, H, (octx) => {
    const vg = octx.createLinearGradient(0, 0, 0, H);
    vg.addColorStop(0, "rgba(15,17,21,0.62)");
    vg.addColorStop(0.5, "rgba(15,17,21,0.34)");
    vg.addColorStop(1, "rgba(15,17,21,0.92)");
    octx.fillStyle = vg;
    octx.fillRect(0, 0, W, H);
  });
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
  const ctx = get2dContext(canvas);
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
    ctx.strokeStyle = "rgba(17,17,17,0.07)";
    ctx.lineWidth = 2;
    drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 30);
    ctx.fill();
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
    const kickerW = Math.max(58, measureTextCached(ctx, kickerText) + 32);
    ctx.fillStyle = accent;
    drawRoundedRect(ctx, cardX + 56, cardY + 46, kickerW, 36, 10);
    ctx.fill();
    ctx.fillStyle = accentInk;
    ctx.textBaseline = "middle";
    ctx.fillText(kickerText, cardX + 72, cardY + 64);

    ctx.textBaseline = "alphabetic";
    ctx.font = "800 50px 'PingFang SC', 'Microsoft YaHei', sans-serif";
    const hWrapped = wrapTextCached(ctx, scene.headline, textMaxW);
    const hCount = Math.min(2, hWrapped.lines.length);
    const hasSub = Boolean(scene.subtitle?.trim());
    const titleBaseY = hasSub ? cardY + 178 : cardY + cardH * 0.5;
    for (let i = 0; i < hCount; i++) {
      const ln = hWrapped.lines[i];
      const ly = titleBaseY + i * 70;
      const lw = hWrapped.widths[i];
      ctx.save();
      ctx.globalAlpha = stageAlpha * 0.22;
      ctx.fillStyle = accent;
      drawRoundedRect(ctx, cardX + 52, ly - 14, lw * enter + 8, 20, 6);
      ctx.fill();
      ctx.restore();
      ctx.fillStyle = "#111111";
      ctx.fillText(ln, cardX + 56, ly);
    }

    if (hasSub) {
      ctx.fillStyle = "#52525B";
      ctx.font = "500 26px 'PingFang SC', 'Microsoft YaHei', sans-serif";
      const subWrapped = wrapTextCached(ctx, scene.subtitle, textMaxW);
      const subCount = Math.min(3, subWrapped.lines.length);
      const subBaseY = titleBaseY + hCount * 70 + 26;
      for (let i = 0; i < subCount; i++) {
        ctx.fillText(subWrapped.lines[i], cardX + 56, subBaseY + i * 40);
      }
    }

    for (let idx = 0; idx < spec.scenes.length; idx++) {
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
    }

    ctx.restore();
  } else if (spec.templateId === "data-pulse") {
    // ---- 模板 2：科技风数据增长卡片 ----
    ctx.drawImage(getDataPulseBg(W, H, accent), 0, 0);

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
    const hWrapped = wrapTextCached(ctx, scene.headline, leftW);
    const hCount = Math.min(2, hWrapped.lines.length);
    for (let i = 0; i < hCount; i++) {
      ctx.fillText(hWrapped.lines[i], leftX, 210 + i * 68 + (1 - enter) * 18);
    }

    if (scene.subtitle?.trim()) {
      ctx.fillStyle = "#94A3B8";
      ctx.font = "500 25px 'PingFang SC', 'Microsoft YaHei', sans-serif";
      const subWrapped = wrapTextCached(ctx, scene.subtitle, leftW);
      const subCount = Math.min(3, subWrapped.lines.length);
      for (let i = 0; i < subCount; i++) {
        ctx.fillText(
          subWrapped.lines[i],
          leftX,
          210 + hCount * 68 + 34 + i * 38
        );
      }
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

    const finalMetric = (scene.metricValue || "98%").trim();
    const animatedMetric = formatAnimatedMetric(
      finalMetric,
      easeOutCubic(Math.min(1, localT / 0.72))
    );
    const metricMaxW = panelW - 64;
    const metricSizeKey = `${Math.round(metricMaxW)}|${finalMetric}`;
    let metricFontSize = metricFontCache.get(metricSizeKey);
    if (metricFontSize === undefined) {
      metricFontSize = 66;
      ctx.font = `800 ${metricFontSize}px ui-monospace, SFMono-Regular, monospace`;
      while (
        ctx.measureText(finalMetric).width > metricMaxW &&
        metricFontSize > 30
      ) {
        metricFontSize -= 4;
        ctx.font = `800 ${metricFontSize}px ui-monospace, SFMono-Regular, monospace`;
      }
      setLru(metricFontCache, metricSizeKey, metricFontSize, 128);
    }
    ctx.font = `800 ${metricFontSize}px ui-monospace, SFMono-Regular, monospace`;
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

    for (let i = 0; i < spec.scenes.length; i++) {
      const s = spec.scenes[i];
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
    }

    ctx.restore();
  } else if (spec.templateId === "split-comparison") {
    // ---- 模板 4：双栏对比卡片 ----
    ctx.drawImage(getSplitComparisonBg(W, H, accent), 0, 0);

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
    const kw = Math.max(92, measureTextCached(ctx, kickerText) + 38);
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
    const lWrapped = wrapTextCached(ctx, leftBody, cardW - 76);
    const lCount = Math.min(4, lWrapped.lines.length);
    const lStartY = cardY + cardH * 0.44 - ((lCount - 1) * 52) / 2;
    for (let i = 0; i < lCount; i++) {
      ctx.fillText(lWrapped.lines[i], leftX + 38, lStartY + i * 54);
    }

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
      measureTextCached(ctx, rightLabelText) + 28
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
    const rWrapped = wrapTextCached(ctx, rightBody, cardW - 76);
    const rCount = Math.min(4, rWrapped.lines.length);
    const rStartY = cardY + cardH * 0.46 - ((rCount - 1) * 56) / 2;
    for (let i = 0; i < rCount; i++) {
      ctx.fillText(rWrapped.lines[i], rightX + 38, rStartY + i * 58);
    }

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
    for (let idx = 0; idx < spec.scenes.length; idx++) {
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
    }

    ctx.restore();
  } else if (spec.templateId === "story-timeline") {
    // ---- 模板 5：演进节点时间轴 ----
    ctx.drawImage(getStoryTimelineBg(W, H, accent), 0, 0);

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

    for (let i = 0; i < spec.scenes.length; i++) {
      const s = spec.scenes[i];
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
    }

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
    const tagW = Math.max(88, measureTextCached(ctx, tagText) + 34);
    ctx.fillStyle = accent;
    drawRoundedRect(ctx, cardX + 68, cardY + 52, tagW, 38, 12);
    ctx.fill();
    ctx.fillStyle = accentInk;
    ctx.textBaseline = "middle";
    ctx.fillText(tagText, cardX + 85, cardY + 71);

    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = "#F8FAFC";
    ctx.font = "800 46px 'PingFang SC', 'Microsoft YaHei', sans-serif";
    const hWrapped = wrapTextCached(ctx, scene.headline, textMaxW);
    const hCount = Math.min(2, hWrapped.lines.length);
    const hBaseY = cardY + 178;
    for (let i = 0; i < hCount; i++) {
      ctx.fillText(
        hWrapped.lines[i],
        cardX + 68,
        hBaseY + i * 64 + (1 - enter) * 14
      );
    }

    if (scene.subtitle?.trim()) {
      ctx.fillStyle = "#94A3B8";
      ctx.font = "500 26px 'PingFang SC', 'Microsoft YaHei', sans-serif";
      const subWrapped = wrapTextCached(ctx, scene.subtitle, textMaxW);
      const subCount = Math.min(3, subWrapped.lines.length);
      for (let i = 0; i < subCount; i++) {
        ctx.fillText(
          subWrapped.lines[i],
          cardX + 68,
          hBaseY + hCount * 64 + 34 + i * 40
        );
      }
    }

    ctx.restore();
  } else if (spec.templateId === "audiogram-wave") {
    // ---- 模板 6：播客声波字幕卡 ----
    ctx.drawImage(getAudiogramBaseBg(W, H), 0, 0);

    if (refImg) {
      ctx.save();
      ctx.globalAlpha = 0.16;
      drawImageCover(ctx, refImg, 0, 0, W, H);
      ctx.restore();
    }

    ctx.drawImage(getAudiogramAuraOverlay(W, H, accent), 0, 0);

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
      const discTex = getAudiogramDiscTexture(discR, accent);
      ctx.drawImage(discTex, -discTex.width / 2, -discTex.height / 2);
    }

    ctx.strokeStyle = "rgba(255,255,255,0.16)";
    ctx.lineWidth = 1.5;
    for (let i = 0; i < DISC_RING_RATIOS.length; i++) {
      ctx.beginPath();
      ctx.arc(0, 0, discR * DISC_RING_RATIOS[i], 0, Math.PI * 2);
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

    // 声波条按颜色合批为 2 次 fill（32 draw calls -> 2）
    const waveCenterY = H * 0.5;
    const waveTotalW = W - 140;
    const barGap = 8;
    const barW =
      (waveTotalW - barGap * (AUDIOGRAM_BAR_COUNT - 1)) / AUDIOGRAM_BAR_COUNT;
    const waveStartX = (W - waveTotalW) / 2;
    const maxBarH = H * 0.135;
    const barRadius = barW / 2;

    for (let pass = 0; pass < 2; pass++) {
      ctx.fillStyle = pass === 0 ? accent : "rgba(255,255,255,0.72)";
      ctx.beginPath();
      for (let i = 0; i < AUDIOGRAM_BAR_COUNT; i++) {
        if ((AUDIOGRAM_IS_ACCENT[i] === 1) !== (pass === 0)) continue;
        const osc =
          0.5 +
          0.28 * Math.sin(t * 7.2 + i * 0.58) +
          0.22 * Math.cos(t * 11.4 - i * 0.92);
        const bh = Math.max(
          12,
          maxBarH * AUDIOGRAM_ENVELOPES[i] * (0.28 + 0.72 * osc)
        );
        const bx = waveStartX + i * (barW + barGap);
        ctx.roundRect(
          bx,
          waveCenterY - bh / 2,
          barW,
          bh,
          Math.min(barRadius, bh / 2)
        );
      }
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
    const hWrapped = wrapTextCached(ctx, scene.headline, subCardW - 84);
    const hCount = Math.min(2, hWrapped.lines.length);
    const hY = scene.subtitle?.trim()
      ? subCardY + 94
      : subCardY + subCardH * 0.52;
    for (let i = 0; i < hCount; i++) {
      ctx.fillText(hWrapped.lines[i], W / 2, hY + i * 54 + (1 - enter) * 14);
    }

    if (scene.subtitle?.trim()) {
      ctx.fillStyle = "rgba(226,232,240,0.82)";
      ctx.font = "500 25px 'PingFang SC', 'Microsoft YaHei', sans-serif";
      const subWrapped = wrapTextCached(ctx, scene.subtitle, subCardW - 96);
      const subCount = Math.min(3, subWrapped.lines.length);
      for (let i = 0; i < subCount; i++) {
        ctx.fillText(
          subWrapped.lines[i],
          W / 2,
          hY + hCount * 54 + 26 + i * 38
        );
      }
    }

    ctx.restore();
  } else if (spec.templateId === "pixel-dialogue") {
    // ---- 模板 7：像素角色对话框 ----
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(getPixelStaticBg(W, H), 0, 0);

    for (let i = 0; i < PIXEL_STARS.length; i++) {
      const [sx, sy, sz] = PIXEL_STARS[i];
      const blink = Math.sin(t * 3.5 + i * 1.7) > -0.25 ? 0.9 : 0.25;
      ctx.fillStyle = i % 3 === 0 ? accent : "#FDE68A";
      ctx.globalAlpha = blink;
      ctx.fillRect(sx, sy, sz, sz);
    }
    ctx.globalAlpha = 1;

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

    const fullLine = scene.subtitle?.trim()
      ? scene.headline?.trim()
        ? `${scene.headline} ${scene.subtitle}`
        : scene.subtitle
      : scene.headline || "";

    const boxX = 64;
    const boxY = 442;
    const boxW = W - 128;
    const boxH = 216;

    // 对完整文本预换行并缓存，逐帧仅按 visibleCount 切片绘制（零每帧排版 + 无跳行）
    ctx.font = "700 34px 'PingFang SC', 'Microsoft YaHei', monospace";
    const fullWrapped = wrapTextCached(ctx, fullLine, boxW - 104);
    const maxDialogLines = Math.min(3, fullWrapped.lines.length);
    let totalChars = 0;
    for (let i = 0; i < maxDialogLines; i++) {
      totalChars += fullWrapped.lines[i].length;
    }
    const typeDuration = Math.max(0.8, scene.durationSec * 0.68);
    const typeRatio = Math.min(1, localT / typeDuration);
    const visibleCount = Math.max(1, Math.floor(totalChars * typeRatio));
    const isTyping = visibleCount < totalChars;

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
    const plateW = Math.max(136, measureTextCached(ctx, speaker) + 44);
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
    let remain = visibleCount;
    for (let i = 0; i < maxDialogLines && remain > 0; i++) {
      const fullLn = fullWrapped.lines[i];
      const slice =
        remain >= fullLn.length ? fullLn : fullLn.slice(0, remain);
      ctx.fillText(slice, boxX + 44, boxY + 86 + i * 50);
      remain -= fullLn.length;
    }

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

    ctx.drawImage(getTiktokOverlayBg(W, H), 0, 0);

    ctx.save();
    ctx.globalAlpha = stageAlpha;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    const kickerText = scene.kicker || String(sceneIdx + 1).padStart(2, "0");
    ctx.font = "700 20px ui-monospace, SFMono-Regular, monospace";
    const kw = Math.max(96, measureTextCached(ctx, kickerText) + 44);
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
    const hWrapped = wrapTextCached(ctx, scene.headline, W - 128);
    const hCount = Math.min(3, hWrapped.lines.length);
    const lineStep = 94;
    for (let i = 0; i < hCount; i++) {
      const ln = hWrapped.lines[i];
      const cy = (i - (hCount - 1) / 2) * lineStep;
      if (i === 0) {
        const lw = hWrapped.widths[0];
        ctx.fillStyle = accent;
        drawRoundedRect(ctx, -lw / 2 - 22, cy - 42, lw + 44, 84, 18);
        ctx.fill();
        ctx.fillStyle = accentInk;
      } else {
        ctx.fillStyle = "#FFFFFF";
      }
      ctx.fillText(ln, 0, cy);
    }
    ctx.restore();

    if (scene.subtitle?.trim()) {
      ctx.font = "600 30px 'PingFang SC', 'Microsoft YaHei', sans-serif";
      const subWrapped = wrapTextCached(ctx, scene.subtitle, W - 140);
      const subCount = Math.min(3, subWrapped.lines.length);
      const boxH = subCount * 46 + 34;
      const boxY = H * 0.72;
      ctx.fillStyle = "rgba(15, 17, 21, 0.56)";
      drawRoundedRect(ctx, 48, boxY, W - 96, boxH, 20);
      ctx.fill();
      ctx.fillStyle = "rgba(255,255,255,0.92)";
      for (let i = 0; i < subCount; i++) {
        ctx.fillText(subWrapped.lines[i], W / 2, boxY + 40 + i * 46);
      }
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
