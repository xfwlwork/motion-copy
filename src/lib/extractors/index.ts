import { fetchRepoSnapshot, type GitHubRepoSnapshot } from "../github";
import { captureTemplateMedia } from "../media";
import { extractHyperFrames, type FrameworkExtraction } from "./hyperframes";
import { extractRemotion } from "./remotion";
import { summarizeTemplate } from "./summarizer";
import type { MotionFramework, TemplateRecord } from "@/types/template";

export function toTemplateSlug(repoFullName: string): string {
  return repoFullName
    .toLowerCase()
    .replace(/[^a-z0-9/._-]+/g, "-")
    .replace(/\//g, "--");
}

function computeAspectRatio(width?: number, height?: number): string | undefined {
  if (!width || !height) return undefined;
  const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
  const d = gcd(width, height);
  const w = Math.round(width / d);
  const h = Math.round(height / d);
  if (w === 16 && h === 9) return "16:9";
  if (w === 9 && h === 16) return "9:16";
  if (w === 1 && h === 1) return "1:1";
  if (w === 4 && h === 5) return "4:5";
  return `${w}:${h}`;
}

export function detectFramework(snapshot: GitHubRepoSnapshot): MotionFramework {
  const paths = new Set(snapshot.tree.map((e) => e.path.toLowerCase()));
  const pkg = (snapshot.files["package.json"] ?? "").toLowerCase();

  if (paths.has("hyperframes.json") || /["']hyperframes["']|hyperframes@/i.test(pkg)) {
    return "hyperframes";
  }
  if (
    paths.has("remotion.config.ts") ||
    paths.has("remotion.config.js") ||
    pkg.includes('"remotion"') ||
    pkg.includes('"@remotion/')
  ) {
    return "remotion";
  }
  if (pkg.includes('"@motion-canvas/core"') || pkg.includes('"@motion-canvas/2d"')) {
    return "motion-canvas";
  }
  if (pkg.includes('"three"') || snapshot.tree.some((t) => /three\.module\.js$/i.test(t.path))) {
    return "threejs";
  }
  return "web-animation";
}

/**
 * 定时自动发现时的准入校验：过滤 awesome 列表、个人主页、纯技能文档等噪声仓库
 */
export function isQualifiedMotionRepo(
  repoFullName: string,
  framework: MotionFramework
): boolean {
  const nameLower = repoFullName.toLowerCase();
  if (/(^|\/)(awesome-|skills$|dotfiles)/.test(nameLower)) {
    return false;
  }
  const [owner, repo] = nameLower.split("/");
  if (owner && repo && owner === repo) {
    return false;
  }
  return (
    framework === "hyperframes" ||
    framework === "remotion" ||
    framework === "motion-canvas"
  );
}

export function isQualifiedMotionTemplate(record: TemplateRecord): boolean {
  return isQualifiedMotionRepo(record.repoFullName, record.framework);
}

function extractGeneric(snapshot: GitHubRepoSnapshot): FrameworkExtraction {
  const audioFiles = snapshot.tree
    .filter((t) => t.type === "blob" && /\.(wav|mp3|ogg|m4a)$/i.test(t.path))
    .map((t) => t.path);
  const customFonts = snapshot.tree
    .filter((t) => t.type === "blob" && /\.(woff2?|ttf|otf)$/i.test(t.path))
    .map((t) => t.path);
  const extraTechStack: string[] = [];
  if (snapshot.repo.language) extraTechStack.push(snapshot.repo.language);

  return {
    variables: [],
    compositions: [],
    extraTechStack,
    hasCaptions: false,
    hasAudio: audioFiles.length > 0,
    audioFiles,
    customFonts,
    devCommand: "npm run dev",
  };
}

function collectEntryFiles(snapshot: GitHubRepoSnapshot): string[] {
  const preferred = [
    "hyperframes.json",
    "remotion.config.ts",
    "remotion.config.js",
    "index.html",
    "BRIEF.md",
    "src/Root.tsx",
    "src/Video.tsx",
    "src/scene.js",
    "src/timeline.js",
    "compositions/captions.html",
    "package.json",
  ];
  const fileSet = new Set(snapshot.tree.map((e) => e.path));
  const found = preferred.filter((p) => fileSet.has(p));

  if (found.length < 4) {
    for (const entry of snapshot.tree) {
      if (found.length >= 6) break;
      if (
        entry.type === "blob" &&
        /^src\/.+\.(ts|tsx|js|jsx)$/.test(entry.path) &&
        !found.includes(entry.path)
      ) {
        found.push(entry.path);
      }
    }
  }
  return found;
}

/**
 * 端到端抽取单个 GitHub 仓库为结构化 TemplateRecord（含预览媒体采集）
 */
export async function ingestGitHubRepo(
  input: string,
  options?: { requireQualified?: boolean }
): Promise<TemplateRecord | null> {
  const snapshot = await fetchRepoSnapshot(input);
  const { repo } = snapshot;
  const slug = toTemplateSlug(repo.full_name);
  const framework = detectFramework(snapshot);

  if (options?.requireQualified && !isQualifiedMotionRepo(repo.full_name, framework)) {
    return null;
  }

  const extracted =
    framework === "hyperframes"
      ? extractHyperFrames(snapshot)
      : framework === "remotion"
        ? extractRemotion(snapshot)
        : extractGeneric(snapshot);

  const techSet = new Set<string>(extracted.extraTechStack);
  if (repo.language && !techSet.has(repo.language)) {
    techSet.add(repo.language);
  }
  const techStack = Array.from(techSet);

  const [media, summary] = await Promise.all([
    captureTemplateMedia(slug, snapshot, extracted.renderCommand),
    summarizeTemplate({
      snapshot,
      framework,
      techStack,
      width: extracted.width,
      height: extracted.height,
      durationSec: extracted.durationSec,
      creativeIntent: extracted.creativeIntent,
      briefMessage: extracted.briefMessage,
      variables: extracted.variables,
      compositions: extracted.compositions,
    }),
  ]);

  const licenseSpdx =
    repo.license?.spdx_id && repo.license.spdx_id !== "NOASSERTION"
      ? repo.license.spdx_id
      : null;

  return {
    slug,
    repoFullName: repo.full_name,
    repoUrl: repo.html_url,
    homepage: repo.homepage,
    author: {
      login: repo.owner.login,
      avatarUrl: repo.owner.avatar_url,
      profileUrl: repo.owner.html_url,
    },
    title: summary.title,
    originalName: repo.name,
    summary: summary.summary,
    creativeIntent: extracted.creativeIntent,
    framework,
    techStack,
    categories: summary.categories,
    styleTags: summary.styleTags,
    aspectRatio: computeAspectRatio(extracted.width, extracted.height),
    width: extracted.width,
    height: extracted.height,
    durationSec: extracted.durationSec,
    fps: extracted.fps,
    language: extracted.language,
    license: licenseSpdx,
    stars: repo.stargazers_count,
    defaultBranch: repo.default_branch,
    entryFiles: collectEntryFiles(snapshot),
    variables: extracted.variables,
    compositions: extracted.compositions,
    tracks: {
      hasCaptions: extracted.hasCaptions,
      hasAudio: extracted.hasAudio,
      audioFiles: extracted.audioFiles,
      customFonts: extracted.customFonts,
    },
    media,
    remixPrompt: summary.remixPrompt,
    commands: {
      install: "npm install",
      dev: extracted.devCommand,
      render: extracted.renderCommand,
    },
    summarizedBy: summary.summarizedBy,
    repoUpdatedAt: repo.pushed_at || repo.updated_at,
    ingestedAt: new Date().toISOString(),
  };
}
