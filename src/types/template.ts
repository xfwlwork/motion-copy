export type MotionFramework =
  | "hyperframes"
  | "remotion"
  | "motion-canvas"
  | "threejs"
  | "web-animation";

export const MOTION_CATEGORIES = [
  "文字排版",
  "信息图解",
  "界面演示",
  "场景叙事",
  "背景特效",
] as const;

export type MotionCategory = (typeof MOTION_CATEGORIES)[number];

export type MediaStatus = "ready" | "external_only" | "pending_render";

export type MediaKind = "video" | "gif" | "image" | "none";

export interface TemplateVariableOption {
  value: string;
  label: string;
}

export interface TemplateVariable {
  id: string;
  type: "boolean" | "number" | "string" | "enum" | "color" | "unknown";
  label: string;
  defaultValue?: string | number | boolean;
  min?: number;
  max?: number;
  step?: number;
  options?: TemplateVariableOption[];
  description?: string;
}

export interface TemplateComposition {
  id: string;
  name: string;
  durationSec?: number;
  fps?: number;
  width?: number;
  height?: number;
  sourceFile?: string;
  trackKind?: string;
}

export interface TemplateMedia {
  status: MediaStatus;
  kind: MediaKind;
  /** 本地已采集缓存的媒体路径（相对于 public/，例如 /media/xxx.mp4） */
  localPath?: string;
  /** 原始远程地址（来自 README / Releases / 仓库内媒体） */
  sourceUrl?: string;
  /** 封面图（如有） */
  posterUrl?: string;
  /** 媒体实际像素宽度（用于瀑布流预留比例，避免布局跳动） */
  width?: number;
  /** 媒体实际像素高度 */
  height?: number;
  /** 无现成视频时的标准本地/CI 渲染命令 */
  renderCommand?: string;
  /** 渲染说明 */
  note?: string;
}

export interface TemplateRecord {
  /** 唯一标识，例如 nolangz--popup-book-constraints */
  slug: string;
  /** GitHub 仓库全名，如 owner/repo */
  repoFullName: string;
  repoUrl: string;
  homepage?: string | null;
  author: {
    login: string;
    avatarUrl?: string;
    profileUrl?: string;
  };
  /** 面向创作者的总结标题 */
  title: string;
  /** 原始仓库标题/名称 */
  originalName: string;
  /** 一句话核心亮点/总结 */
  summary: string;
  /** 从 BRIEF.md / README.md 抽离的创作思路或适用说明 */
  creativeIntent?: string;
  framework: MotionFramework;
  /** 使用到的动效/渲染库，如 Three.js、GSAP、Tailwind、React */
  techStack: string[];
  /** 场景分类标签 */
  categories: string[];
  /** 风格标签 */
  styleTags: string[];
  /** 宽高比，如 16:9 / 9:16 / 1:1 */
  aspectRatio?: string;
  width?: number;
  height?: number;
  durationSec?: number;
  fps?: number;
  language?: string;
  /** 开源协议 SPDX ID，如 MIT、Apache-2.0，null 表示仓库未声明协议 */
  license: string | null;
  stars: number;
  defaultBranch: string;
  /** 关键入口文件与结构清单 */
  entryFiles: string[];
  /** 可替换/可调节参数（如 HyperFrames data-composition-variables 或 Remotion Props） */
  variables: TemplateVariable[];
  /** 子合成/轨道/多模板清单 */
  compositions: TemplateComposition[];
  /** 音轨、字体、脚本等附属特征 */
  tracks: {
    hasCaptions: boolean;
    hasAudio: boolean;
    audioFiles: string[];
    customFonts: string[];
  };
  /** 效果视频与媒体采集状态 */
  media: TemplateMedia;
  /** 一键复制给 AI（Claude Code / Cursor 等）直接 Remix 的结构化提示词 */
  remixPrompt: string;
  /** 本地运行与渲染命令 */
  commands: {
    dev?: string;
    render?: string;
    install?: string;
  };
  /** 摘要生成模式：llm 表示由大模型总结，rule 表示由确定性规则引擎生成 */
  summarizedBy: "llm" | "rule";
  repoUpdatedAt: string;
  ingestedAt: string;
  /** V1.0 后台审核与精选元数据 */
  reviewStatus?: "pending" | "published" | "rejected";
  reviewNote?: string | null;
  isFeatured?: boolean;
  reviewedBy?: string | null;
  reviewedAt?: string | null;
}

export interface TemplateDatabase {
  version: number;
  updatedAt: string;
  items: TemplateRecord[];
}

export type UserRole = "admin" | "editor" | "user";
export type MembershipTier = "free" | "svip";
export type SpeedTier = "fast" | "svip" | "turbo";

export interface UserPublic {
  id: number;
  username: string;
  email: string;
  role: UserRole;
  membership_tier: MembershipTier;
  credits: number;
  permissions: string[];
  is_active: boolean;
  theme_preset: string;
  accent_color: string | null;
  default_ai_tool: string;
  created_at: string;
  last_login_at: string | null;
}

export interface RemixDraftRecord {
  id: number;
  template_slug: string;
  template_title: string;
  name: string;
  config: Record<string, unknown>;
  generated_prompt: string;
  created_at: string;
  updated_at: string;
}

export interface CrawlerRuleRecord {
  id: number;
  rule_type: "seed_repo" | "search_query";
  value: string;
  enabled: boolean;
  auto_publish: boolean;
  note: string | null;
  created_at: string;
}

export interface CrawlJobLogRecord {
  id: number;
  job_id: number;
  level: "INFO" | "SUCCESS" | "WARN" | "ERROR" | string;
  stage: string;
  target: string | null;
  message: string;
  created_at: string;
}

export interface CrawlJobItemRecord {
  id: number;
  job_id: number;
  repo_full_name: string;
  template_slug: string | null;
  template_title: string | null;
  framework: string | null;
  outcome: "created" | "updated" | "skipped" | "failed" | string;
  review_status: string | null;
  media_status: string | null;
  duration_ms: number;
  message: string;
  created_at: string;
}

export interface CrawlJobRecord {
  id: number;
  trigger_type: "single" | "batch" | "scheduled" | string;
  target: string;
  status:
    | "queued"
    | "running"
    | "success"
    | "partial"
    | "failed"
    | "cancelled"
    | "interrupted"
    | string;
  current_stage: string;
  current_target: string | null;
  total_found: number;
  processed_count: number;
  created_count: number;
  updated_count: number;
  skipped_count: number;
  failed_count: number;
  progress_percent: number;
  auto_publish: boolean;
  skip_existing: boolean;
  max_limit: number;
  schedule_id: number | null;
  log_text: string;
  triggered_by: string;
  started_at: string;
  finished_at: string | null;
}

export interface CrawlJobDetailRecord extends CrawlJobRecord {
  logs: CrawlJobLogRecord[];
  items: CrawlJobItemRecord[];
}

export interface CrawlerScheduleRecord {
  id: number;
  name: string;
  enabled: boolean;
  interval_minutes: number;
  max_limit: number;
  auto_publish: boolean;
  skip_existing: boolean;
  next_run_at: string | null;
  last_run_at: string | null;
  last_job_id: number | null;
  created_at: string;
  updated_at: string;
}

export interface CreditLogRecord {
  id: number;
  user_id: number;
  delta: number;
  balance_after: number;
  reason: string;
  job_id: number | null;
  operator: string;
  created_at: string;
}

export type WorkbenchTemplateId =
  | "popup-quote"
  | "data-pulse"
  | "tiktok-kinetic"
  | "split-comparison"
  | "story-timeline"
  | "audiogram-wave"
  | "pixel-dialogue";

export interface WorkbenchTemplatePreset {
  id: WorkbenchTemplateId;
  name: string;
  category: string;
  aspectRatio: string;
  width: number;
  height: number;
  fps: number;
  defaultAccent: string;
  description: string;
  sampleScript: string;
}

export interface WorkbenchTierPreset {
  id: SpeedTier;
  label: string;
  credits: number;
  priority: number;
  requiresSvip: boolean;
  resolution: string;
  badge: string;
  desc: string;
}

export interface WorkbenchScene {
  id: string;
  index: number;
  startSec: number;
  durationSec: number;
  kicker: string;
  headline: string;
  subtitle: string;
  highlight: string;
  metricValue: string;
  metricPercent: number;
  /** split-comparison 双栏对比专用可选字段 */
  leftLabel?: string;
  leftText?: string;
  rightLabel?: string;
  rightText?: string;
}

export type VideoResolution = "480p" | "720p" | "1080p";

export interface WorkbenchResolutionOption {
  id: VideoResolution;
  label: string;
  desc: string;
}

export interface WorkbenchDurationOption {
  id: string;
  label: string;
  seconds: number | null;
}

export interface WorkbenchSceneSpec {
  version: number;
  templateId: WorkbenchTemplateId;
  templateName: string;
  aspectRatio: string;
  resolution?: VideoResolution;
  targetDurationSec?: number | null;
  designWidth?: number;
  designHeight?: number;
  width: number;
  height: number;
  fps: number;
  totalDurationSec: number;
  accentColor: string;
  watermark: boolean;
  referenceImageUrl: string | null;
  globalTitle: string;
  generatedBy?: "llm" | "rule";
  llmModel?: string;
  scenes: WorkbenchScene[];
}

export interface WorkbenchAiScriptResponse {
  script_text: string;
  recommended_template_id: WorkbenchTemplateId;
  recommended_accent: string;
  reason: string;
  generated_by: "llm" | "rule";
  llm_model: string | null;
}

export interface WorkbenchJobRecord {
  id: number;
  user_id: number;
  template_id: WorkbenchTemplateId;
  template_name: string;
  speed_tier: SpeedTier;
  priority: number;
  credits_cost: number;
  credits_refunded: boolean;
  script_text: string;
  reference_image_url: string | null;
  accent_color: string | null;
  status: "queued" | "processing" | "completed" | "failed" | string;
  stage_label: string;
  progress_percent: number;
  queue_position: number;
  has_spec?: boolean;
  scene_spec: WorkbenchSceneSpec | null;
  error_message: string | null;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
  updated_at: string;
}

export interface WorkbenchJobListResponse {
  total: number;
  page: number;
  page_size: number;
  total_pages: number;
  active_count: number;
  items: WorkbenchJobRecord[];
}

export type WorkModerationStatus = "normal" | "featured" | "hidden";

export interface AdminWorkRecord {
  id: number;
  user_id: number;
  author_username: string;
  author_email: string;
  author_tier: MembershipTier;
  template_id: WorkbenchTemplateId;
  template_name: string;
  speed_tier: SpeedTier;
  credits_cost: number;
  credits_refunded: boolean;
  script_text: string;
  reference_image_url: string | null;
  accent_color: string | null;
  status: "queued" | "processing" | "completed" | "failed" | string;
  stage_label: string;
  progress_percent: number;
  moderation_status: WorkModerationStatus;
  admin_note: string | null;
  scene_spec: WorkbenchSceneSpec | null;
  error_message: string | null;
  created_at: string;
  finished_at: string | null;
  updated_at: string;
}
