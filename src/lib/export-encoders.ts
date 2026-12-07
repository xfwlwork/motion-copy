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

const QUANT_CHANNEL_LUT = new Uint8Array(256);
const QUANT_GRAY_LUT = new Uint8Array(256);
for (let v = 0; v < 256; v++) {
  QUANT_CHANNEL_LUT[v] = Math.round(v / 51);
  QUANT_GRAY_LUT[v] = 216 + Math.round((v * 39) / 255);
}

/** 将 RGBA 像素数组量化为 256 色调色板索引（查表加速，零内循环浮点除法） */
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
      indices[i] = QUANT_GRAY_LUT[lum];
    } else {
      indices[i] =
        QUANT_CHANNEL_LUT[r] * 36 +
        QUANT_CHANNEL_LUT[g] * 6 +
        QUANT_CHANNEL_LUT[b];
    }
  }
  return indices;
}

const LZW_HASH_SIZE = 8192;
const LZW_HASH_MASK = LZW_HASH_SIZE - 1;
// 模块级可复用开放寻址哈希表（单线程/Worker 内部串行调用，零每帧分配）
const lzwKeys = new Int32Array(LZW_HASH_SIZE);
const lzwVals = new Uint16Array(LZW_HASH_SIZE);

/** 标准 GIF LZW 压缩（minCodeSize = 8），定长开放寻址哈希表 + Uint8Array 缓冲 */
export function encodeLzw(indices: Uint8Array): Uint8Array {
  const minCodeSize = 8;
  const clearCode = 1 << minCodeSize; // 256
  const eoiCode = clearCode + 1; // 257

  let outCap = Math.max(1024, (indices.length >> 1) + 512);
  let outBuf = new Uint8Array(outCap);
  let outPos = 0;
  outBuf[outPos++] = minCodeSize;

  const ensureCap = (need: number) => {
    if (outPos + need <= outCap) return;
    while (outPos + need > outCap) outCap <<= 1;
    const next = new Uint8Array(outCap);
    next.set(outBuf.subarray(0, outPos));
    outBuf = next;
  };

  const block = new Uint8Array(255);
  let blockLen = 0;
  let bitBuf = 0;
  let bitCount = 0;

  const flushBlock = () => {
    if (blockLen > 0) {
      ensureCap(blockLen + 2);
      outBuf[outPos++] = blockLen;
      outBuf.set(block.subarray(0, blockLen), outPos);
      outPos += blockLen;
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

  lzwKeys.fill(-1);
  let codeSize = minCodeSize + 1; // 9
  let nextCode = eoiCode + 1; // 258
  let codeLimit = 1 << codeSize;

  emitCode(clearCode, codeSize);

  const len = indices.length;
  if (len > 0) {
    let prefix = indices[0];
    for (let i = 1; i < len; i++) {
      const k = indices[i];
      const key = (prefix << 8) | k;
      let slot = ((key * 2654435761) >>> 19) & LZW_HASH_MASK;
      let found = -1;
      while (true) {
        const existing = lzwKeys[slot];
        if (existing === -1) break;
        if (existing === key) {
          found = lzwVals[slot];
          break;
        }
        slot = (slot + 1) & LZW_HASH_MASK;
      }

      if (found !== -1) {
        prefix = found;
      } else {
        emitCode(prefix, codeSize);
        if (nextCode < 4096) {
          lzwKeys[slot] = key;
          lzwVals[slot] = nextCode++;
          if (nextCode > codeLimit && codeSize < 12) {
            codeSize++;
            codeLimit = 1 << codeSize;
          }
        } else {
          emitCode(clearCode, codeSize);
          lzwKeys.fill(-1);
          codeSize = minCodeSize + 1;
          nextCode = eoiCode + 1;
          codeLimit = 1 << codeSize;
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
  ensureCap(1);
  outBuf[outPos++] = 0x00; // Block Terminator
  return outBuf.subarray(0, outPos).slice();
}

export interface GifStreamEncoder {
  addIndexedFrame(indices: Uint8Array): void;
  addRgbaFrame(rgba: Uint8ClampedArray): void;
  finishChunks(): Uint8Array[];
  finishBlob(): Blob;
}

/** 流式 GIF89a 编码器：每帧即刻 LZW 压缩释放像素内存，最终零拷贝拼装 Blob */
export function createGifStreamEncoder(
  width: number,
  height: number,
  delayCs: number
): GifStreamEncoder {
  const chunks: Uint8Array[] = [];
  const safeDelay = Math.max(2, Math.min(65535, Math.round(delayCs)));

  // Header + LSD + GCT + NETSCAPE2.0
  chunks.push(
    new Uint8Array([
      0x47, 0x49, 0x46, 0x38, 0x39, 0x61,
      width & 0xff,
      (width >> 8) & 0xff,
      height & 0xff,
      (height >> 8) & 0xff,
      0xf7,
      0x00,
      0x00,
    ])
  );
  chunks.push(GIF_PALETTE);
  chunks.push(
    new Uint8Array([
      0x21, 0xff, 0x0b,
      0x4e, 0x45, 0x54, 0x53, 0x43, 0x41, 0x50, 0x45, 0x32, 0x2e, 0x30,
      0x03, 0x01, 0x00, 0x00, 0x00,
    ])
  );

  const frameHeader = new Uint8Array([
    0x21, 0xf9, 0x04,
    0x04,
    safeDelay & 0xff,
    (safeDelay >> 8) & 0xff,
    0x00,
    0x00,
    0x2c,
    0x00, 0x00,
    0x00, 0x00,
    width & 0xff,
    (width >> 8) & 0xff,
    height & 0xff,
    (height >> 8) & 0xff,
    0x00,
  ]);

  let finished = false;
  const finalize = () => {
    if (!finished) {
      chunks.push(new Uint8Array([0x3b]));
      finished = true;
    }
  };

  return {
    addIndexedFrame(indices: Uint8Array) {
      chunks.push(frameHeader);
      chunks.push(encodeLzw(indices));
    },
    addRgbaFrame(rgba: Uint8ClampedArray) {
      const idx = quantizeRgbaToPalette(rgba);
      chunks.push(frameHeader);
      chunks.push(encodeLzw(idx));
    },
    finishChunks() {
      finalize();
      return chunks;
    },
    finishBlob() {
      finalize();
      return new Blob(chunks as BlobPart[], { type: "image/gif" });
    },
  };
}

/** 将多帧量化索引拼装为可无限循环的标准 GIF89a 二进制数据（保留兼容接口） */
export function encodeGif89a(
  width: number,
  height: number,
  frames: Uint8Array[],
  delayCs: number
): Uint8Array {
  const enc = createGifStreamEncoder(width, height, delayCs);
  for (let i = 0; i < frames.length; i++) {
    enc.addIndexedFrame(frames[i]);
  }
  const chunks = enc.finishChunks();
  let totalBytes = 0;
  for (let i = 0; i < chunks.length; i++) totalBytes += chunks[i].length;
  const result = new Uint8Array(totalBytes);
  let offset = 0;
  for (let i = 0; i < chunks.length; i++) {
    result.set(chunks[i], offset);
    offset += chunks[i].length;
  }
  return result;
}
