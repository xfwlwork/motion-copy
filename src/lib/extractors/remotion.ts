import type { GitHubRepoSnapshot } from "../github";
import type { TemplateComposition, TemplateVariable } from "@/types/template";
import type { FrameworkExtraction } from "./hyperframes";

function parseRemotionCompositions(source: string): TemplateComposition[] {
  const results: TemplateComposition[] = [];
  const compRegex = /<Composition\b([\s\S]*?)\/>/g;
  let match: RegExpExecArray | null;

  while ((match = compRegex.exec(source)) !== null) {
    const attrs = match[1];
    const id = attrs.match(/\bid\s*=\s*["'`]([^"'`]+)["'`]/)?.[1];
    if (!id) continue;

    const fpsMatch = attrs.match(/\bfps\s*=\s*\{(\d+)\}/);
    const widthMatch = attrs.match(/\bwidth\s*=\s*\{(\d+)\}/);
    const heightMatch = attrs.match(/\bheight\s*=\s*\{(\d+)\}/);
    const framesMatch = attrs.match(/\bdurationInFrames\s*=\s*\{(\d+)\}/);

    const fps = fpsMatch ? Number(fpsMatch[1]) : undefined;
    const frames = framesMatch ? Number(framesMatch[1]) : undefined;
    const durationSec =
      fps && frames ? Number((frames / fps).toFixed(1)) : undefined;

    results.push({
      id,
      name: id,
      fps,
      width: widthMatch ? Number(widthMatch[1]) : undefined,
      height: heightMatch ? Number(heightMatch[1]) : undefined,
      durationSec,
    });
  }
  return results;
}

function parseDefaultPropsKeys(source: string): TemplateVariable[] {
  const propsMatch = source.match(/defaultProps\s*=\s*\{\{([\s\S]*?)\}\}/);
  if (!propsMatch) return [];

  const variables: TemplateVariable[] = [];
  const propLineRegex = /^\s*([A-Za-z0-9_]+)\s*:\s*([^,\n]+)/gm;
  let m: RegExpExecArray | null;

  while ((m = propLineRegex.exec(propsMatch[1])) !== null) {
    const id = m[1];
    const rawVal = m[2].trim();
    let type: TemplateVariable["type"] = "string";
    let defaultValue: string | number | boolean = rawVal.replace(/^["'`]|["'`]$/g, "");

    if (rawVal === "true" || rawVal === "false") {
      type = "boolean";
      defaultValue = rawVal === "true";
    } else if (/^-?\d+(\.\d+)?$/.test(rawVal)) {
      type = "number";
      defaultValue = Number(rawVal);
    } else if (/^["'`]#[0-9a-fA-F]{3,8}["'`]$/.test(rawVal)) {
      type = "color";
    }

    variables.push({
      id,
      type,
      label: id,
      defaultValue,
    });
  }

  return variables;
}

export function extractRemotion(
  snapshot: GitHubRepoSnapshot
): FrameworkExtraction {
  const packageRaw = snapshot.files["package.json"] ?? "";
  const rootFiles = Object.entries(snapshot.files).filter(([path]) =>
    /(Root|Video)\.(tsx|jsx|ts|js)$/i.test(path)
  );

  const compositions: TemplateComposition[] = [];
  const variables: TemplateVariable[] = [];

  for (const [, content] of rootFiles) {
    compositions.push(...parseRemotionCompositions(content));
    if (variables.length === 0) {
      variables.push(...parseDefaultPropsKeys(content));
    }
  }

  const firstComp = compositions[0];
  const extraTechStack = ["Remotion", "React"];

  let devCommand = "npm run dev";
  let renderCommand = "npx remotion render";

  try {
    const pkg = JSON.parse(packageRaw) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
      scripts?: Record<string, string>;
    };
    const allDeps = { ...pkg.dependencies, ...pkg.devDependencies };

    if (allDeps["tailwindcss"]) extraTechStack.push("Tailwind CSS");
    if (allDeps["three"] || allDeps["@remotion/three"]) extraTechStack.push("Three.js");
    if (allDeps["zod"]) extraTechStack.push("Zod Schema");
    if (allDeps["typescript"]) extraTechStack.push("TypeScript");
    if (allDeps["@remotion/captions"]) extraTechStack.push("Captions");

    if (pkg.scripts?.dev) devCommand = `npm run dev  # ${pkg.scripts.dev}`;
    else if (pkg.scripts?.start) devCommand = `npm start  # ${pkg.scripts.start}`;

    if (pkg.scripts?.build) renderCommand = `npm run build  # ${pkg.scripts.build}`;
    else if (pkg.scripts?.render) renderCommand = `npm run render  # ${pkg.scripts.render}`;
  } catch {
    // 忽略 JSON 解析失败
  }

  const audioFiles = snapshot.tree
    .filter((t) => t.type === "blob" && /\.(wav|mp3|ogg|m4a)$/i.test(t.path))
    .map((t) => t.path);
  const customFonts = snapshot.tree
    .filter((t) => t.type === "blob" && /\.(woff2?|ttf|otf)$/i.test(t.path))
    .map((t) => t.path);

  const hasCaptions =
    extraTechStack.includes("Captions") ||
    snapshot.tree.some((t) => /caption|subtitle|srt/i.test(t.path));

  return {
    width: firstComp?.width,
    height: firstComp?.height,
    durationSec: firstComp?.durationSec,
    fps: firstComp?.fps,
    variables,
    compositions,
    extraTechStack,
    hasCaptions,
    hasAudio: audioFiles.length > 0,
    audioFiles,
    customFonts,
    devCommand,
    renderCommand,
  };
}
