import fs from "node:fs/promises";
import path from "node:path";
import type { GitHubRepoSnapshot } from "./github";
import type { TemplateMedia } from "@/types/template";

const MAX_DOWNLOAD_BYTES = 10 * 1024 * 1024; // 本地 Git 仓库仅缓存 <= 10MB 的轻量预览，更大文件走 external_only 直链播放（生产可切 R2）
const MEDIA_DIR = path.join(process.cwd(), "public", "media");

interface MediaCandidate {
  url: string;
  kind: "video" | "gif" | "image";
  priority: number;
}

function resolveRepoUrl(
  rawUrl: string,
  fullName: string,
  branch: string
): string | null {
  const cleaned = rawUrl.trim().replace(/^<|>$/g, "");
  if (!cleaned || cleaned.startsWith("data:") || cleaned.startsWith("#")) {
    return null;
  }

  if (/^https?:\/\//i.test(cleaned)) {
    // 把 github.com/owner/repo/blob/branch/... 转为 raw 直链
    const blobMatch = cleaned.match(
      /^https?:\/\/github\.com\/([^/]+)\/([^/]+)\/blob\/([^/]+)\/(.+)$/i
    );
    if (blobMatch) {
      return `https://raw.githubusercontent.com/${blobMatch[1]}/${blobMatch[2]}/${blobMatch[3]}/${blobMatch[4]}`;
    }
    return cleaned;
  }

  // 相对路径转为 raw.githubusercontent.com
  const normalized = cleaned.replace(/^\.?\//, "");
  return `https://raw.githubusercontent.com/${fullName}/${branch}/${normalized}`;
}

function classifyUrl(url: string): "video" | "gif" | "image" | null {
  const lower = url.toLowerCase().split("?")[0];
  if (/\.(mp4|webm|mov)$/i.test(lower)) return "video";
  if (/\.gif$/i.test(lower)) return "gif";
  if (/\.(png|jpg|jpeg|webp)$/i.test(lower)) return "image";
  // GitHub README 上传的视频通常托管在 github.com/user-attachments/assets/<uuid>
  if (/github\.com\/user-attachments\/assets\//i.test(lower)) return "video";
  return null;
}

function isBadgeOrIcon(url: string): boolean {
  return /(shields\.io|badge|img\.shields|travis-ci|codecov|coveralls|favicon|logo-small|avatar|star-history|buymeacoffee|vercel\.com\/button|remotion-dev\/logo|animated-logo-banner|brand-?logo|wordmark)/i.test(
    url
  );
}

/**
 * 零依赖读取常见图片格式（PNG / GIF / WebP / JPEG）头部宽高，供瀑布流预留比例
 */
function probeImageDimensions(
  buffer: Buffer,
  ext: string
): { width: number; height: number } | null {
  try {
    if (ext === ".png" && buffer.length >= 24) {
      if (buffer.toString("ascii", 1, 4) === "PNG") {
        return {
          width: buffer.readUInt32BE(16),
          height: buffer.readUInt32BE(20),
        };
      }
    }
    if (ext === ".gif" && buffer.length >= 10) {
      if (buffer.toString("ascii", 0, 3) === "GIF") {
        return {
          width: buffer.readUInt16LE(6),
          height: buffer.readUInt16LE(8),
        };
      }
    }
    if (ext === ".webp" && buffer.length >= 30) {
      if (
        buffer.toString("ascii", 0, 4) === "RIFF" &&
        buffer.toString("ascii", 8, 12) === "WEBP"
      ) {
        const chunk = buffer.toString("ascii", 12, 16);
        if (chunk === "VP8X") {
          const w = 1 + (buffer[24] | (buffer[25] << 8) | (buffer[26] << 16));
          const h = 1 + (buffer[27] | (buffer[28] << 8) | (buffer[29] << 16));
          return { width: w, height: h };
        }
        if (chunk === "VP8 " && buffer.length >= 30) {
          const w = buffer.readUInt16LE(26) & 0x3fff;
          const h = buffer.readUInt16LE(28) & 0x3fff;
          return { width: w, height: h };
        }
        if (chunk === "VP8L" && buffer.length >= 25) {
          const bits = buffer.readUInt32LE(21);
          const w = (bits & 0x3fff) + 1;
          const h = ((bits >> 14) & 0x3fff) + 1;
          return { width: w, height: h };
        }
      }
    }
    if ((ext === ".jpg" || ext === ".jpeg") && buffer.length >= 4) {
      let offset = 2;
      while (offset + 9 < buffer.length) {
        if (buffer[offset] !== 0xff) break;
        const marker = buffer[offset + 1];
        const size = buffer.readUInt16BE(offset + 2);
        if (
          marker === 0xc0 ||
          marker === 0xc1 ||
          marker === 0xc2 ||
          marker === 0xc3
        ) {
          return {
            height: buffer.readUInt16BE(offset + 5),
            width: buffer.readUInt16BE(offset + 7),
          };
        }
        if (size < 2) break;
        offset += 2 + size;
      }
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * 从 README、Releases 和仓库文件树收集候选预览媒体
 */
export function collectMediaCandidates(
  snapshot: GitHubRepoSnapshot
): MediaCandidate[] {
  const candidates: MediaCandidate[] = [];
  const seen = new Set<string>();
  const { full_name: fullName, default_branch: branch } = snapshot.repo;

  const pushCandidate = (
    rawUrl: string,
    priority: number,
    forcedKind?: "video" | "gif" | "image"
  ) => {
    const resolved = resolveRepoUrl(rawUrl, fullName, branch);
    if (!resolved || seen.has(resolved) || isBadgeOrIcon(resolved)) return;
    const kind = forcedKind ?? classifyUrl(resolved);
    if (!kind) return;
    seen.add(resolved);
    candidates.push({ url: resolved, kind, priority });
  };

  // 1. 优先查 README 里的 <video src="..."> / <source src="...">
  const readme = snapshot.files["README.md"] ?? snapshot.files["readme.md"] ?? "";
  for (const m of readme.matchAll(/<(?:video|source)\b[^>]*\bsrc=["']([^"']+)["']/gi)) {
    pushCandidate(m[1], 100, "video");
  }

  // 2. README 里的 GitHub user-attachments 视频直链
  for (const m of readme.matchAll(/https?:\/\/github\.com\/user-attachments\/assets\/[A-Za-z0-9-]+/gi)) {
    pushCandidate(m[0], 95);
  }

  // 3. README 里的 Markdown 图片/动图 ![alt](url) 与 <img src="url">
  for (const m of readme.matchAll(/!\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
    const url = m[1];
    const kind = classifyUrl(url);
    pushCandidate(url, kind === "gif" ? 85 : kind === "video" ? 90 : 40);
  }
  for (const m of readme.matchAll(/<img\b[^>]*\bsrc=["']([^"']+)["']/gi)) {
    const url = m[1];
    const kind = classifyUrl(url);
    pushCandidate(url, kind === "gif" ? 82 : 35);
  }

  // 4. Releases 附件里的 mp4/webm/gif
  for (const release of snapshot.releases) {
    for (const asset of release.assets ?? []) {
      const kind = classifyUrl(asset.name);
      if (kind === "video" || kind === "gif") {
        pushCandidate(asset.browser_download_url, kind === "video" ? 92 : 80, kind);
      }
    }
  }

  // 5. 仓库文件树中的 demo / preview 视频或动图
  for (const entry of snapshot.tree) {
    if (entry.type !== "blob") continue;
    if (/\.(mp4|webm|gif)$/i.test(entry.path)) {
      const isDemo = /(demo|preview|example|render|output|showcase)/i.test(entry.path);
      const kind = /\.gif$/i.test(entry.path) ? "gif" : "video";
      pushCandidate(
        entry.path,
        kind === "video" ? (isDemo ? 88 : 70) : isDemo ? 75 : 55,
        kind
      );
    }
  }

  return candidates.sort((a, b) => b.priority - a.priority);
}

function detectExtension(url: string, contentType: string | null): {
  ext: string;
  kind: "video" | "gif" | "image";
} | null {
  const ct = (contentType ?? "").toLowerCase();
  if (ct.includes("video/mp4")) return { ext: ".mp4", kind: "video" };
  if (ct.includes("video/webm")) return { ext: ".webm", kind: "video" };
  if (ct.includes("video/quicktime")) return { ext: ".mov", kind: "video" };
  if (ct.includes("image/gif")) return { ext: ".gif", kind: "gif" };
  if (ct.includes("image/webp")) return { ext: ".webp", kind: "image" };
  if (ct.includes("image/png")) return { ext: ".png", kind: "image" };
  if (ct.includes("image/jpeg")) return { ext: ".jpg", kind: "image" };

  const clean = url.toLowerCase().split("?")[0];
  if (clean.endsWith(".mp4")) return { ext: ".mp4", kind: "video" };
  if (clean.endsWith(".webm")) return { ext: ".webm", kind: "video" };
  if (clean.endsWith(".gif")) return { ext: ".gif", kind: "gif" };
  if (clean.endsWith(".webp")) return { ext: ".webp", kind: "image" };
  if (clean.endsWith(".png")) return { ext: ".png", kind: "image" };
  if (clean.endsWith(".jpg") || clean.endsWith(".jpeg")) return { ext: ".jpg", kind: "image" };

  return null;
}

/**
 * 采集并缓存首个可用的预览视频/GIF/封面图到本地 public/media/
 */
export async function captureTemplateMedia(
  slug: string,
  snapshot: GitHubRepoSnapshot,
  renderCommand?: string
): Promise<TemplateMedia> {
  const candidates = collectMediaCandidates(snapshot);

  if (candidates.length === 0) {
    return {
      status: "pending_render",
      kind: "none",
      renderCommand,
      note: "源仓库未提供预渲染 MP4/GIF，已纳入渲染队列（支持在装有 FFmpeg 的环境或 GitHub Actions 中自动渲染预览）。",
    };
  }

  await fs.mkdir(MEDIA_DIR, { recursive: true });

  for (const candidate of candidates.slice(0, 5)) {
    try {
      const res = await fetch(candidate.url, {
        headers: { "User-Agent": "MotionCopy-Media-Fetcher/0.1" },
        redirect: "follow",
      });
      if (!res.ok) continue;

      const contentLength = Number(res.headers.get("content-length") ?? "0");
      if (contentLength > MAX_DOWNLOAD_BYTES) {
        return {
          status: "external_only",
          kind: candidate.kind,
          sourceUrl: candidate.url,
          renderCommand,
          note: "源预览文件大于 25MB，已保留远程直链引用。",
        };
      }

      const detected = detectExtension(candidate.url, res.headers.get("content-type"));
      if (!detected) continue;

      const buffer = Buffer.from(await res.arrayBuffer());
      // 跳过空文件、Git LFS 指针文本（通常 ~130B）或异常过小响应
      if (buffer.byteLength < 2048 || buffer.byteLength > MAX_DOWNLOAD_BYTES) {
        continue;
      }

      const fileName = `${slug}${detected.ext}`;
      const absPath = path.join(MEDIA_DIR, fileName);
      await fs.writeFile(absPath, buffer);
      const dims =
        detected.kind !== "video"
          ? probeImageDimensions(buffer, detected.ext)
          : null;

      return {
        status: "ready",
        kind: detected.kind,
        localPath: `/media/${fileName}`,
        sourceUrl: candidate.url,
        width: dims?.width,
        height: dims?.height,
        renderCommand,
        note: `已从源仓库自动采集${detected.kind === "video" ? "效果视频" : detected.kind === "gif" ? "动态预览 GIF" : "静态预览图"}并缓存至本地。`,
      };
    } catch {
      // 当前候选失败则自动尝试下一个
    }
  }

  return {
    status: "pending_render",
    kind: "none",
    sourceUrl: candidates[0]?.url,
    renderCommand,
    note: "检测到候选媒体链接但下载失败，需通过渲染流水线生成本地预览。",
  };
}
