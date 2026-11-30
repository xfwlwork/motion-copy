import type { GitHubRepoSnapshot } from "../github";
import type {
  MotionFramework,
  TemplateComposition,
  TemplateVariable,
} from "@/types/template";

export interface SummaryInput {
  snapshot: GitHubRepoSnapshot;
  framework: MotionFramework;
  techStack: string[];
  width?: number;
  height?: number;
  durationSec?: number;
  creativeIntent?: string;
  briefMessage?: string;
  variables: TemplateVariable[];
  compositions: TemplateComposition[];
}

export interface SummaryOutput {
  title: string;
  summary: string;
  categories: string[];
  styleTags: string[];
  remixPrompt: string;
  summarizedBy: "llm" | "rule";
}

function inferCategoriesAndStyles(input: SummaryInput): {
  categories: string[];
  styleTags: string[];
} {
  const titleAndDesc = [
    input.snapshot.repo.full_name,
    input.snapshot.repo.description ?? "",
    (input.snapshot.repo.topics ?? []).join(" "),
    input.creativeIntent ?? "",
  ]
    .join(" ")
    .toLowerCase();

  const fullCorpus = `${titleAndDesc} ${(input.snapshot.files["README.md"] ?? "").slice(0, 1400).toLowerCase()}`;

  const categories = new Set<string>();
  const styleTags = new Set<string>();

  // 按创作者心智收敛至 5 大标准类目：文字排版 / 信息图解 / 界面演示 / 场景叙事 / 背景特效
  if (/pop-?up|立体书|story|叙事|试片|短片|stop-?motion|定格|jinghong|惊鸿/.test(titleAndDesc)) {
    categories.add("场景叙事");
  }
  if (/code-?hike|terminal|editor|saas|ui|interface|product|showcase|demo|app|界面|代码/.test(titleAndDesc)) {
    categories.add("界面演示");
  }
  if (/tiktok|caption|subtitle|srt|audiogram|typography|kinetic|字幕|文字|排版|播客/.test(titleAndDesc)) {
    categories.add("文字排版");
  }
  if (/chart|graph|data|bar|pie|metric|diagram|infographic|可视化|图表|templates/.test(titleAndDesc)) {
    categories.add("信息图解");
  }
  if (/shader|particle|glsl|background|effect|webgl|fisheye|粒子|特效|氛围/.test(fullCorpus)) {
    categories.add("背景特效");
  }

  // 若标题与简介未命中，再回退全量 README 匹配
  if (categories.size === 0) {
    if (/caption|subtitle|typography|text/.test(fullCorpus)) categories.add("文字排版");
    else if (/chart|data|graph|metric/.test(fullCorpus)) categories.add("信息图解");
    else if (/ui|code|screen|product|demo/.test(fullCorpus)) categories.add("界面演示");
    else if (/story|scene|video|book/.test(fullCorpus)) categories.add("场景叙事");
    else categories.add("背景特效");
  }

  if (/stop-?motion|定格|handmade|paper|纸艺|手工/.test(fullCorpus)) styleTags.add("定格纸艺");
  if (/minimal|clean|极简/.test(fullCorpus)) styleTags.add("极简");
  if (/dark|neon|cyber/.test(fullCorpus)) styleTags.add("暗黑科技");
  if (/three\.?js|3d/.test(fullCorpus)) styleTags.add("立体 3D");
  if (/gsap|spring|smooth/.test(fullCorpus)) styleTags.add("丝滑缓动");
  if (/caption|subtitle/.test(fullCorpus)) styleTags.add("字幕烧录");
  if (input.framework === "hyperframes") styleTags.add("HyperFrames");
  if (input.framework === "remotion") styleTags.add("Remotion");

  return {
    categories: Array.from(categories).slice(0, 2),
    styleTags: Array.from(styleTags).slice(0, 4),
  };
}

function buildRemixPrompt(input: SummaryInput, title: string): string {
  const { repo } = input.snapshot;
  const varLines =
    input.variables.length > 0
      ? input.variables
          .slice(0, 8)
          .map(
            (v) =>
              `- \`${v.id}\` (${v.type}${v.defaultValue !== undefined ? `, 默认值: ${JSON.stringify(v.defaultValue)}` : ""}): ${v.label}`
          )
          .join("\n")
      : "- 请先扫描仓库入口文件与配置文件中的文案、配色及时间轴常量";

  const compLine =
    input.compositions.length > 0
      ? `合成/组件入口：${input.compositions.map((c) => `\`${c.id}\``).join("、")}`
      : "";

  return [
    `请直接使用开源动效模板「${title}」（${repo.html_url}）完成内容 Remix，保留原项目的核心视觉质感与节奏结构：`,
    "",
    `1. 框架与技术栈：${input.framework}（${input.techStack.join(" / ")}）`,
    input.width && input.height
      ? `2. 画面规格：保持原始 ${input.width}×${input.height}${input.durationSec ? `，时长约 ${input.durationSec}s` : ""}`
      : `2. 画面规格：保持原模板默认画幅比例`,
    compLine ? `3. ${compLine}` : "",
    "4. 内置可调参数 / 变量：",
    varLines,
    "",
    "请先克隆仓库并验证本地可运行，将所有可替换文案与品牌主色抽离为清晰的顶部配置常量，保留原有动效曲线与节奏结构，然后输出预览启动方式。",
  ]
    .filter(Boolean)
    .join("\n");
}

const CURATED_TITLES: Record<string, string> = {
  "nolangz/popup-book-constraints": "立体书定格动效 · 多维约束纸艺展开",
  "remotion-dev/template-tiktok": "TikTok 逐字高亮字幕动效模板",
  "remotion-dev/template-audiogram": "播客声波与字幕同步卡片模板",
  "remotion-dev/template-code-hike": "Code Hike 代码平滑过渡演示模板",
  "reactvideoeditor/remotion-templates": "RVE 模块化动效组件合集",
};

function buildRuleSummary(input: SummaryInput): SummaryOutput {
  const { repo } = input.snapshot;
  const readme = input.snapshot.files["README.md"] ?? input.snapshot.files["readme.md"] ?? "";
  const h1Match = readme.match(/^#\s+(.+)$/m);
  const rawHeading = h1Match?.[1]?.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").trim();

  const { categories, styleTags } = inferCategoriesAndStyles(input);

  // 标题去冗余：不再机械拼接分类名（分类胶囊已单独展示）
  const isGenericHeading =
    !rawHeading || /^remotion video$/i.test(rawHeading) || rawHeading.length < 3;
  const displayName = isGenericHeading
    ? repo.name
        .replace(/[-_]+/g, " ")
        .replace(/\b\w/g, (c) => c.toUpperCase())
    : rawHeading;

  const title = CURATED_TITLES[repo.full_name.toLowerCase()] ?? displayName;

  // 提炼一句话亮点
  let summary = "";
  if (input.creativeIntent) {
    summary = input.creativeIntent.slice(0, 140);
  } else if (repo.description) {
    summary = repo.description;
  } else {
    summary = `基于 ${input.techStack.join(" + ")} 构建的开源代码化动效模板，可直接克隆并替换素材进行二次创作。`;
  }

  if (input.variables.length > 0 && !summary.includes("参数")) {
    summary = `${summary.replace(/[。.]$/, "")}；内置 ${input.variables.length} 项结构化可调参数。`;
  }

  return {
    title,
    summary,
    categories,
    styleTags,
    remixPrompt: buildRemixPrompt(input, title),
    summarizedBy: "rule",
  };
}

/**
 * 优先调用可选的 OpenAI 兼容 LLM 生成更高质量的中文标题与总结；
 * 未配置 LLM_API_KEY 或调用失败时自动降级到本地确定性规则引擎。
 */
export async function summarizeTemplate(
  input: SummaryInput
): Promise<SummaryOutput> {
  const fallback = buildRuleSummary(input);
  const apiKey = process.env.LLM_API_KEY?.trim();
  if (!apiKey) {
    return fallback;
  }

  const baseUrl = (
    process.env.LLM_API_BASE_URL?.trim() || "https://api.openai.com/v1"
  ).replace(/\/+$/, "");
  const model = process.env.LLM_MODEL?.trim() || "gpt-4o-mini";

  try {
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content:
              "你是 MotionCopy 动效模板库的编辑助手。根据开源动效项目的结构化元数据，输出严格的 JSON：{\"title\":\"12-24字简体中文吸睛标题\",\"summary\":\"40-90字简体中文卖点与适用场景总结\",\"categories\":[\"从 文字排版、信息图解、界面演示、场景叙事、背景特效 中选1-2个\"],\"styleTags\":[\"2-4个视觉风格标签\"]}。",
          },
          {
            role: "user",
            content: JSON.stringify({
              repo: input.snapshot.repo.full_name,
              description: input.snapshot.repo.description,
              framework: input.framework,
              techStack: input.techStack,
              creativeIntent: input.creativeIntent,
              variables: input.variables.slice(0, 8),
              compositions: input.compositions.slice(0, 8),
              readmeExcerpt: (input.snapshot.files["README.md"] ?? "").slice(0, 1200),
            }),
          },
        ],
      }),
    });

    if (!res.ok) return fallback;
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const raw = data.choices?.[0]?.message?.content;
    if (!raw) return fallback;

    const parsed = JSON.parse(raw) as Partial<SummaryOutput>;
    const title = parsed.title?.trim() || fallback.title;
    return {
      title,
      summary: parsed.summary?.trim() || fallback.summary,
      categories:
        Array.isArray(parsed.categories) && parsed.categories.length > 0
          ? parsed.categories.slice(0, 4)
          : fallback.categories,
      styleTags:
        Array.isArray(parsed.styleTags) && parsed.styleTags.length > 0
          ? parsed.styleTags.slice(0, 5)
          : fallback.styleTags,
      remixPrompt: buildRemixPrompt(input, title),
      summarizedBy: "llm",
    };
  } catch {
    return fallback;
  }
}
