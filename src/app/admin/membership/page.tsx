"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  Ban,
  CalendarCheck2,
  CheckCircle2,
  Coins,
  Copy,
  Crown,
  KeyRound,
  Loader2,
  Plus,
  ReceiptText,
  Save,
  Search,
  Settings2,
  ShieldAlert,
  Trash2,
  XCircle,
  Zap,
} from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { apiFetch } from "@/lib/api-client";
import {
  CREDIT_BIZ_TYPE_LABELS,
  formatPriceCents,
  getTierLabel,
  ORDER_STATUS_META,
} from "@/lib/membership";
import { AdminPagination } from "@/components/AdminPagination";
import { ThemedSelect } from "@/components/ThemedSelect";
import type {
  AdminMembershipOverviewResponse,
  CreditLogRecord,
  MembershipOrderRecord,
  MembershipPlanRecord,
  PointsRuleConfig,
  RedemptionCodeRecord,
  StreakMilestone,
} from "@/types/template";

type SubTab = "rules" | "codes" | "orders" | "ledger";

export default function AdminMembershipPage() {
  const { hasPermission } = useAuth();
  const [subTab, setSubTab] = useState<SubTab>("rules");
  const [overview, setOverview] =
    useState<AdminMembershipOverviewResponse | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // 1. 规则配置状态
  const [rules, setRules] = useState<PointsRuleConfig | null>(null);
  const [savingRules, setSavingRules] = useState(false);

  // 2. 卡密管理状态
  const [codes, setCodes] = useState<RedemptionCodeRecord[]>([]);
  const [codesTotal, setCodesTotal] = useState(0);
  const [codesPage, setCodesPage] = useState(1);
  const [codesPageSize, setCodesPageSize] = useState(15);
  const [codesTotalPages, setCodesTotalPages] = useState(1);
  const [codeStatusFilter, setCodeStatusFilter] = useState("all");
  const [codeQ, setCodeQ] = useState("");
  const [batchForm, setBatchForm] = useState({
    reward_type: "bundle" as "credits" | "membership" | "bundle",
    credits_amount: 100,
    membership_tier: "pro" as "pro" | "svip",
    membership_days: 30,
    count: 5,
    prefix: "MC",
    expires_in_days: 90,
    note: "活动发放卡密",
  });
  const [generatingCodes, setGeneratingCodes] = useState(false);
  const [lastBatchCodes, setLastBatchCodes] = useState<string[]>([]);

  // 3. 套餐与订单状态
  const [plans, setPlans] = useState<MembershipPlanRecord[]>([]);
  const [orders, setOrders] = useState<MembershipOrderRecord[]>([]);
  const [ordersTotal, setOrdersTotal] = useState(0);
  const [ordersPage, setOrdersPage] = useState(1);
  const [ordersPageSize, setOrdersPageSize] = useState(15);
  const [ordersTotalPages, setOrdersTotalPages] = useState(1);
  const [orderStatusFilter, setOrderStatusFilter] = useState("all");
  const [orderSourceFilter, setOrderSourceFilter] = useState("all");
  const [orderQ, setOrderQ] = useState("");

  // 4. 全站积分流水审计状态
  const [ledger, setLedger] = useState<CreditLogRecord[]>([]);
  const [ledgerTotal, setLedgerTotal] = useState(0);
  const [ledgerPage, setLedgerPage] = useState(1);
  const [ledgerPageSize, setLedgerPageSize] = useState(20);
  const [ledgerTotalPages, setLedgerTotalPages] = useState(1);
  const [ledgerBizType, setLedgerBizType] = useState("all");
  const [ledgerDirection, setLedgerDirection] = useState("all");
  const [ledgerQ, setLedgerQ] = useState("");

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((c) => (c === msg ? null : c)), 2500);
  }, []);

  const loadOverview = useCallback(async () => {
    try {
      const data = await apiFetch<AdminMembershipOverviewResponse>(
        "/admin/membership/overview"
      );
      setOverview(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "加载会员运营概览失败");
    }
  }, []);

  const loadRules = useCallback(async () => {
    try {
      const data = await apiFetch<PointsRuleConfig>("/admin/membership/rules");
      setRules(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "加载签到规则失败");
    }
  }, []);

  const loadCodes = useCallback(async () => {
    try {
      const params = new URLSearchParams({
        status: codeStatusFilter,
        page: String(codesPage),
        page_size: String(codesPageSize),
      });
      if (codeQ.trim()) params.set("q", codeQ.trim());
      const res = await apiFetch<{
        total: number;
        page: number;
        total_pages: number;
        items: RedemptionCodeRecord[];
      }>(`/admin/membership/codes?${params.toString()}`);
      setCodes(res.items);
      setCodesTotal(res.total);
      setCodesTotalPages(res.total_pages);
      if (res.page !== codesPage) setCodesPage(res.page);
    } catch (err) {
      setError(err instanceof Error ? err.message : "加载卡密列表失败");
    }
  }, [codeStatusFilter, codeQ, codesPage, codesPageSize]);

  const loadPlansAndOrders = useCallback(async () => {
    try {
      const params = new URLSearchParams({
        status: orderStatusFilter,
        source: orderSourceFilter,
        page: String(ordersPage),
        page_size: String(ordersPageSize),
      });
      if (orderQ.trim()) params.set("q", orderQ.trim());
      const [plansRes, ordersRes] = await Promise.all([
        apiFetch<{ items: MembershipPlanRecord[] }>("/admin/membership/plans"),
        apiFetch<{
          total: number;
          page: number;
          total_pages: number;
          items: MembershipOrderRecord[];
        }>(`/admin/membership/orders?${params.toString()}`),
      ]);
      setPlans(plansRes.items);
      setOrders(ordersRes.items);
      setOrdersTotal(ordersRes.total);
      setOrdersTotalPages(ordersRes.total_pages);
      if (ordersRes.page !== ordersPage) setOrdersPage(ordersRes.page);
    } catch (err) {
      setError(err instanceof Error ? err.message : "加载套餐与订单失败");
    }
  }, [orderStatusFilter, orderSourceFilter, orderQ, ordersPage, ordersPageSize]);

  const loadLedger = useCallback(async () => {
    try {
      const params = new URLSearchParams({
        biz_type: ledgerBizType,
        direction: ledgerDirection,
        page: String(ledgerPage),
        page_size: String(ledgerPageSize),
      });
      if (ledgerQ.trim()) params.set("q", ledgerQ.trim());
      const res = await apiFetch<{
        total: number;
        page: number;
        total_pages: number;
        items: CreditLogRecord[];
      }>(`/admin/credits/logs?${params.toString()}`);
      setLedger(res.items);
      setLedgerTotal(res.total);
      setLedgerTotalPages(res.total_pages);
      if (res.page !== ledgerPage) setLedgerPage(res.page);
    } catch (err) {
      setError(err instanceof Error ? err.message : "加载积分流水审计失败");
    }
  }, [ledgerBizType, ledgerDirection, ledgerQ, ledgerPage, ledgerPageSize]);

  useEffect(() => {
    if (!hasPermission("users:manage")) return;
    void loadOverview();
    void loadRules();
  }, [hasPermission, loadOverview, loadRules]);

  useEffect(() => {
    if (!hasPermission("users:manage")) return;
    if (subTab === "codes") void loadCodes();
    if (subTab === "orders") void loadPlansAndOrders();
    if (subTab === "ledger") void loadLedger();
  }, [hasPermission, subTab, loadCodes, loadPlansAndOrders, loadLedger]);

  if (!hasPermission("users:manage")) {
    return (
      <div className="rounded-3xl border border-[var(--mc-border)] bg-[var(--mc-surface)] p-8 text-center text-xs text-[var(--mc-ink-muted)]">
        <ShieldAlert className="mx-auto mb-2 h-8 w-8 text-amber-500" />
        当前角色无 `users:manage` 权限（仅超级管理员 `admin` 可配置会员与积分系统）。
      </div>
    );
  }

  async function handleSaveRules(e: React.FormEvent) {
    e.preventDefault();
    if (!rules) return;
    setSavingRules(true);
    setError(null);
    try {
      const saved = await apiFetch<PointsRuleConfig>("/admin/membership/rules", {
        method: "PATCH",
        body: JSON.stringify({
          register_bonus_credits: rules.register_bonus_credits,
          daily_checkin_base_credits: rules.daily_checkin_base_credits,
          pro_checkin_multiplier: rules.pro_checkin_multiplier,
          svip_checkin_multiplier: rules.svip_checkin_multiplier,
          streak_milestones: rules.streak_milestones,
          makeup_cost_credits: rules.makeup_cost_credits,
          free_monthly_makeup_quota: rules.free_monthly_makeup_quota,
          pro_monthly_makeup_quota: rules.pro_monthly_makeup_quota,
          svip_monthly_makeup_quota: rules.svip_monthly_makeup_quota,
        }),
      });
      setRules(saved);
      showToast("签到与积分规则已保存并同步刷新缓存");
    } catch (err) {
      setError(err instanceof Error ? err.message : "保存规则失败");
    } finally {
      setSavingRules(false);
    }
  }

  function updateMilestone(idx: number, patch: Partial<StreakMilestone>) {
    if (!rules) return;
    setRules({
      ...rules,
      streak_milestones: rules.streak_milestones.map((m, i) =>
        i === idx ? { ...m, ...patch } : m
      ),
    });
  }

  async function handleGenerateCodes(e: React.FormEvent) {
    e.preventDefault();
    setGeneratingCodes(true);
    setError(null);
    try {
      const payload = {
        reward_type: batchForm.reward_type,
        credits_amount:
          batchForm.reward_type === "membership" ? 0 : Number(batchForm.credits_amount),
        membership_tier:
          batchForm.reward_type === "credits" ? null : batchForm.membership_tier,
        membership_days:
          batchForm.reward_type === "credits" ? 0 : Number(batchForm.membership_days),
        count: Number(batchForm.count),
        prefix: batchForm.prefix.trim() || "MC",
        expires_in_days: batchForm.expires_in_days > 0 ? Number(batchForm.expires_in_days) : null,
        note: batchForm.note.trim() || null,
      };
      const res = await apiFetch<{
        batch_no: string;
        count: number;
        items: RedemptionCodeRecord[];
      }>("/admin/membership/codes/batch", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      setLastBatchCodes(res.items.map((i) => i.code));
      showToast(`已生成 ${res.count} 张兑换码（批次 ${res.batch_no}）`);
      await Promise.all([loadCodes(), loadOverview()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "批量生成卡密失败");
    } finally {
      setGeneratingCodes(false);
    }
  }

  async function handleDisableCode(id: number, code: string) {
    try {
      await apiFetch(`/admin/membership/codes/${id}/disable`, {
        method: "PATCH",
      });
      showToast(`已作废卡密 ${code}`);
      await Promise.all([loadCodes(), loadOverview()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "作废失败");
    }
  }

  async function handleTogglePlan(plan: MembershipPlanRecord) {
    try {
      await apiFetch(`/admin/membership/plans/${plan.id}`, {
        method: "PATCH",
        body: JSON.stringify({ is_enabled: !plan.is_enabled }),
      });
      showToast(`已${plan.is_enabled ? "下架" : "上架"}套餐「${plan.name}」`);
      await loadPlansAndOrders();
    } catch (err) {
      setError(err instanceof Error ? err.message : "更新套餐状态失败");
    }
  }

  async function handleFulfillOrder(orderNo: string) {
    try {
      await apiFetch(`/admin/membership/orders/${orderNo}/fulfill`, {
        method: "POST",
        body: JSON.stringify({ remark: "管理员后台确认收款并履约" }),
      });
      showToast(`订单 ${orderNo} 已履约到账`);
      await Promise.all([loadPlansAndOrders(), loadOverview()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "订单履约失败");
    }
  }

  async function handleCancelOrder(orderNo: string) {
    try {
      await apiFetch(`/admin/membership/orders/${orderNo}/cancel`, {
        method: "POST",
      });
      showToast(`已取消订单 ${orderNo}`);
      await Promise.all([loadPlansAndOrders(), loadOverview()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "取消订单失败");
    }
  }

  return (
    <div className="space-y-5">
      {toast && (
        <div className="fixed left-1/2 top-5 z-[60] flex -translate-x-1/2 items-center gap-2 rounded-full bg-[var(--mc-ink)] px-4 py-2 text-xs font-medium text-[var(--mc-surface)] shadow-xl">
          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
          <span>{toast}</span>
        </div>
      )}

      {error && (
        <div className="rounded-2xl border border-rose-300 bg-rose-50 px-4 py-2.5 text-xs text-rose-700">
          {error}
        </div>
      )}

      {/* 顶部运营看板 */}
      {overview && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="mc-card rounded-2xl p-4">
            <div className="flex items-center justify-between text-[11px] text-[var(--mc-ink-muted)]">
              <span className="inline-flex items-center gap-1">
                <Zap className="h-3.5 w-3.5 text-amber-500" />
                Bitmap 加速引擎
              </span>
              <span
                className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-bold ${
                  overview.redis.connected
                    ? "bg-emerald-500/15 text-emerald-700"
                    : "bg-amber-500/15 text-amber-700"
                }`}
              >
                {overview.redis.connected ? "Redis 已连接" : "内存降级"}
              </span>
            </div>
            <div className="mt-2 font-mono text-2xl font-black tabular-nums">
              {overview.checkin.today_dau}
              <span className="ml-1.5 text-xs font-medium text-[var(--mc-ink-muted)]">
                今日签到 DAU
              </span>
            </div>
            <div className="mt-1 font-mono text-[10px] text-[var(--mc-ink-muted)]">
              昨日 {overview.checkin.yesterday_dau} 人 · {overview.checkin.today_date}
            </div>
          </div>

          <div className="mc-card rounded-2xl p-4">
            <div className="flex items-center gap-1 text-[11px] text-[var(--mc-ink-muted)]">
              <Crown className="h-3.5 w-3.5 text-amber-500" />
              三档会员分布
            </div>
            <div className="mt-2 flex items-baseline gap-3 font-mono text-sm font-bold tabular-nums">
              <span>Free {overview.tiers.free}</span>
              <span className="text-indigo-600">Pro {overview.tiers.pro}</span>
              <span>SVIP {overview.tiers.svip}</span>
            </div>
            <div className="mt-1.5 text-[10px] text-[var(--mc-ink-muted)]">
              付费会员合计 {overview.tiers.pro + overview.tiers.svip} 人
            </div>
          </div>

          <div className="mc-card rounded-2xl p-4">
            <div className="flex items-center gap-1 text-[11px] text-[var(--mc-ink-muted)]">
              <Coins className="h-3.5 w-3.5 text-amber-500" />
              全站积分流动
            </div>
            <div className="mt-2 font-mono text-xl font-black tabular-nums">
              {overview.credits.total_balance}
              <span className="ml-1.5 text-xs font-medium text-[var(--mc-ink-muted)]">
                流通余额
              </span>
            </div>
            <div className="mt-1 font-mono text-[10px] text-[var(--mc-ink-muted)]">
              累计发放 +{overview.credits.total_issued} · 消耗 -
              {overview.credits.total_consumed}
            </div>
          </div>

          <div className="mc-card rounded-2xl p-4">
            <div className="flex items-center gap-1 text-[11px] text-[var(--mc-ink-muted)]">
              <KeyRound className="h-3.5 w-3.5 text-amber-500" />
              卡密与订单状态
            </div>
            <div className="mt-2 font-mono text-sm font-bold tabular-nums">
              有效卡密 {overview.codes.active} / 已用 {overview.codes.used}
            </div>
            <div className="mt-1.5 font-mono text-[10px] text-[var(--mc-ink-muted)]">
              待履约订单 {overview.orders.pending} · 已完成 {overview.orders.completed}
            </div>
          </div>
        </div>
      )}

      {/* 子 Tab 切换 */}
      <div className="flex flex-wrap gap-2">
        {[
          { id: "rules", label: "签到与积分规则", icon: Settings2 },
          { id: "codes", label: "卡密 / 兑换码", icon: KeyRound },
          { id: "orders", label: "套餐与订单", icon: ReceiptText },
          { id: "ledger", label: "全站积分审计", icon: Activity },
        ].map((t) => {
          const Icon = t.icon;
          const active = subTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id as SubTab)}
              className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-semibold transition ${
                active
                  ? "bg-[var(--mc-ink)] text-[var(--mc-surface)]"
                  : "mc-card text-[var(--mc-ink-muted)] hover:text-[var(--mc-ink)]"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* 子面板 1：签到与积分规则配置 */}
      {subTab === "rules" && rules && (
        <form
          onSubmit={(e) => void handleSaveRules(e)}
          className="mc-card space-y-5 rounded-[22px] p-5 text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-extrabold">签到与积分发放策略</h2>
              <p className="mt-0.5 text-[11px] text-[var(--mc-ink-muted)]">
                保存后自动刷新 Redis 规则缓存，所有新签到与新注册立即生效
              </p>
            </div>
            <button
              type="submit"
              disabled={savingRules}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[var(--mc-ink)] px-4 py-2 text-xs font-bold text-[var(--mc-surface)] disabled:opacity-50"
            >
              {savingRules ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Save className="h-3.5 w-3.5" />
              )}
              保存规则
            </button>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <label className="space-y-1">
              <span className="font-semibold">新用户注册送分</span>
              <input
                type="number"
                min={0}
                max={10000}
                value={rules.register_bonus_credits}
                onChange={(e) =>
                  setRules({
                    ...rules,
                    register_bonus_credits: Number(e.target.value),
                  })
                }
                className="w-full rounded-xl border border-[var(--mc-border)] bg-[var(--mc-surface)] px-3 py-2 font-mono"
              />
            </label>

            <label className="space-y-1">
              <span className="font-semibold">每日签到基础积分</span>
              <input
                type="number"
                min={1}
                max={1000}
                value={rules.daily_checkin_base_credits}
                onChange={(e) =>
                  setRules({
                    ...rules,
                    daily_checkin_base_credits: Number(e.target.value),
                  })
                }
                className="w-full rounded-xl border border-[var(--mc-border)] bg-[var(--mc-surface)] px-3 py-2 font-mono"
              />
            </label>

            <label className="space-y-1">
              <span className="font-semibold">Pro 签到倍率</span>
              <input
                type="number"
                step="0.1"
                min={1}
                max={10}
                value={rules.pro_checkin_multiplier}
                onChange={(e) =>
                  setRules({
                    ...rules,
                    pro_checkin_multiplier: Number(e.target.value),
                  })
                }
                className="w-full rounded-xl border border-[var(--mc-border)] bg-[var(--mc-surface)] px-3 py-2 font-mono"
              />
            </label>

            <label className="space-y-1">
              <span className="font-semibold">SVIP 签到倍率</span>
              <input
                type="number"
                step="0.1"
                min={1}
                max={10}
                value={rules.svip_checkin_multiplier}
                onChange={(e) =>
                  setRules({
                    ...rules,
                    svip_checkin_multiplier: Number(e.target.value),
                  })
                }
                className="w-full rounded-xl border border-[var(--mc-border)] bg-[var(--mc-surface)] px-3 py-2 font-mono"
              />
            </label>

            <label className="space-y-1">
              <span className="font-semibold">超额补签消耗积分</span>
              <input
                type="number"
                min={0}
                max={1000}
                value={rules.makeup_cost_credits}
                onChange={(e) =>
                  setRules({
                    ...rules,
                    makeup_cost_credits: Number(e.target.value),
                  })
                }
                className="w-full rounded-xl border border-[var(--mc-border)] bg-[var(--mc-surface)] px-3 py-2 font-mono"
              />
            </label>

            <label className="space-y-1">
              <span className="font-semibold">Free 每月免费补签</span>
              <input
                type="number"
                min={0}
                max={31}
                value={rules.free_monthly_makeup_quota}
                onChange={(e) =>
                  setRules({
                    ...rules,
                    free_monthly_makeup_quota: Number(e.target.value),
                  })
                }
                className="w-full rounded-xl border border-[var(--mc-border)] bg-[var(--mc-surface)] px-3 py-2 font-mono"
              />
            </label>

            <label className="space-y-1">
              <span className="font-semibold">Pro 每月免费补签</span>
              <input
                type="number"
                min={0}
                max={31}
                value={rules.pro_monthly_makeup_quota}
                onChange={(e) =>
                  setRules({
                    ...rules,
                    pro_monthly_makeup_quota: Number(e.target.value),
                  })
                }
                className="w-full rounded-xl border border-[var(--mc-border)] bg-[var(--mc-surface)] px-3 py-2 font-mono"
              />
            </label>

            <label className="space-y-1">
              <span className="font-semibold">SVIP 每月免费补签</span>
              <input
                type="number"
                min={0}
                max={31}
                value={rules.svip_monthly_makeup_quota}
                onChange={(e) =>
                  setRules({
                    ...rules,
                    svip_monthly_makeup_quota: Number(e.target.value),
                  })
                }
                className="w-full rounded-xl border border-[var(--mc-border)] bg-[var(--mc-surface)] px-3 py-2 font-mono"
              />
            </label>
          </div>

          <div className="border-t border-[var(--mc-border)]/70 pt-4">
            <div className="flex items-center justify-between">
              <span className="font-bold">连续签到里程碑奖励</span>
              <button
                type="button"
                onClick={() =>
                  setRules({
                    ...rules,
                    streak_milestones: [
                      ...rules.streak_milestones,
                      { days: 10, bonus: 40 },
                    ],
                  })
                }
                className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[var(--mc-border)] px-3 py-1 text-[11px] font-semibold hover:border-[var(--mc-ink)]"
              >
                <Plus className="h-3 w-3" />
                新增阶梯
              </button>
            </div>
            <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {rules.streak_milestones.map((ms, idx) => (
                <div
                  key={idx}
                  className="flex items-center gap-2 rounded-xl border border-[var(--mc-border)] p-2.5"
                >
                  <div className="flex-1 space-y-1">
                    <div className="flex items-center gap-1">
                      <CalendarCheck2 className="h-3 w-3 text-[var(--mc-ink-muted)]" />
                      <input
                        type="number"
                        min={2}
                        max={31}
                        value={ms.days}
                        onChange={(e) =>
                          updateMilestone(idx, { days: Number(e.target.value) })
                        }
                        className="w-14 rounded-lg border border-[var(--mc-border)] px-2 py-1 font-mono"
                      />
                      <span className="text-[11px] text-[var(--mc-ink-muted)]">天</span>
                    </div>
                    <div className="flex items-center gap-1">
                      <Coins className="h-3 w-3 text-amber-500" />
                      <input
                        type="number"
                        min={1}
                        max={10000}
                        value={ms.bonus}
                        onChange={(e) =>
                          updateMilestone(idx, { bonus: Number(e.target.value) })
                        }
                        className="w-20 rounded-lg border border-[var(--mc-border)] px-2 py-1 font-mono"
                      />
                      <span className="text-[11px] text-[var(--mc-ink-muted)]">分</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setRules({
                        ...rules,
                        streak_milestones: rules.streak_milestones.filter(
                          (_, i) => i !== idx
                        ),
                      })
                    }
                    className="cursor-pointer rounded-lg p-1.5 text-[var(--mc-ink-muted)] hover:text-rose-600"
                    aria-label="删除阶梯"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </form>
      )}

      {/* 子面板 2：卡密 / 兑换码批量制卡与管理 */}
      {subTab === "codes" && (
        <div className="space-y-4">
          <form
            onSubmit={(e) => void handleGenerateCodes(e)}
            className="mc-card space-y-4 rounded-[22px] p-5 text-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-extrabold">批量生成卡密 / 兑换码</h2>
              <button
                type="submit"
                disabled={generatingCodes}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[var(--mc-ink)] px-4 py-2 text-xs font-bold text-[var(--mc-surface)] disabled:opacity-50"
              >
                {generatingCodes ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Plus className="h-3.5 w-3.5" />
                )}
                立即制卡
              </button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="space-y-1">
                <span className="font-semibold">卡密类型</span>
                <ThemedSelect
                  value={batchForm.reward_type}
                  onChange={(v) =>
                    setBatchForm({
                      ...batchForm,
                      reward_type: v as "credits" | "membership" | "bundle",
                    })
                  }
                  ariaLabel="卡密类型"
                  size="sm"
                  className="w-full"
                  options={[
                    { value: "bundle", label: "组合卡（会员 + 积分）" },
                    { value: "membership", label: "纯会员时长卡" },
                    { value: "credits", label: "纯积分卡" },
                  ]}
                />
              </div>

              {batchForm.reward_type !== "credits" && (
                <>
                  <div className="space-y-1">
                    <span className="font-semibold">目标等级</span>
                    <ThemedSelect
                      value={batchForm.membership_tier}
                      onChange={(v) =>
                        setBatchForm({
                          ...batchForm,
                          membership_tier: v as "pro" | "svip",
                        })
                      }
                      ariaLabel="目标等级"
                      size="sm"
                      className="w-full"
                      options={[
                        { value: "pro", label: "Pro 专业版" },
                        { value: "svip", label: "SVIP 旗舰版" },
                      ]}
                    />
                  </div>
                  <label className="space-y-1">
                    <span className="font-semibold">时长（天，0=永久）</span>
                    <input
                      type="number"
                      min={0}
                      max={3650}
                      value={batchForm.membership_days}
                      onChange={(e) =>
                        setBatchForm({
                          ...batchForm,
                          membership_days: Number(e.target.value),
                        })
                      }
                      className="w-full rounded-xl border border-[var(--mc-border)] bg-[var(--mc-surface)] px-3 py-1.5 font-mono"
                    />
                  </label>
                </>
              )}

              {batchForm.reward_type !== "membership" && (
                <label className="space-y-1">
                  <span className="font-semibold">附赠积分</span>
                  <input
                    type="number"
                    min={0}
                    max={100000}
                    value={batchForm.credits_amount}
                    onChange={(e) =>
                      setBatchForm({
                        ...batchForm,
                        credits_amount: Number(e.target.value),
                      })
                    }
                    className="w-full rounded-xl border border-[var(--mc-border)] bg-[var(--mc-surface)] px-3 py-1.5 font-mono"
                  />
                </label>
              )}

              <label className="space-y-1">
                <span className="font-semibold">生成数量（1-100）</span>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={batchForm.count}
                  onChange={(e) =>
                    setBatchForm({ ...batchForm, count: Number(e.target.value) })
                  }
                  className="w-full rounded-xl border border-[var(--mc-border)] bg-[var(--mc-surface)] px-3 py-1.5 font-mono"
                />
              </label>

              <label className="space-y-1">
                <span className="font-semibold">前缀</span>
                <input
                  type="text"
                  maxLength={8}
                  value={batchForm.prefix}
                  onChange={(e) =>
                    setBatchForm({ ...batchForm, prefix: e.target.value })
                  }
                  className="w-full rounded-xl border border-[var(--mc-border)] bg-[var(--mc-surface)] px-3 py-1.5 font-mono uppercase"
                />
              </label>

              <label className="space-y-1">
                <span className="font-semibold">有效期（天）</span>
                <input
                  type="number"
                  min={1}
                  max={3650}
                  value={batchForm.expires_in_days}
                  onChange={(e) =>
                    setBatchForm({
                      ...batchForm,
                      expires_in_days: Number(e.target.value),
                    })
                  }
                  className="w-full rounded-xl border border-[var(--mc-border)] bg-[var(--mc-surface)] px-3 py-1.5 font-mono"
                />
              </label>

              <label className="space-y-1">
                <span className="font-semibold">备注</span>
                <input
                  type="text"
                  value={batchForm.note}
                  onChange={(e) =>
                    setBatchForm({ ...batchForm, note: e.target.value })
                  }
                  className="w-full rounded-xl border border-[var(--mc-border)] bg-[var(--mc-surface)] px-3 py-1.5"
                />
              </label>
            </div>

            {lastBatchCodes.length > 0 && (
              <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/5 p-3.5">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-emerald-700">
                    刚生成的 {lastBatchCodes.length} 张卡密
                  </span>
                  <button
                    type="button"
                    onClick={async () => {
                      await navigator.clipboard.writeText(lastBatchCodes.join("\n"));
                      showToast("已复制全部新卡密");
                    }}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-[var(--mc-ink)] px-3 py-1 text-[11px] font-semibold text-[var(--mc-surface)]"
                  >
                    <Copy className="h-3 w-3" />
                    一键复制全部
                  </button>
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5 font-mono text-[11px]">
                  {lastBatchCodes.map((c) => (
                    <span
                      key={c}
                      className="rounded-lg bg-[var(--mc-surface)] px-2 py-1 font-semibold"
                    >
                      {c}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </form>

          {/* 卡密列表 */}
          <div className="mc-card overflow-hidden rounded-[22px]">
            <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[var(--mc-border)]/70 p-4">
              <ThemedSelect
                value={codeStatusFilter}
                onChange={(v) => {
                  setCodeStatusFilter(v);
                  setCodesPage(1);
                }}
                ariaLabel="卡密状态"
                size="sm"
                options={[
                  { value: "all", label: "全部状态" },
                  { value: "active", label: "可用" },
                  { value: "used", label: "已核销" },
                  { value: "disabled", label: "已作废" },
                ]}
              />
              <div className="relative w-full sm:w-64">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--mc-ink-muted)]" />
                <input
                  type="text"
                  value={codeQ}
                  onChange={(e) => {
                    setCodeQ(e.target.value);
                    setCodesPage(1);
                  }}
                  placeholder="搜索卡密 / 批次 / 使用人…"
                  className="w-full rounded-full border border-[var(--mc-border)] bg-[var(--mc-surface)] py-1.5 pl-8 pr-3 text-xs outline-none"
                />
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--mc-border)] bg-[var(--mc-surface-muted)] text-[var(--mc-ink-muted)]">
                    <th className="px-4 py-3 font-semibold">卡密 / 批次</th>
                    <th className="px-4 py-3 font-semibold">权益内容</th>
                    <th className="px-4 py-3 font-semibold">状态</th>
                    <th className="px-4 py-3 font-semibold">核销信息</th>
                    <th className="px-4 py-3 text-right font-semibold">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--mc-border)]/70">
                  {codes.map((c) => (
                    <tr key={c.id}>
                      <td className="px-4 py-3 font-mono">
                        <div className="font-bold">{c.code}</div>
                        <div className="text-[10px] text-[var(--mc-ink-muted)]">
                          {c.batch_no} {c.note ? `· ${c.note}` : ""}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-1.5 font-mono text-[11px]">
                          {c.membership_tier && (
                            <span className="rounded-full bg-indigo-500/12 px-2 py-0.5 font-bold text-indigo-700">
                              {getTierLabel(c.membership_tier)}{" "}
                              {c.membership_days > 0 ? `${c.membership_days}天` : "永久"}
                            </span>
                          )}
                          {c.credits_amount > 0 && (
                            <span className="rounded-full bg-amber-500/15 px-2 py-0.5 font-bold text-amber-700">
                              +{c.credits_amount} 积分
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                            c.status === "active"
                              ? "bg-emerald-500/15 text-emerald-700"
                              : c.status === "used"
                                ? "bg-sky-500/15 text-sky-700"
                                : "bg-[var(--mc-surface-muted)] text-[var(--mc-ink-muted)]"
                          }`}
                        >
                          {c.status === "active"
                            ? "可用"
                            : c.status === "used"
                              ? "已核销"
                              : "已作废"}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px] text-[var(--mc-ink-muted)]">
                        {c.used_by_username ? (
                          <div>
                            {c.used_by_username} ·{" "}
                            {c.used_at
                              ? new Date(c.used_at).toLocaleString("zh-CN", {
                                  hour12: false,
                                })
                              : ""}
                          </div>
                        ) : (
                          <span>未使用</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={async () => {
                              await navigator.clipboard.writeText(c.code);
                              showToast(`已复制 ${c.code}`);
                            }}
                            className="cursor-pointer rounded-full border border-[var(--mc-border)] px-2.5 py-1 text-[10px] hover:border-[var(--mc-ink)]"
                          >
                            复制
                          </button>
                          {c.status === "active" && (
                            <button
                              type="button"
                              onClick={() => void handleDisableCode(c.id, c.code)}
                              className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-rose-300 px-2.5 py-1 text-[10px] text-rose-600 hover:bg-rose-50"
                            >
                              <Ban className="h-3 w-3" />
                              作废
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                  {codes.length === 0 && (
                    <tr>
                      <td
                        colSpan={5}
                        className="py-10 text-center text-xs text-[var(--mc-ink-muted)]"
                      >
                        暂无卡密记录
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <AdminPagination
              page={codesPage}
              pageSize={codesPageSize}
              total={codesTotal}
              totalPages={codesTotalPages}
              pageSizeOptions={[10, 15, 30]}
              onPageChange={setCodesPage}
              onPageSizeChange={(n) => {
                setCodesPageSize(n);
                setCodesPage(1);
              }}
            />
          </div>
        </div>
      )}

      {/* 子面板 3：套餐配置与订单状态机 */}
      {subTab === "orders" && (
        <div className="space-y-4">
          <section className="mc-card rounded-[22px] p-5">
            <h2 className="text-sm font-extrabold">套餐与积分包上下架</h2>
            <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {plans.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between gap-3 rounded-2xl border border-[var(--mc-border)] p-3.5 text-xs"
                >
                  <div>
                    <div className="font-bold">
                      {p.name}
                      {!p.is_enabled && (
                        <span className="ml-1.5 rounded bg-[var(--mc-surface-muted)] px-1.5 py-0.5 text-[10px] text-[var(--mc-ink-muted)]">
                          已下架
                        </span>
                      )}
                    </div>
                    <div className="mt-1 font-mono text-[11px] text-[var(--mc-ink-muted)]">
                      {formatPriceCents(p.price_cents)} ·{" "}
                      {p.plan_type === "membership"
                        ? `${getTierLabel(p.target_tier)} ${p.duration_days}天`
                        : "积分包"}
                      {p.bonus_credits > 0 ? ` · +${p.bonus_credits}分` : ""}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleTogglePlan(p)}
                    className="cursor-pointer rounded-full border border-[var(--mc-border)] px-3 py-1 text-[11px] font-semibold hover:border-[var(--mc-ink)]"
                  >
                    {p.is_enabled ? "下架" : "上架"}
                  </button>
                </div>
              ))}
            </div>
          </section>

          <section className="mc-card overflow-hidden rounded-[22px]">
            <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[var(--mc-border)]/70 p-4">
              <div className="flex flex-wrap items-center gap-2">
                <ThemedSelect
                  value={orderStatusFilter}
                  onChange={(v) => {
                    setOrderStatusFilter(v);
                    setOrdersPage(1);
                  }}
                  ariaLabel="订单状态"
                  size="sm"
                  options={[
                    { value: "all", label: "全部状态" },
                    { value: "pending", label: "待支付" },
                    { value: "completed", label: "已完成" },
                    { value: "cancelled", label: "已取消" },
                  ]}
                />
                <ThemedSelect
                  value={orderSourceFilter}
                  onChange={(v) => {
                    setOrderSourceFilter(v);
                    setOrdersPage(1);
                  }}
                  ariaLabel="订单来源"
                  size="sm"
                  options={[
                    { value: "all", label: "全部来源" },
                    { value: "payment", label: "支付下单" },
                    { value: "redeem_code", label: "卡密核销" },
                    { value: "admin_grant", label: "后台授权" },
                  ]}
                />
              </div>
              <div className="relative w-full sm:w-64">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--mc-ink-muted)]" />
                <input
                  type="text"
                  value={orderQ}
                  onChange={(e) => {
                    setOrderQ(e.target.value);
                    setOrdersPage(1);
                  }}
                  placeholder="搜索单号 / 用户 / 套餐…"
                  className="w-full rounded-full border border-[var(--mc-border)] bg-[var(--mc-surface)] py-1.5 pl-8 pr-3 text-xs outline-none"
                />
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--mc-border)] bg-[var(--mc-surface-muted)] text-[var(--mc-ink-muted)]">
                    <th className="px-4 py-3 font-semibold">订单号 / 用户</th>
                    <th className="px-4 py-3 font-semibold">套餐与权益</th>
                    <th className="px-4 py-3 font-semibold">金额</th>
                    <th className="px-4 py-3 font-semibold">状态</th>
                    <th className="px-4 py-3 text-right font-semibold">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--mc-border)]/70">
                  {orders.map((ord) => {
                    const st = ORDER_STATUS_META[ord.status] ?? {
                      label: ord.status,
                      cls: "bg-[var(--mc-surface-muted)]",
                    };
                    return (
                      <tr key={ord.id}>
                        <td className="px-4 py-3">
                          <div className="font-mono font-bold">{ord.order_no}</div>
                          <div className="text-[11px] text-[var(--mc-ink-muted)]">
                            {ord.username ?? `#${ord.user_id}`} · {ord.source}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-semibold">{ord.plan_name}</div>
                          <div className="font-mono text-[10px] text-[var(--mc-ink-muted)]">
                            {ord.target_tier ? `${getTierLabel(ord.target_tier)} ${ord.duration_days}天` : ""}
                            {ord.credits_delta > 0 ? ` +${ord.credits_delta}积分` : ""}
                          </div>
                        </td>
                        <td className="px-4 py-3 font-mono font-bold tabular-nums">
                          {formatPriceCents(ord.amount_cents)}
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${st.cls}`}
                          >
                            {st.label}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right">
                          {ord.status === "pending" ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => void handleFulfillOrder(ord.order_no)}
                                className="cursor-pointer rounded-full bg-[var(--mc-ink)] px-3 py-1 text-[10px] font-bold text-[var(--mc-surface)]"
                              >
                                确认履约
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleCancelOrder(ord.order_no)}
                                className="inline-flex cursor-pointer items-center gap-0.5 rounded-full border border-[var(--mc-border)] px-2.5 py-1 text-[10px] text-[var(--mc-ink-muted)] hover:text-rose-600"
                              >
                                <XCircle className="h-3 w-3" />
                                取消
                              </button>
                            </div>
                          ) : (
                            <span className="font-mono text-[10px] text-[var(--mc-ink-muted)]">
                              {new Date(ord.created_at).toLocaleDateString("zh-CN")}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {orders.length === 0 && (
                    <tr>
                      <td
                        colSpan={5}
                        className="py-10 text-center text-xs text-[var(--mc-ink-muted)]"
                      >
                        暂无订单记录
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <AdminPagination
              page={ordersPage}
              pageSize={ordersPageSize}
              total={ordersTotal}
              totalPages={ordersTotalPages}
              pageSizeOptions={[10, 15, 30]}
              onPageChange={setOrdersPage}
              onPageSizeChange={(n) => {
                setOrdersPageSize(n);
                setOrdersPage(1);
              }}
            />
          </section>
        </div>
      )}

      {/* 子面板 4：全站积分流水审计 */}
      {subTab === "ledger" && (
        <section className="mc-card overflow-hidden rounded-[22px]">
          <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[var(--mc-border)]/70 p-4">
            <div className="flex flex-wrap items-center gap-2">
              <ThemedSelect
                value={ledgerBizType}
                onChange={(v) => {
                  setLedgerBizType(v);
                  setLedgerPage(1);
                }}
                ariaLabel="业务类型"
                size="sm"
                options={[
                  { value: "all", label: "全部类型" },
                  { value: "daily_checkin", label: "每日签到" },
                  { value: "streak_bonus", label: "连签奖励" },
                  { value: "makeup_checkin", label: "补签" },
                  { value: "redeem_code", label: "卡密兑换" },
                  { value: "plan_purchase", label: "套餐到账" },
                  { value: "workbench_consume", label: "创作消耗" },
                  { value: "workbench_refund", label: "失败退还" },
                  { value: "register_bonus", label: "注册赠送" },
                  { value: "admin_adjust", label: "后台调整" },
                ]}
              />
              <ThemedSelect
                value={ledgerDirection}
                onChange={(v) => {
                  setLedgerDirection(v);
                  setLedgerPage(1);
                }}
                ariaLabel="收支方向"
                size="sm"
                options={[
                  { value: "all", label: "全部收支" },
                  { value: "in", label: "仅发放 (+)" },
                  { value: "out", label: "仅消耗 (-)" },
                ]}
              />
            </div>

            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--mc-ink-muted)]" />
              <input
                type="text"
                value={ledgerQ}
                onChange={(e) => {
                  setLedgerQ(e.target.value);
                  setLedgerPage(1);
                }}
                placeholder="搜索用户名 / 原因 / 操作人…"
                className="w-full rounded-full border border-[var(--mc-border)] bg-[var(--mc-surface)] py-1.5 pl-8 pr-3 text-xs outline-none"
              />
            </div>
          </div>

          <div className="divide-y divide-[var(--mc-border)]/70 text-xs">
            {ledger.map((lg) => (
              <div
                key={lg.id}
                className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-bold">
                      {lg.username ?? `#${lg.user_id}`}
                    </span>
                    <span className="rounded-full bg-[var(--mc-surface-muted)] px-2 py-0.5 text-[10px] font-semibold text-[var(--mc-ink-muted)]">
                      {CREDIT_BIZ_TYPE_LABELS[lg.biz_type ?? "system"] ?? "系统流水"}
                    </span>
                    <span>{lg.reason}</span>
                  </div>
                  <div className="mt-1 font-mono text-[10px] text-[var(--mc-ink-muted)]">
                    {new Date(lg.created_at).toLocaleString("zh-CN", {
                      hour12: false,
                    })}
                    {" · "}操作人 {lg.operator}
                  </div>
                </div>
                <div className="text-right font-mono tabular-nums">
                  <div
                    className={`text-sm font-bold ${
                      lg.delta >= 0 ? "text-emerald-600" : "text-rose-600"
                    }`}
                  >
                    {lg.delta > 0 ? `+${lg.delta}` : lg.delta}
                  </div>
                  <div className="text-[10px] text-[var(--mc-ink-muted)]">
                    余额 {lg.balance_after}
                  </div>
                </div>
              </div>
            ))}
            {ledger.length === 0 && (
              <div className="py-12 text-center text-xs text-[var(--mc-ink-muted)]">
                暂无积分审计流水
              </div>
            )}
          </div>

          <AdminPagination
            page={ledgerPage}
            pageSize={ledgerPageSize}
            total={ledgerTotal}
            totalPages={ledgerTotalPages}
            pageSizeOptions={[15, 20, 50]}
            onPageChange={setLedgerPage}
            onPageSizeChange={(n) => {
              setLedgerPageSize(n);
              setLedgerPage(1);
            }}
          />
        </section>
      )}
    </div>
  );
}
