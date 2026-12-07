import type { MembershipTier } from "@/types/template";

export const TIER_RANK: Record<MembershipTier, number> = {
  free: 0,
  pro: 1,
  svip: 2,
};

export const TIER_META: Record<
  MembershipTier,
  {
    label: string;
    shortLabel: string;
    badgeClass: string;
    desc: string;
  }
> = {
  free: {
    label: "Free 免费版",
    shortLabel: "Free",
    badgeClass: "bg-[var(--mc-surface-muted)] text-[var(--mc-ink-muted)]",
    desc: "每日签到领积分 · 标准通道 1 并发",
  },
  pro: {
    label: "Pro 专业版",
    shortLabel: "Pro",
    badgeClass: "bg-indigo-600 text-white",
    desc: "高优通道 2 并发 · 1.5x 签到 · 每月免费补签",
  },
  svip: {
    label: "SVIP 旗舰版",
    shortLabel: "SVIP",
    badgeClass: "bg-[var(--mc-ink)] text-[var(--mc-surface)]",
    desc: "极速快道 3 并发 · 全模型库 · 2.0x 签到翻倍",
  },
};

export function tierSatisfies(
  userTier: MembershipTier | undefined | null,
  requiredTier: MembershipTier | undefined | null
): boolean {
  const u = TIER_RANK[userTier ?? "free"] ?? 0;
  const r = TIER_RANK[requiredTier ?? "free"] ?? 0;
  return u >= r;
}

export function getTierLabel(tier: MembershipTier | string | undefined | null): string {
  if (tier === "svip") return "SVIP";
  if (tier === "pro") return "Pro";
  return "Free";
}

export function formatPriceCents(cents: number): string {
  const yuan = cents / 100;
  return Number.isInteger(yuan) ? `¥${yuan}` : `¥${yuan.toFixed(2)}`;
}

export function formatMembershipExpiry(
  tier: MembershipTier,
  expiresAt: string | null | undefined
): string {
  if (tier === "free") return "未开通付费会员";
  if (!expiresAt) return "永久有效";
  const d = new Date(expiresAt);
  if (Number.isNaN(d.getTime())) return "永久有效";
  const diffDays = Math.ceil((d.getTime() - Date.now()) / (86400 * 1000));
  const dateText = d.toLocaleDateString("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  if (diffDays <= 0) return `已到期（${dateText}）`;
  return `有效期至 ${dateText}（剩余 ${diffDays} 天）`;
}

export const CREDIT_BIZ_TYPE_LABELS: Record<string, string> = {
  register_bonus: "注册赠送",
  daily_checkin: "每日签到",
  streak_bonus: "连签奖励",
  makeup_checkin: "补签",
  redeem_code: "卡密兑换",
  plan_purchase: "套餐到账",
  workbench_consume: "创作消耗",
  workbench_refund: "失败退还",
  admin_adjust: "后台调整",
  system: "系统流水",
};

export const ORDER_STATUS_META: Record<string, { label: string; cls: string }> = {
  pending: { label: "待支付", cls: "bg-amber-500/15 text-amber-700" },
  paid: { label: "已支付待履约", cls: "bg-sky-500/15 text-sky-700" },
  completed: { label: "已完成", cls: "bg-emerald-500/15 text-emerald-700" },
  cancelled: { label: "已取消", cls: "bg-[var(--mc-surface-muted)] text-[var(--mc-ink-muted)]" },
  refunded: { label: "已退款", cls: "bg-rose-500/15 text-rose-700" },
};
