import type { TemplateRecord, TemplateVariable } from "@/types/template";

export type TargetAiTool = "claude-code" | "cursor" | "generic";
export type TargetAspect = "default" | "16:9" | "9:16" | "1:1";
export type TargetCaptions = "default" | "on" | "off";

export interface RemixConfig {
  topic: string;
  aspect: TargetAspect;
  captions: TargetCaptions;
  useCustomColors: boolean;
  primaryColor: string;
  accentColor: string;
  variableOverrides: Record<string, string | number | boolean>;
  tool: TargetAiTool;
}

export interface VariableDiffItem {
  variable: TemplateVariable;
  from: string;
  to: string;
}

export const COLOR_PRESETS = [
  { id: "default", label: "保留原配色", primary: "", accent: "", useCustom: false },
  { id: "warm-lime", label: "暖纸酸橙", primary: "#181818", accent: "#C5F038", useCustom: true },
  { id: "studio-dark", label: "极简暗黑", primary: "#0F172A", accent: "#38BDF8", useCustom: true },
  { id: "editorial", label: "杂志朱砂", primary: "#1C1917", accent: "#EA580C", useCustom: true },
] as const;

export function createDefaultRemixConfig(
  template: TemplateRecord,
  savedPrefs?: Partial<Pick<RemixConfig, "tool" | "useCustomColors" | "primaryColor" | "accentColor">>
): RemixConfig {
  const variableOverrides: Record<string, string | number | boolean> = {};
  for (const v of template.variables) {
    if (v.defaultValue !== undefined) {
      variableOverrides[v.id] = v.defaultValue;
    } else if (v.type === "boolean") {
      variableOverrides[v.id] = true;
    } else if (v.type === "number") {
      variableOverrides[v.id] = v.min ?? 1;
    } else if (v.type === "enum" && v.options && v.options.length > 0) {
      variableOverrides[v.id] = v.options[0].value;
    } else {
      variableOverrides[v.id] = "";
    }
  }

  return {
    topic: "",
    aspect: "default",
    captions: "default",
    useCustomColors: savedPrefs?.useCustomColors ?? false,
    primaryColor: savedPrefs?.primaryColor || "#181818",
    accentColor: savedPrefs?.accentColor || "#C5F038",
    variableOverrides,
    tool: savedPrefs?.tool ?? "claude-code",
  };
}

export function getVariableDiffs(
  template: TemplateRecord,
  overrides: Record<string, string | number | boolean>
): VariableDiffItem[] {
  const diffs: VariableDiffItem[] = [];
  for (const v of template.variables) {
    const current = overrides[v.id];
    if (current === undefined) continue;
    const def = v.defaultValue;
    if (String(current) !== String(def ?? "")) {
      diffs.push({
        variable: v,
        from: def !== undefined ? String(def) : "未设置",
        to: String(current),
      });
    }
  }
  return diffs;
}

/**
 * 实时生成成品级 AI Remix Prompt：
 * - 不含任何【】占位符
 * - 仅写入用户实际调整过的参数 Diff，节省 Token 且更精准
 * - 按目标工具（Claude Code / Cursor / 通用）输出最贴合的执行步骤
 */
export function buildFinishedRemixPrompt(
  template: TemplateRecord,
  config: RemixConfig
): { prompt: string; changedCount: number; diffs: VariableDiffItem[] } {
  const diffs = getVariableDiffs(template, config.variableOverrides);
  const lines: string[] = [];

  // 1. 按目标 AI 工具定制开头执行指令
  if (config.tool === "claude-code") {
    lines.push(
      `请直接使用终端工具克隆开源动效模板「${template.title}」（${template.repoUrl}），安装依赖后按下方要求完成内容 Remix 并启动本地预览：`
    );
  } else if (config.tool === "cursor") {
    lines.push(
      `请基于当前工作区中的开源动效模板「${template.title}」（源仓库：${template.repoUrl}），按以下精确规格修改源码并保持原有动效质感：`
    );
  } else {
    lines.push(
      `请基于开源动效模板「${template.title}」（${template.repoUrl}）的视觉结构与动画节奏，帮我直接改写并生成我的定制版本：`
    );
  }

  lines.push("");

  // 2. 模板工程基线信息
  const specParts = [
    `框架 ${template.framework}`,
    template.techStack.length > 0 ? template.techStack.slice(0, 4).join(" / ") : "",
    template.width && template.height ? `原始规格 ${template.width}×${template.height}` : "",
    template.durationSec ? `时长 ${template.durationSec}s` : "",
  ].filter(Boolean);
  lines.push(`## 模板基线`);
  lines.push(`- 仓库：${template.repoUrl}`);
  lines.push(`- 技术栈：${specParts.join(" · ")}`);
  if (template.entryFiles.length > 0) {
    lines.push(`- 核心入口：${template.entryFiles.slice(0, 5).map((f) => `\`${f}\``).join("、")}`);
  }
  if (template.compositions.length > 0) {
    lines.push(
      `- 合成/轨道：${template.compositions.map((c) => `\`${c.id}\``).join("、")}`
    );
  }

  // 3. 用户定制要求（无任何占位符）
  lines.push("");
  lines.push(`## 本次 Remix 定制要求`);

  const trimmedTopic = config.topic.trim();
  if (trimmedTopic) {
    lines.push(`- 替换主题与核心文案：${trimmedTopic}`);
  } else {
    lines.push(
      `- 内容策略：先保留当前示例文案结构完成可运行验证，并将所有可替换文本集中抽离到顶部常量方便我二次替换。`
    );
  }

  if (config.aspect !== "default") {
    const dimMap: Record<Exclude<TargetAspect, "default">, string> = {
      "16:9": "1920×1080（横屏 16:9）",
      "9:16": "1080×1920（竖屏 9:16，适配短视频）",
      "1:1": "1080×1080（方形 1:1）",
    };
    lines.push(`- 输出画幅：调整为 ${dimMap[config.aspect]}，并同步适配排版安全边距`);
  } else if (template.aspectRatio) {
    lines.push(`- 输出画幅：保持原模板 ${template.aspectRatio} 比例`);
  }

  if (config.captions === "on") {
    lines.push(`- 字幕输出：开启字幕烧录并确保中文字体清晰可读`);
  } else if (config.captions === "off") {
    lines.push(`- 字幕输出：关闭画面内烧录字幕，输出干净底片（Clean Plate）`);
  }

  if (config.useCustomColors) {
    lines.push(
      `- 品牌配色：主色替换为 \`${config.primaryColor}\`，强调/高亮色替换为 \`${config.accentColor}\`，确保文字与背景对比度清晰`
    );
  } else {
    lines.push(`- 品牌配色：保持原模板默认配色方案`);
  }

  // 4. 参数 Diff（只输出变更项）
  if (diffs.length > 0) {
    lines.push("");
    lines.push(`## 参数调整清单（仅列出相对默认值的变更）`);
    for (const d of diffs) {
      lines.push(
        `- \`${d.variable.id}\`（${d.variable.label}）：从 \`${d.from}\` 调整为 \`${d.to}\``
      );
    }
  } else if (template.variables.length > 0) {
    lines.push(
      `- 模板参数：全部沿用原模板内置默认值（共 ${template.variables.length} 项：${template.variables
        .slice(0, 5)
        .map((v) => `\`${v.id}\``)
        .join("、")}${template.variables.length > 5 ? " 等" : ""}）`
    );
  }

  // 5. 交付动作
  lines.push("");
  if (config.tool === "claude-code") {
    const devCmd = template.commands.dev?.split("#")[0].trim() || "npm run dev";
    const renderCmd = template.commands.render?.split("#")[0].trim();
    lines.push(`## 执行与验证步骤`);
    lines.push(`1. 执行 \`git clone ${template.repoUrl}.git\` 并安装依赖；`);
    lines.push(`2. 按上述定制要求修改对应组件、变量与样式文件；`);
    lines.push(
      `3. 运行 \`${devCmd}\` 验证画面与动效无报错${renderCmd ? `，确认后可运行 \`${renderCmd}\` 导出成片` : ""}。`
    );
  } else if (config.tool === "cursor") {
    lines.push(`## 交付要求`);
    lines.push(
      `仅修改文案、配色和上述参数相关的最小文件集，保留原有时间轴与动画曲线，修改后告诉我预览启动命令与改动文件清单。`
    );
  } else {
    lines.push(`## 交付要求`);
    lines.push(
      `请输出完整可运行的代码改动说明，并标明需要替换的素材路径与本地渲染命令。`
    );
  }

  let changedCount = diffs.length;
  if (trimmedTopic) changedCount += 1;
  if (config.aspect !== "default") changedCount += 1;
  if (config.captions !== "default") changedCount += 1;
  if (config.useCustomColors) changedCount += 1;

  return {
    prompt: lines.join("\n"),
    changedCount,
    diffs,
  };
}
