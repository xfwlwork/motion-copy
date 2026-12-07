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
export type MembershipTier = "free" | "pro" | "svip";
export type SpeedTier = "fast" | "svip" | "turbo";

export interface UserPublic {
  id: number;
  username: string;
  email: string;
  role: UserRole;
  membership_tier: MembershipTier;
  membership_expires_at?: string | null;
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
  username?: string;
  delta: number;
  balance_after: number;
  biz_type?: string;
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
  minMembershipTier?: MembershipTier;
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
export type DirectorAspectRatio = "16:9" | "9:16" | "1:1";

export interface MotionStylePreset {
  id: string;
  name: string;
  category: string;
  defaultAccent: string;
  defaultBg: string;
  defaultAspectRatio: DirectorAspectRatio;
  description: string;
  sampleScript: string;
  previewPalette: string[];
  invariants?: {
    visualStyle: string;
    paletteRule: string;
    typographyRule: string;
    motionCurve: string;
    forbidden: string[];
  };
  motionMd: string;
}

export type ShotSlotDef =
  | { type: "text"; label: string; default: string; maxLength?: number }
  | { type: "color"; label: string; default: string }
  | { type: "number"; label: string; default: number; min: number; max: number; step?: number }
  | { type: "boolean"; label: string; default: boolean };

export interface DirectorShotSpec {
  id: string;
  index: number;
  title: string;
  startSec: number;
  durationSec: number;
  transitionIn: "cut" | "fade" | "wipe" | "zoom";
  visualBrief: string;
  narrationText: string;
  status: "pending" | "generating" | "ready" | "failed";
  errorMessage?: string | null;
  revision: number;
  code: string;
  slots: Record<string, ShotSlotDef>;
  overrides: Record<string, string | number | boolean>;
}

export interface DirectorFilmSpec {
  version: 2;
  engineMode: "director";
  globalTitle: string;
  aspectRatio: DirectorAspectRatio;
  resolution?: VideoResolution;
  width: number;
  height: number;
  fps: number;
  totalDurationSec: number;
  watermark: boolean;
  motionStyleId: string;
  motionStyleName: string;
  brandKitSnapshot?: {
    name: string;
    bg: string;
    surface: string;
    primary: string;
    accent: string;
    text: string;
    logoUrl?: string | null;
  };
  generatedBy?: "llm" | "rule";
  llmModel?: string | null;
  shots: DirectorShotSpec[];
}

export type AnyWorkbenchSpec = WorkbenchSceneSpec | DirectorFilmSpec;

export function isDirectorTemplateId(templateId: string | null | undefined): boolean {
  return Boolean(templateId && templateId.startsWith("director:"));
}

export function isDirectorFilmSpec(
  spec: AnyWorkbenchSpec | null | undefined
): spec is DirectorFilmSpec {
  return Boolean(
    spec &&
      typeof spec === "object" &&
      (spec as DirectorFilmSpec).engineMode === "director" &&
      Array.isArray((spec as DirectorFilmSpec).shots)
  );
}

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

export interface WorkbenchModelOption {
  id: number;
  name: string;
  providerLabel: string;
  minMembershipTier: MembershipTier;
  isDefault: boolean;
  description: string;
}

export interface AdminLlmModelRecord {
  id: number;
  name: string;
  provider_label: string;
  base_url: string;
  has_api_key: boolean;
  api_key_masked: string;
  model_id: string;
  min_membership_tier: MembershipTier;
  is_enabled: boolean;
  is_default: boolean;
  sort_order: number;
  timeout_seconds: number;
  description: string;
  last_test_status: "untested" | "ok" | "error" | string;
  last_test_latency_ms: number | null;
  last_test_message: string | null;
  last_tested_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface AdminLlmModelTestResult {
  ok: boolean;
  latency_ms: number;
  model_id: string;
  reply_preview: string | null;
  error: string | null;
}

export interface AdminAiPromptRecord {
  key: "script_writer" | "scene_storyboard" | string;
  name: string;
  description: string;
  system_prompt: string;
  default_prompt: string;
  is_customized: boolean;
  updated_by: string | null;
  updated_at: string | null;
}

export interface AdminAiPromptTestResult {
  ok: boolean;
  latency_ms: number;
  generated_by: "llm" | "rule";
  model_name: string | null;
  script_text: string | null;
  recommended_template_id: string | null;
  recommended_accent: string | null;
  reason: string | null;
  scenes: WorkbenchScene[] | null;
  total_duration_sec: number | null;
  error: string | null;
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
  template_id: WorkbenchTemplateId | (string & {});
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
  scene_spec: AnyWorkbenchSpec | null;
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

export interface StreakMilestone {
  days: number;
  bonus: number;
}

export interface PointsRuleConfig {
  register_bonus_credits: number;
  daily_checkin_base_credits: number;
  pro_checkin_multiplier: number;
  svip_checkin_multiplier: number;
  streak_milestones: StreakMilestone[];
  makeup_cost_credits: number;
  free_monthly_makeup_quota: number;
  pro_monthly_makeup_quota: number;
  svip_monthly_makeup_quota: number;
  updated_by?: string | null;
  updated_at?: string | null;
}

export interface CheckinCalendarResponse {
  month: string;
  today: string;
  timezone: string;
  days_in_month: number;
  checked_days: number[];
  makeup_days: number[];
  checked_today: boolean;
  current_streak: number;
  month_total_days: number;
  expected_today_credits: number;
  base_credits: number;
  tier_multiplier: number;
  next_milestone: StreakMilestone | null;
  milestones: StreakMilestone[];
  makeup_cost_credits: number;
  monthly_free_makeup_quota: number;
  monthly_free_makeup_used: number;
  monthly_free_makeup_remaining: number;
  redis_mode: string;
}

export interface CheckinActionResponse {
  ok: boolean;
  already_checked: boolean;
  checkin_date: string;
  is_makeup: boolean;
  base_credits: number;
  bonus_credits: number;
  makeup_cost: number;
  net_credits: number;
  streak_days: number;
  milestone_triggered: StreakMilestone | null;
  balance_after: number;
  calendar: CheckinCalendarResponse;
}

export interface MembershipPlanRecord {
  id: number;
  code: string;
  name: string;
  plan_type: "membership" | "credit_pack" | string;
  target_tier: MembershipTier;
  duration_days: number;
  bonus_credits: number;
  price_cents: number;
  badge: string | null;
  description: string;
  features: string[];
  is_enabled: boolean;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface TierBenefitItem {
  tier: MembershipTier;
  label: string;
  concurrency: number;
  channels: string[];
  models: string;
  checkinMultiplier: number;
  dailyCheckinCredits: number;
  monthlyFreeMakeup: number;
}

export interface RedisHealthInfo {
  mode: "redis" | "fallback_memory" | string;
  connected: boolean;
  configured: boolean;
  lastError: string | null;
}

export interface MembershipOverviewResponse {
  membership_tier: MembershipTier;
  membership_expires_at: string | null;
  credits: number;
  benefits: TierBenefitItem[];
  plans: MembershipPlanRecord[];
  rules: PointsRuleConfig;
  checkin: CheckinCalendarResponse;
  redis: RedisHealthInfo;
}

export interface RedemptionCodeRecord {
  id: number;
  code: string;
  batch_no: string;
  reward_type: "credits" | "membership" | "bundle" | string;
  credits_amount: number;
  membership_tier: MembershipTier | null;
  membership_days: number;
  max_uses: number;
  used_count: number;
  status: "active" | "used" | "disabled" | string;
  expires_at: string | null;
  created_by: string;
  used_by_user_id: number | null;
  used_by_username: string | null;
  used_at: string | null;
  note: string | null;
  created_at: string;
}

export interface MembershipOrderRecord {
  id: number;
  order_no: string;
  user_id: number;
  username?: string | null;
  plan_id: number | null;
  plan_name: string;
  source: "payment" | "redeem_code" | "admin_grant" | string;
  payment_provider: string | null;
  external_trade_no: string | null;
  status: "pending" | "paid" | "completed" | "cancelled" | "refunded" | string;
  target_tier: MembershipTier | null;
  duration_days: number;
  credits_delta: number;
  amount_cents: number;
  expires_after: string | null;
  redemption_code: string | null;
  remark: string | null;
  paid_at: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface CreditLogsPageResponse {
  credits: number;
  membership_tier: MembershipTier;
  membership_expires_at: string | null;
  summary: {
    total_earned: number;
    total_spent: number;
    month_earned: number;
    month_spent: number;
  };
  total: number;
  page: number;
  page_size: number;
  total_pages: number;
  items: CreditLogRecord[];
}

export interface AdminMembershipOverviewResponse {
  redis: RedisHealthInfo;
  checkin: {
    today_date: string;
    today_dau: number;
    yesterday_dau: number;
    redis_mode: string;
  };
  tiers: {
    free: number;
    pro: number;
    svip: number;
  };
  credits: {
    total_balance: number;
    total_issued: number;
    total_consumed: number;
  };
  codes: {
    active: number;
    used: number;
  };
  orders: {
    pending: number;
    completed: number;
  };
}
