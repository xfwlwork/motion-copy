import type { WorkbenchSceneSpec } from "@/types/template";

export type ExportFormat = "mp4" | "webm" | "gif" | "png" | "srt" | "json";

/** 检测当前浏览器 MediaRecorder 支持的最佳 MP4 / WebM MIME */
export function pickSupportedVideoMime(format: "mp4" | "webm"): string | null {
  if (typeof MediaRecorder === "undefined") return null;
  const candidates =
    format === "mp4"
      ? [
          "video/mp4;codecs=avc1.42E01E",
          "video/mp4;codecs=avc1.4D401E",
          "video/mp4;codecs=h264",
          "video/mp4",
        ]
      : [
          "video/webm;codecs=vp9",
          "video/webm;codecs=vp8",
          "video/webm",
        ];
  for (const mime of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(mime)) return mime;
    } catch {
      // 忽略异常
    }
  }
  return null;
}

/** 触发浏览器文件下载 */
export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** 秒数转标准 SRT 时间戳（HH:MM:SS,mmm） */
function formatSrtTime(sec: number): string {
  const msTotal = Math.max(0, Math.round(sec * 1000));
  const hours = Math.floor(msTotal / 3_600_000);
  const mins = Math.floor((msTotal % 3_600_000) / 60_000);
  const secs = Math.floor((msTotal % 60_000) / 1000);
  const ms = msTotal % 1000;
  return `${String(hours).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")},${String(ms).padStart(3, "0")}`;
}

/** 根据分镜数据生成标准 SRT 字幕文本（可直接导入剪映 / Premiere） */
export function buildSrtFromSpec(spec: WorkbenchSceneSpec): string {
  const blocks = spec.scenes.map((scene, idx) => {
    const start = formatSrtTime(scene.startSec);
    const end = formatSrtTime(scene.startSec + Math.max(0.2, scene.durationSec));
    const lines = [scene.headline.trim(), scene.subtitle.trim()].filter(Boolean);
    return `${idx + 1}\n${start} --> ${end}\n${lines.join("\n")}`;
  });
  return `${blocks.join("\n\n")}\n`;
}

// ============================================================================
// 零依赖轻量 GIF89a 编码器（256 色：6×6×6 彩色立方体 + 40 级细腻灰阶 + LZW）
// ============================================================================

const GIF_PALETTE = (() => {
  const pal = new Uint8Array(256 * 3);
  let p = 0;
  // 0..215: 6x6x6 彩色立方体
  for (let r = 0; r < 6; r++) {
    for (let g = 0; g < 6; g++) {
      for (let b = 0; b < 6; b++) {
        pal[p++] = r * 51;
        pal[p++] = g * 51;
        pal[p++] = b * 51;
      }
    }
  }
  // 216..255: 40 级细腻灰阶（让雾灰/白卡/纯黑动效平滑不偏色）
  for (let i = 0; i < 40; i++) {
    const v = Math.round((i * 255) / 39);
    pal[p++] = v;
    pal[p++] = v;
    pal[p++] = v;
  }
  return pal;
})();

/** 将 RGBA 像素数组量化为 256 色调色板索引 */
export function quantizeRgbaToPalette(rgba: Uint8ClampedArray): Uint8Array {
  const pixelCount = rgba.length >> 2;
  const indices = new Uint8Array(pixelCount);
  for (let i = 0, j = 0; i < pixelCount; i++, j += 4) {
    const r = rgba[j];
    const g = rgba[j + 1];
    const b = rgba[j + 2];
    const maxC = r > g ? (r > b ? r : b) : g > b ? g : b;
    const minC = r < g ? (r < b ? r : b) : g < b ? g : b;
    if (maxC - minC <= 12) {
      const lum = (r * 77 + g * 150 + b * 29) >> 8;
      indices[i] = 216 + Math.round((lum * 39) / 255);
    } else {
      const ri = Math.round(r / 51);
      const gi = Math.round(g / 51);
      const bi = Math.round(b / 51);
      indices[i] = ri * 36 + gi * 6 + bi;
    }
  }
  return indices;
}

/** 标准 GIF LZW 压缩（minCodeSize = 8），输出分块后的字节数组 */
function encodeLzw(indices: Uint8Array): Uint8Array {
  const minCodeSize = 8;
  const clearCode = 1 << minCodeSize; // 256
  const eoiCode = clearCode + 1; // 257

  const out: number[] = [minCodeSize];
  const block = new Uint8Array(255);
  let blockLen = 0;

  let bitBuf = 0;
  let bitCount = 0;

  const flushBlock = () => {
    if (blockLen > 0) {
      out.push(blockLen);
      for (let i = 0; i < blockLen; i++) out.push(block[i]);
      blockLen = 0;
    }
  };

  const emitCode = (code: number, size: number) => {
    bitBuf |= code << bitCount;
    bitCount += size;
    while (bitCount >= 8) {
      block[blockLen++] = bitBuf & 0xff;
      bitBuf >>= 8;
      bitCount -= 8;
      if (blockLen === 255) flushBlock();
    }
  };

  const dict = new Map<number, number>();
  let codeSize = minCodeSize + 1; // 9
  let nextCode = eoiCode + 1; // 258

  emitCode(clearCode, codeSize);

  if (indices.length > 0) {
    let prefix = indices[0];
    for (let i = 1; i < indices.length; i++) {
      const k = indices[i];
      const key = (prefix << 8) | k;
      const found = dict.get(key);
      if (found !== undefined) {
        prefix = found;
      } else {
        emitCode(prefix, codeSize);
        if (nextCode < 4096) {
          dict.set(key, nextCode++);
          if (nextCode > 1 << codeSize && codeSize < 12) {
            codeSize++;
          }
        } else {
          emitCode(clearCode, codeSize);
          dict.clear();
          codeSize = minCodeSize + 1;
          nextCode = eoiCode + 1;
        }
        prefix = k;
      }
    }
    emitCode(prefix, codeSize);
  }

  emitCode(eoiCode, codeSize);
  if (bitCount > 0) {
    block[blockLen++] = bitBuf & 0xff;
  }
  flushBlock();
  out.push(0x00); // Block Terminator
  return new Uint8Array(out);
}

/** 将多帧量化索引拼装为可无限循环的标准 GIF89a 二进制数据 */
export function encodeGif89a(
  width: number,
  height: number,
  frames: Uint8Array[],
  delayCs: number
): Uint8Array {
  const chunks: Uint8Array[] = [];
  const push = (arr: number[] | Uint8Array) => {
    chunks.push(arr instanceof Uint8Array ? arr : new Uint8Array(arr));
  };

  // 1. Header "GIF89a"
  push([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]);

  // 2. Logical Screen Descriptor (Global Color Table = 256 colors)
  push([
    width & 0xff,
    (width >> 8) & 0xff,
    height & 0xff,
    (height >> 8) & 0xff,
    0xf7, // GCT flag=1, color res=7, sort=0, size=7 (2^(7+1)=256)
    0x00, // background color index
    0x00, // pixel aspect ratio
  ]);

  // 3. Global Color Table (768 bytes)
  push(GIF_PALETTE);

  // 4. NETSCAPE2.0 Application Extension (无限循环播放)
  push([
    0x21, 0xff, 0x0b,
    0x4e, 0x45, 0x54, 0x53, 0x43, 0x41, 0x50, 0x45, 0x32, 0x2e, 0x30,
    0x03, 0x01, 0x00, 0x00, 0x00,
  ]);

  const safeDelay = Math.max(2, Math.min(65535, Math.round(delayCs)));

  // 5. 各帧数据
  for (const frame of frames) {
    // Graphic Control Extension
    push([
      0x21, 0xf9, 0x04,
      0x04, // disposal=1 (do not dispose)
      safeDelay & 0xff,
      (safeDelay >> 8) & 0xff,
      0x00,
      0x00,
    ]);
    // Image Descriptor
    push([
      0x2c,
      0x00, 0x00,
      0x00, 0x00,
      width & 0xff,
      (width >> 8) & 0xff,
      height & 0xff,
      (height >> 8) & 0xff,
      0x00, // no local color table, not interlaced
    ]);
    // LZW Compressed Image Data
    push(encodeLzw(frame));
  }

  // 6. GIF Trailer
  push([0x3b]);

  const totalBytes = chunks.reduce((sum, c) => sum + c.length, 0);
  const result = new Uint8Array(totalBytes);
  let offset = 0;
  for (const c of chunks) {
    result.set(c, offset);
    offset += c.length;
  }
  return result;
}
