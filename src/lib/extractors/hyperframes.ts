import type { GitHubRepoSnapshot } from "../github";
import type {
  TemplateComposition,
  TemplateVariable,
  TemplateVariableOption,
} from "@/types/template";

export interface FrameworkExtraction {
  width?: number;
  height?: number;
  durationSec?: number;
  fps?: number;
  language?: string;
  creativeIntent?: string;
  briefMessage?: string;
  variables: TemplateVariable[];
  compositions: TemplateComposition[];
  extraTechStack: string[];
  hasCaptions: boolean;
  hasAudio: boolean;
  audioFiles: string[];
  customFonts: string[];
  renderCommand?: string;
  devCommand?: string;
}

function decodeHtmlEntities(raw: string): string {
  return raw
    .replace(/&quot;/g, '"')
    .replace(/&#34;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

function parseYamlFrontmatter(markdown: string): {
  meta: Record<string, string>;
  body: string;
} {
  const match = markdown.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!match) {
    return { meta: {}, body: markdown };
  }
  const meta: Record<string, string> = {};
  for (const line of match[1].split(/\r?\n/)) {
    const kv = line.match(/^([A-Za-z0-9_-]+)\s*:\s*(.+)$/);
    if (kv) {
      meta[kv[1].trim()] = kv[2].trim().replace(/^["']|["']$/g, "");
    }
  }
  return { meta, body: match[2] };
}

function normalizeVariableType(
  rawType: unknown
): TemplateVariable["type"] {
  if (
    rawType === "boolean" ||
    rawType === "number" ||
    rawType === "string" ||
    rawType === "enum" ||
    rawType === "color"
  ) {
    return rawType;
  }
  return "unknown";
}

function parseCompositionVariables(indexHtml: string): TemplateVariable[] {
  const match = indexHtml.match(/data-composition-variables="([\s\S]*?)"/);
  if (!match) return [];

  try {
    const decoded = decodeHtmlEntities(match[1]);
    const parsed = JSON.parse(decoded);
    if (!Array.isArray(parsed)) return [];

    return parsed
      .filter((item) => item && typeof item === "object" && "id" in item)
      .map((item) => {
        const record = item as Record<string, unknown>;
        const options: TemplateVariableOption[] | undefined = Array.isArray(
          record.options
        )
          ? record.options
              .filter((o) => o && typeof o === "object")
              .map((o) => {
                const opt = o as Record<string, unknown>;
                return {
                  value: String(opt.value ?? ""),
                  label: String(opt.label ?? opt.value ?? ""),
                };
              })
          : undefined;

        return {
          id: String(record.id),
          type: normalizeVariableType(record.type),
          label: String(record.label ?? record.id),
          defaultValue:
            typeof record.default === "string" ||
            typeof record.default === "number" ||
            typeof record.default === "boolean"
              ? record.default
              : undefined,
          min: typeof record.min === "number" ? record.min : undefined,
          max: typeof record.max === "number" ? record.max : undefined,
          step: typeof record.step === "number" ? record.step : undefined,
          options,
        };
      });
  } catch {
    return [];
  }
}

function parseHtmlCompositions(indexHtml: string): TemplateComposition[] {
  const compositions: TemplateComposition[] = [];
  const tagRegex = /<div\b[^>]*data-composition-id="([^"]+)"[^>]*>/gi;
  let match: RegExpExecArray | null;

  while ((match = tagRegex.exec(indexHtml)) !== null) {
    const tag = match[0];
    const id = match[1];
    const durationMatch = tag.match(/data-duration="([\d.]+)"/i);
    const widthMatch = tag.match(/data-width="(\d+)"/i);
    const heightMatch = tag.match(/data-height="(\d+)"/i);
    const srcMatch = tag.match(/data-composition-src="([^"]+)"/i);
    const kindMatch = tag.match(/data-track-kind="([^"]+)"/i);

    compositions.push({
      id,
      name: id,
      durationSec: durationMatch ? Number(durationMatch[1]) : undefined,
      width: widthMatch ? Number(widthMatch[1]) : undefined,
      height: heightMatch ? Number(heightMatch[1]) : undefined,
      sourceFile: srcMatch?.[1],
      trackKind: kindMatch?.[1],
    });
  }
  return compositions;
}

export function extractHyperFrames(
  snapshot: GitHubRepoSnapshot
): FrameworkExtraction {
  const indexHtml = snapshot.files["index.html"] ?? "";
  const briefMd = snapshot.files["BRIEF.md"] ?? "";
  const packageRaw = snapshot.files["package.json"] ?? "";

  const variables = parseCompositionVariables(indexHtml);
  const compositions = parseHtmlCompositions(indexHtml);
  const mainComp = compositions.find((c) => c.id === "main") ?? compositions[0];

  const { meta: briefMeta, body: briefBody } = parseYamlFrontmatter(briefMd);

  // 从 index.html 或 BRIEF.md 提取宽高与时长
  let width = mainComp?.width;
  let height = mainComp?.height;
  if ((!width || !height) && briefMeta.aspect) {
    const dim = briefMeta.aspect.match(/(\d+)\s*[x×]\s*(\d+)/i);
    if (dim) {
      width = Number(dim[1]);
      height = Number(dim[2]);
    }
  }

  let durationSec = mainComp?.durationSec;
  if (!durationSec && briefMeta.length) {
    const dur = briefMeta.length.match(/([\d.]+)/);
    if (dur) durationSec = Number(dur[1]);
  }

  // 检查默认帧率
  const fpsVar = variables.find((v) => v.id === "fps");
  const fps =
    fpsVar && fpsVar.defaultValue !== undefined && !Number.isNaN(Number(fpsVar.defaultValue))
      ? Number(fpsVar.defaultValue)
      : undefined;

  // 提取技术栈线索
  const extraTechStack: string[] = ["HyperFrames"];
  if (/three(\.module)?\.js|"three"/i.test(indexHtml) || snapshot.tree.some((t) => /three/i.test(t.path))) {
    extraTechStack.push("Three.js");
  }
  if (/gsap/i.test(indexHtml)) {
    extraTechStack.push("GSAP");
  }
  if (/<canvas/i.test(indexHtml)) {
    extraTechStack.push("Canvas / WebGL");
  }

  // 提取音轨与字体
  const audioFiles = snapshot.tree
    .filter((t) => t.type === "blob" && /\.(wav|mp3|ogg|m4a)$/i.test(t.path))
    .map((t) => t.path);
  const customFonts = snapshot.tree
    .filter((t) => t.type === "blob" && /\.(woff2?|ttf|otf)$/i.test(t.path))
    .map((t) => t.path);

  const hasCaptions =
    compositions.some((c) => c.trackKind === "captions" || c.id === "captions") ||
    variables.some((v) => v.id === "captions");
  const hasAudio = audioFiles.length > 0 || /<audio\b/i.test(indexHtml);

  // 提取创作意图段落
  let creativeIntent: string | undefined;
  const intentSection = briefBody.match(/##\s*Intent\s*\r?\n([\s\S]*?)(?=\r?\n##\s|$)/i);
  if (intentSection) {
    creativeIntent = intentSection[1]
      .replace(/\r?\n+/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 320);
  } else if (briefMeta.message) {
    creativeIntent = briefMeta.message;
  }

  // 读取 package.json 脚本命令
  let devCommand = "npm run dev";
  let renderCommand = "npm run render";
  try {
    const pkg = JSON.parse(packageRaw) as { scripts?: Record<string, string> };
    if (pkg.scripts?.dev) devCommand = `npm run dev  # ${pkg.scripts.dev}`;
    if (pkg.scripts?.render) renderCommand = `npm run render  # ${pkg.scripts.render}`;
  } catch {
    // 使用默认命令
  }

  const langMatch = indexHtml.match(/<html[^>]*lang="([^"]+)"/i);

  return {
    width,
    height,
    durationSec,
    fps,
    language: briefMeta.language || langMatch?.[1],
    creativeIntent,
    briefMessage: briefMeta.message,
    variables,
    compositions,
    extraTechStack,
    hasCaptions,
    hasAudio,
    audioFiles,
    customFonts,
    devCommand,
    renderCommand,
  };
}
