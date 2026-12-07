import type { DirectorFilmSpec, DirectorShotSpec } from "@/types/template";

/**
 * 确定性辅助工具源码（含电影级字幕叠层 drawCinemaCaption，双端共享）
 */
const DETERMINISTIC_HELPERS_JS = `
const HELPERS = {
  clamp(v, min, max) {
    return Math.max(min, Math.min(max, v));
  },
  lerp(a, b, t) {
    return a + (b - a) * t;
  },
  rand(seed) {
    const x = Math.sin(Number(seed || 1) * 12.9898 + 78.233) * 43758.5453;
    return x - Math.floor(x);
  },
  easeOutCubic(t) {
    const c = Math.max(0, Math.min(1, t));
    return 1 - Math.pow(1 - c, 3);
  },
  easeOutExpo(t) {
    const c = Math.max(0, Math.min(1, t));
    return c === 1 ? 1 : 1 - Math.pow(2, -10 * c);
  },
  easeOutBack(t) {
    const c = Math.max(0, Math.min(1, t));
    const c1 = 1.4;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(c - 1, 3) + c1 * Math.pow(c - 1, 2);
  },
  easeInOutQuad(t) {
    const c = Math.max(0, Math.min(1, t));
    return c < 0.5 ? 2 * c * c : 1 - Math.pow(-2 * c + 2, 2) / 2;
  },
  hexToRgba(hex, alpha) {
    const clean = String(hex || "#38BDF8").replace("#", "").trim();
    const full = clean.length === 3
      ? clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2]
      : clean;
    if (full.length !== 6) return "rgba(56,189,248," + alpha + ")";
    const r = parseInt(full.slice(0, 2), 16) || 56;
    const g = parseInt(full.slice(2, 4), 16) || 189;
    const b = parseInt(full.slice(4, 6), 16) || 248;
    return "rgba(" + r + "," + g + "," + b + "," + alpha + ")";
  },
  roundRect(ctx, x, y, w, h, r) {
    const rad = Math.max(0, Math.min(r || 0, w / 2, h / 2));
    ctx.beginPath();
    if (typeof ctx.roundRect === "function") {
      ctx.roundRect(x, y, w, h, rad);
    } else {
      ctx.moveTo(x + rad, y);
      ctx.lineTo(x + w - rad, y);
      ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
      ctx.lineTo(x + w, y + h - rad);
      ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
      ctx.lineTo(x + rad, y + h);
      ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
      ctx.lineTo(x, y + rad);
      ctx.quadraticCurveTo(x, y, x + rad, y);
    }
    ctx.closePath();
  },
  wrapText(ctx, text, maxWidth) {
    const str = String(text || "");
    if (!str) return [];
    const chars = Array.from(str);
    const lines = [];
    let cur = "";
    for (let i = 0; i < chars.length; i++) {
      const ch = chars[i];
      if (ch === "\\n") {
        lines.push(cur);
        cur = "";
        continue;
      }
      const next = cur + ch;
      if (ctx.measureText(next).width > maxWidth && cur.length > 0) {
        lines.push(cur);
        cur = ch;
      } else {
        cur = next;
      }
    }
    if (cur) lines.push(cur);
    return lines;
  },
  /**
   * 电影级 3D 画面极简字幕叠层（85% 留给 3D 空间与运镜，彻底告别 PPT 大卡片）
   */
  drawCinemaCaption(ctx, opts) {
    if (!ctx) return;
    const W = ctx.canvas.width;
    const H = ctx.canvas.height;
    const t = Number(opts.t || 0);
    const dur = Math.max(0.2, Number(opts.duration || 3));
    const accent = String(opts.accent || "#38BDF8");
    const light = Boolean(opts.light);
    const enter = this.easeOutCubic(this.clamp(t * 2.4, 0, 1));
    const exit = this.clamp((dur - t) * 4.0, 0, 1);
    const alpha = enter * exit;
    const barH = opts.letterbox ? Math.round(H * 0.065) : 0;

    ctx.save();
    // 1. 电影光学暗角与底部自然梯度压暗（无边框，不破坏 3D 沉浸感）
    const grad = ctx.createLinearGradient(0, H * 0.56, 0, H);
    if (light) {
      grad.addColorStop(0, "rgba(246,241,231,0)");
      grad.addColorStop(1, "rgba(246,241,231,0.72)");
    } else {
      grad.addColorStop(0, "rgba(2,6,23,0)");
      grad.addColorStop(1, "rgba(2,6,23,0.76)");
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, H * 0.56, W, H * 0.44);

    // 可选 2.39:1 宽银幕遮幅黑边
    if (barH > 0) {
      ctx.fillStyle = "#02040A";
      ctx.fillRect(0, 0, W, barH);
      ctx.fillRect(0, H - barH, W, barH);
    }

    // 2. 左上角极细摄影机遥测角标
    const padX = Math.round(W * 0.055);
    const topY = barH + Math.round(H * 0.036);
    if (opts.kicker) {
      ctx.globalAlpha = 0.82 * enter;
      ctx.font = "600 " + Math.max(12, Math.round(Math.min(W, H) * 0.02)) + 'px "JetBrains Mono", monospace';
      ctx.fillStyle = accent;
      ctx.textBaseline = "top";
      ctx.fillText(String(opts.kicker), padX, topY);
    }

    // 3. 底部悬浮电影片名与单行精炼字幕（不画任何 PPT 方框）
    const bottomBase = H - barH - Math.round(H * 0.055);
    const subSize = Math.max(15, Math.round(Math.min(W, H) * 0.028));
    const headSize = Math.max(24, Math.round(Math.min(W, H) * 0.054));
    const inkMain = light ? "#18181B" : "#F8FAFC";
    const inkSub = light ? "rgba(24,24,27,0.82)" : "rgba(226,232,240,0.86)";

    ctx.globalAlpha = alpha;
    ctx.textAlign = opts.align === "center" ? "center" : "left";
    const anchorX = opts.align === "center" ? W / 2 : padX;
    const maxW = opts.align === "center" ? W * 0.82 : W * 0.72;

    let curY = bottomBase;
    const subText = String(opts.subtitle || "").trim();
    if (subText) {
      ctx.font = "500 " + subSize + 'px "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';
      const subLines = this.wrapText(ctx, subText, maxW).slice(0, 2);
      ctx.fillStyle = inkSub;
      ctx.textBaseline = "bottom";
      for (let i = subLines.length - 1; i >= 0; i--) {
        ctx.fillText(subLines[i], anchorX, curY + (1 - enter) * 14);
        curY -= subSize * 1.38;
      }
      curY -= Math.round(subSize * 0.35);
    }

    const headText = String(opts.headline || "").trim();
    if (headText) {
      ctx.font = "800 " + headSize + 'px "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';
      const headLines = this.wrapText(ctx, headText, maxW).slice(0, 2);
      ctx.fillStyle = inkMain;
      ctx.textBaseline = "bottom";
      for (let i = headLines.length - 1; i >= 0; i--) {
        ctx.fillText(headLines[i], anchorX, curY + (1 - enter) * 18);
        curY -= headSize * 1.18;
      }
      // 极细强调光线标
      const lineW = Math.min(88, W * 0.08) * enter;
      ctx.fillStyle = accent;
      ctx.fillRect(
        opts.align === "center" ? W / 2 - lineW / 2 : anchorX,
        curY - 6,
        lineW,
        3
      );
    }

    ctx.restore();
  }
};
`;

/**
 * 构建严格隔离的 3D WebGL + 2D 双层合成沙箱 iframe srcdoc
 * - threeSource 由主控从本地 /vendor/three.min.js 读取后离线内联，保持沙箱 connect-src 'none' 零外联安全
 */
export function buildSandboxIframeSrcDoc(threeSource: string): string {
  const safeThree = (threeSource || "").replace(/<\/script/gi, "<\\/script");
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'; style-src 'unsafe-inline'; img-src data: blob:; connect-src 'none';" />
<style>
  html, body {
    margin: 0;
    padding: 0;
    width: 100%;
    height: 100%;
    overflow: hidden;
    background: #040711;
    position: relative;
  }
  canvas.layer {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    display: block;
    object-fit: contain;
  }
  #gl-stage { z-index: 1; }
  #hud-stage { z-index: 2; pointer-events: none; }
</style>
</head>
<body>
<canvas id="gl-stage" class="layer" width="1280" height="720"></canvas>
<canvas id="hud-stage" class="layer" width="1280" height="720"></canvas>
<script>${safeThree}</script>
<script>
(function() {
  "use strict";
  try {
    Object.defineProperty(window, "fetch", { value: undefined, configurable: false });
    Object.defineProperty(window, "XMLHttpRequest", { value: undefined, configurable: false });
    Object.defineProperty(window, "WebSocket", { value: undefined, configurable: false });
    Object.defineProperty(window, "EventSource", { value: undefined, configurable: false });
  } catch (e) {}

  ${DETERMINISTIC_HELPERS_JS}

  const glCanvas = document.getElementById("gl-stage");
  const hudCanvas = document.getElementById("hud-stage");
  const hudCtx = hudCanvas.getContext("2d", { alpha: true });

  const exportCanvas = document.createElement("canvas");
  const exportCtx = exportCanvas.getContext("2d", { alpha: false });

  let sharedRenderer = null;
  function getRenderer(w, h) {
    if (!window.THREE) {
      throw new Error("Three.js 3D 引擎未加载");
    }
    if (!sharedRenderer) {
      sharedRenderer = new window.THREE.WebGLRenderer({
        canvas: glCanvas,
        antialias: true,
        alpha: false,
        preserveDrawingBuffer: true,
        powerPreference: "high-performance",
      });
      sharedRenderer.shadowMap.enabled = true;
      sharedRenderer.shadowMap.type = window.THREE.PCFSoftShadowMap;
      sharedRenderer.toneMapping = window.THREE.ACESFilmicToneMapping;
      sharedRenderer.toneMappingExposure = 1.18;
      sharedRenderer.outputColorSpace = window.THREE.SRGBColorSpace;
    }
    if (glCanvas.width !== w || glCanvas.height !== h) {
      sharedRenderer.setPixelRatio(1);
      sharedRenderer.setSize(w, h, false);
    }
    return sharedRenderer;
  }

  function disposeState(entry) {
    try {
      const scene = entry && entry.state && entry.state.scene;
      if (scene && typeof scene.traverse === "function") {
        scene.traverse(function(obj) {
          if (obj.geometry && typeof obj.geometry.dispose === "function") {
            obj.geometry.dispose();
          }
          if (obj.material) {
            const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
            for (let i = 0; i < mats.length; i++) {
              const m = mats[i];
              if (m && typeof m.dispose === "function") m.dispose();
            }
          }
        });
      }
    } catch (e) {}
  }

  const shotCache = new Map();

  function getCompiledShot(shotKey, code, w, h) {
    let entry = shotCache.get(shotKey);
    if (!entry) {
      window.film = null;
      const runner = new Function("window", "THREE", "helpers", code + "\\nreturn window.film;");
      const filmObj = runner(window, window.THREE, HELPERS);
      if (!filmObj || typeof filmObj.frame !== "function") {
        throw new Error("镜头代码未导出有效的 window.film.frame() 函数");
      }
      const mode = filmObj.mode === "three" || typeof filmObj.init === "function" ? "three" : "2d";
      let state = null;
      if (mode === "three") {
        const renderer = getRenderer(w, h);
        state = typeof filmObj.init === "function"
          ? filmObj.init(window.THREE, renderer, w, h, HELPERS)
          : { scene: new window.THREE.Scene(), camera: new window.THREE.PerspectiveCamera(45, w / h, 0.1, 200) };
        if (state && !state.renderer) state.renderer = renderer;
      }
      if (shotCache.size >= 8) {
        const oldestKey = shotCache.keys().next().value;
        if (oldestKey !== undefined) {
          disposeState(shotCache.get(oldestKey));
          shotCache.delete(oldestKey);
        }
      }
      entry = { filmObj, mode, state };
      shotCache.set(shotKey, entry);
    }

    // 尺寸变化时同步更新 3D 相机宽高比
    if (entry.mode === "three") {
      const renderer = getRenderer(w, h);
      if (entry.state) {
        entry.state.renderer = renderer;
        const cam = entry.state.camera;
        if (cam && cam.isPerspectiveCamera && Math.abs(cam.aspect - w / h) > 0.001) {
          cam.aspect = w / h;
          cam.updateProjectionMatrix();
        } else if (cam && cam.isOrthographicCamera && entry.state.orthoSize) {
          const aspect = w / h;
          const s = entry.state.orthoSize;
          cam.left = -s * aspect;
          cam.right = s * aspect;
          cam.top = s;
          cam.bottom = -s;
          cam.updateProjectionMatrix();
        }
      }
    }
    return entry;
  }

  function drawWatermark(ctx, w, h) {
    ctx.save();
    ctx.font = "600 " + Math.max(13, Math.round(Math.min(w, h) * 0.019)) + "px system-ui, sans-serif";
    ctx.fillStyle = "rgba(255,255,255,0.42)";
    ctx.textAlign = "right";
    ctx.textBaseline = "bottom";
    ctx.fillText("MotionCopy 3D Director", w - 20, h - 14);
    ctx.restore();
  }

  window.addEventListener("message", async function(ev) {
    const msg = ev.data;
    if (!msg || typeof msg !== "object") return;

    if (msg.type === "RENDER_FRAME") {
      const {
        requestId,
        shotKey,
        code,
        width,
        height,
        t,
        duration,
        props,
        showWatermark,
        transferBitmap,
      } = msg;

      try {
        const w = Math.max(16, Number(width) || 1280);
        const h = Math.max(16, Number(height) || 720);
        if (hudCanvas.width !== w || hudCanvas.height !== h) {
          hudCanvas.width = w;
          hudCanvas.height = h;
        }

        const entry = getCompiledShot(shotKey, String(code || ""), w, h);

        hudCtx.save();
        hudCtx.setTransform(1, 0, 0, 1, 0, 0);
        hudCtx.globalAlpha = 1;
        hudCtx.globalCompositeOperation = "source-over";
        hudCtx.textAlign = "left";
        hudCtx.textBaseline = "alphabetic";
        hudCtx.clearRect(0, 0, w, h);

        if (entry.mode === "three") {
          glCanvas.style.display = "block";
          entry.filmObj.frame(
            entry.state,
            Number(t) || 0,
            Math.max(0.1, Number(duration) || 3),
            props || {},
            HELPERS,
            hudCtx
          );
          if (entry.state && entry.state.renderer && entry.state.scene && entry.state.camera) {
            entry.state.renderer.render(entry.state.scene, entry.state.camera);
          }
        } else {
          glCanvas.style.display = "none";
          entry.filmObj.frame(
            hudCtx,
            Number(t) || 0,
            Math.max(0.1, Number(duration) || 3),
            props || {},
            HELPERS
          );
        }

        hudCtx.restore();
        if (showWatermark) {
          drawWatermark(hudCtx, w, h);
        }

        if (transferBitmap && typeof createImageBitmap === "function") {
          if (exportCanvas.width !== w || exportCanvas.height !== h) {
            exportCanvas.width = w;
            exportCanvas.height = h;
          }
          exportCtx.clearRect(0, 0, w, h);
          if (entry.mode === "three") {
            exportCtx.drawImage(glCanvas, 0, 0, w, h);
          }
          exportCtx.drawImage(hudCanvas, 0, 0, w, h);
          const bmp = await createImageBitmap(exportCanvas);
          window.parent.postMessage({ type: "FRAME_DONE", requestId, bitmap: bmp }, "*", [bmp]);
        } else {
          window.parent.postMessage({ type: "FRAME_DONE", requestId }, "*");
        }
      } catch (err) {
        window.parent.postMessage({
          type: "SHOT_ERROR",
          requestId,
          shotKey,
          message: err && err.message ? String(err.message) : String(err),
        }, "*");
      }
    }
  });

  window.parent.postMessage({ type: "SANDBOX_BOOTED", hasThree: Boolean(window.THREE) }, "*");
})();
</script>
</body>
</html>`;
}

/** 合并单镜默认 slots 与用户人工微调隔离层 overrides */
export function resolveShotProps(shot: DirectorShotSpec): Record<string, string | number | boolean> {
  const merged: Record<string, string | number | boolean> = {};
  const slots = shot.slots || {};
  for (const [k, def] of Object.entries(slots)) {
    if (def && "default" in def) {
      merged[k] = def.default;
    }
  }
  const overrides = shot.overrides || {};
  for (const [k, val] of Object.entries(overrides)) {
    if (val !== undefined && val !== null) {
      merged[k] = val;
    }
  }
  return merged;
}

/** 定位全局时间轴 t(秒) 对应的镜头索引与镜内局部时间 */
export function locateDirectorShot(
  spec: DirectorFilmSpec,
  t: number
): { shot: DirectorShotSpec | null; index: number; localTime: number } {
  const shots = spec.shots || [];
  if (shots.length === 0) return { shot: null, index: -1, localTime: 0 };
  const clamped = Math.max(0, t);
  for (let i = 0; i < shots.length; i++) {
    const s = shots[i];
    const start = Number(s.startSec) || 0;
    const dur = Math.max(0.2, Number(s.durationSec) || 3);
    if (clamped < start + dur || i === shots.length - 1) {
      return {
        shot: s,
        index: i,
        localTime: Math.max(0, Math.min(dur, clamped - start)),
      };
    }
  }
  const last = shots[shots.length - 1];
  return { shot: last, index: shots.length - 1, localTime: Math.max(0, last.durationSec) };
}

/** 根据导演分镜生成标准 SRT 字幕文本 */
export function buildDirectorSrt(spec: DirectorFilmSpec): string {
  const fmt = (sec: number) => {
    const msTotal = Math.max(0, Math.round(sec * 1000));
    const h = Math.floor(msTotal / 3_600_000);
    const m = Math.floor((msTotal % 3_600_000) / 60_000);
    const s = Math.floor((msTotal % 60_000) / 1000);
    const ms = msTotal % 1000;
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")},${String(ms).padStart(3, "0")}`;
  };
  return (
    spec.shots
      .map((shot, i) => {
        const props = resolveShotProps(shot);
        const start = fmt(shot.startSec);
        const end = fmt(shot.startSec + Math.max(0.2, shot.durationSec));
        const head = String(props.headline || shot.title || "").trim();
        const sub = String(props.subtitle || shot.narrationText || "").trim();
        const text = [head, sub].filter(Boolean).join("\n");
        return `${i + 1}\n${start} --> ${end}\n${text}`;
      })
      .join("\n\n") + "\n"
  );
}

/**
 * 一键打包导出独立可离线运行的 3D + 2D 标准 film.html（支持双击离线 60fps 播放与 Playwright 4K60 录制）
 */
export function buildStandaloneFilmHtml(spec: DirectorFilmSpec, threeSource = ""): string {
  const safeTitle = (spec.globalTitle || "MotionCopy 3D Film").replace(/</g, "&lt;");
  const safeThree = threeSource.replace(/<\/script/gi, "<\\/script");
  const payloadJson = JSON.stringify({
    globalTitle: spec.globalTitle,
    width: spec.width,
    height: spec.height,
    fps: spec.fps || 30,
    totalDurationSec: spec.totalDurationSec,
    shots: spec.shots.map((s) => ({
      id: s.id,
      title: s.title,
      startSec: s.startSec,
      durationSec: s.durationSec,
      code: s.code,
      props: resolveShotProps(s),
    })),
  }).replace(/<\/script/gi, "<\\/script");

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=${spec.width}, height=${spec.height}, initial-scale=1" />
<title>${safeTitle} · MotionCopy 3D Film</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; background: #040711; color: #F4F4F5; font-family: system-ui, -apple-system, sans-serif; display: flex; flex-direction: column; align-items: center; justify-content: center; min-height: 100vh; padding: 16px; gap: 12px; }
  .stage-wrap { position: relative; width: min(1080px, 100%); aspect-ratio: ${spec.width} / ${spec.height}; border-radius: 16px; overflow: hidden; background: #000; box-shadow: 0 28px 72px rgba(0,0,0,.72); }
  canvas.layer { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
  #gl { z-index: 1; }
  #hud { z-index: 2; pointer-events: none; }
  .bar { display: flex; align-items: center; gap: 12px; width: min(920px, 100%); background: #18181B; padding: 10px 16px; border-radius: 999px; border: 1px solid #27272A; }
  button { background: #F4F4F5; color: #09090B; border: none; border-radius: 999px; padding: 6px 14px; font-weight: 700; cursor: pointer; }
  input[type=range] { flex: 1; accent-color: #38BDF8; }
  span { font-family: monospace; font-size: 12px; color: #A1A1AA; }
</style>
</head>
<body>
<div class="stage-wrap">
  <canvas id="gl" class="layer" width="${spec.width}" height="${spec.height}"></canvas>
  <canvas id="hud" class="layer" width="${spec.width}" height="${spec.height}"></canvas>
</div>
<div class="bar">
  <button id="toggle">暂停</button>
  <input id="scrub" type="range" min="0" max="${spec.totalDurationSec}" step="0.02" value="0" />
  <span id="clock">0.0s / ${spec.totalDurationSec.toFixed(1)}s</span>
</div>
<script>${safeThree}</script>
<script>
const FILM_DATA = ${payloadJson};
${DETERMINISTIC_HELPERS_JS}
const gl = document.getElementById("gl");
const hud = document.getElementById("hud");
const hudCtx = hud.getContext("2d", { alpha: true });
const scrub = document.getElementById("scrub");
const clock = document.getElementById("clock");
const toggleBtn = document.getElementById("toggle");

const renderer = window.THREE ? new window.THREE.WebGLRenderer({ canvas: gl, antialias: true, preserveDrawingBuffer: true }) : null;
if (renderer) {
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = window.THREE.PCFSoftShadowMap;
  renderer.toneMapping = window.THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.18;
  renderer.setSize(FILM_DATA.width, FILM_DATA.height, false);
}

const compiled = FILM_DATA.shots.map((shot) => {
  window.film = null;
  const fn = new Function("window", "THREE", "helpers", shot.code + "\\nreturn window.film;");
  const film = fn(window, window.THREE, HELPERS);
  const mode = film && (film.mode === "three" || typeof film.init === "function") ? "three" : "2d";
  const state = mode === "three" && renderer && typeof film.init === "function"
    ? film.init(window.THREE, renderer, FILM_DATA.width, FILM_DATA.height, HELPERS)
    : null;
  if (state && !state.renderer) state.renderer = renderer;
  return { ...shot, film, mode, state };
});

function renderAt(t) {
  const total = Math.max(0.5, FILM_DATA.totalDurationSec);
  const clamped = ((t % total) + total) % total;
  let active = compiled[compiled.length - 1];
  let localT = 0;
  for (let i = 0; i < compiled.length; i++) {
    const s = compiled[i];
    if (clamped < s.startSec + s.durationSec || i === compiled.length - 1) {
      active = s;
      localT = Math.max(0, Math.min(s.durationSec, clamped - s.startSec));
      break;
    }
  }
  hudCtx.save();
  hudCtx.setTransform(1, 0, 0, 1, 0, 0);
  hudCtx.clearRect(0, 0, hud.width, hud.height);
  if (active && active.film && typeof active.film.frame === "function") {
    if (active.mode === "three") {
      gl.style.display = "block";
      active.film.frame(active.state, localT, active.durationSec, active.props, HELPERS, hudCtx);
      if (active.state && active.state.renderer && active.state.scene && active.state.camera) {
        active.state.renderer.render(active.state.scene, active.state.camera);
      }
    } else {
      gl.style.display = "none";
      active.film.frame(hudCtx, localT, active.durationSec, active.props, HELPERS);
    }
  }
  hudCtx.restore();
  scrub.value = String(clamped);
  clock.textContent = clamped.toFixed(1) + "s / " + total.toFixed(1) + "s";
}

window.__renderFrame = renderAt;
let playing = true;
let curT = 0;
let lastTs = performance.now();
function loop(now) {
  const dt = Math.min(0.1, (now - lastTs) / 1000);
  lastTs = now;
  if (playing) {
    curT = (curT + dt) % Math.max(0.5, FILM_DATA.totalDurationSec);
    renderAt(curT);
  }
  requestAnimationFrame(loop);
}
toggleBtn.onclick = () => { playing = !playing; toggleBtn.textContent = playing ? "暂停" : "播放"; };
scrub.oninput = (e) => { curT = Number(e.target.value); renderAt(curT); };
renderAt(0);
requestAnimationFrame(loop);
</script>
</body>
</html>`;
}
