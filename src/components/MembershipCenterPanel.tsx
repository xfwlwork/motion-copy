"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Check,
  Coins,
  Crown,
  Gift,
  KeyRound,
  Loader2,
  ReceiptText,
  Sparkles,
  XCircle,
} from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import {
  formatMembershipExpiry,
  formatPriceCents,
  getTierLabel,
  ORDER_STATUS_META,
  TIER_META,
} from "@/lib/membership";
import type {
  MembershipOrderRecord,
  MembershipOverviewResponse,
  MembershipPlanRecord,
} from "@/types/template";

interface MembershipCenterPanelProps {
  overview: MembershipOverviewResponse | null;
  onRefresh: () => Promise<void> | void;
  onNotify: (msg: string) => void;
}

export function MembershipCenterPanel({
  overview,
  onRefresh,
  onNotify,
}: MembershipCenterPanelProps) {
  const [codeInput, setCodeInput] = useState("");
  const [redeeming, setRedeeming] = useState(false);
  const [redeemResult, setRedeemResult] = useState<string | null>(null);
  const [redeemError, setRedeemError] = useState<string | null>(null);

  const [orders, setOrders] = useState<MembershipOrderRecord[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [creatingPlanId, setCreatingPlanId] = useState<number | null>(null);
  const [cancellingOrderNo, setCancellingOrderNo] = useState<string | null>(null);

  const loadOrders = useCallback(async () => {
    setOrdersLoading(true);
    try {
      const res = await apiFetch<{ items: MembershipOrderRecord[] }>(
        "/membership/orders?page=1&page_size=10"
      );
      setOrders(res.items);
    } catch {
      // 忽略静默错误
    } finally {
      setOrdersLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOrders();
  }, [loadOrders]);

  async function handleRedeem(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = codeInput.trim();
    if (!cleaned || redeeming) return;
    setRedeeming(true);
    setRedeemError(null);
    setRedeemResult(null);
    try {
      const res = await apiFetch<{
        ok: boolean;
        summary: string;
        credits_balance: number;
      }>("/membership/redeem", {
        method: "POST",
        body: JSON.stringify({ code: cleaned }),
      });
      setCodeInput("");
      const msg = `兑换成功：${res.summary}，当前余额 ${res.credits_balance} 积分`;
      setRedeemResult(msg);
      onNotify(msg);
      await onRefresh();
      await loadOrders();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "兑换码核销失败";
      setRedeemError(msg);
    } finally {
      setRedeeming(false);
    }
  }

  async function handleCreateOrder(plan: MembershipPlanRecord) {
    if (creatingPlanId !== null) return;
    setCreatingPlanId(plan.id);
    try {
      const order = await apiFetch<MembershipOrderRecord>("/membership/orders", {
        method: "POST",
        body: JSON.stringify({
          plan_id: plan.id,
          payment_provider: "reserved",
        }),
      });
      onNotify(`已创建订单 ${order.order_no}（待支付），联系管理员确认或核销卡密即可开通`);
      await loadOrders();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "创建订单失败");
    } finally {
      setCreatingPlanId(null);
    }
  }

  async function handleCancelOrder(orderNo: string) {
    setCancellingOrderNo(orderNo);
    try {
      await apiFetch(`/membership/orders/${orderNo}/cancel`, {
        method: "POST",
      });
      onNotify(`已取消订单 ${orderNo}`);
      await loadOrders();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "取消订单失败");
    } finally {
      setCancellingOrderNo(null);
    }
  }

  if (!overview) {
    return (
      <div className="mc-card flex items-center justify-center rounded-[24px] py-12 text-xs text-[var(--mc-ink-muted)]">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
        加载会员中心数据…
      </div>
    );
  }

  const tierMeta = TIER_META[overview.membership_tier] ?? TIER_META.free;
  const membershipPlans = overview.plans.filter((p) => p.plan_type === "membership");
  const creditPacks = overview.plans.filter((p) => p.plan_type === "credit_pack");

  return (
    <div className="space-y-5">
      {/* 顶部双卡：当前会员状态 + 卡密兑换 */}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="mc-card flex flex-col justify-between rounded-[24px] p-5">
          <div>
            <div className="flex items-center justify-between gap-2">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-mono text-xs font-bold ${tierMeta.badgeClass}`}
              >
                <Crown className="h-3.5 w-3.5 text-amber-400" />
                {tierMeta.label}
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-[var(--mc-surface-muted)] px-3 py-1 font-mono text-xs font-bold tabular-nums">
                <Coins className="h-3.5 w-3.5 text-amber-500" />
                {overview.credits} 积分
              </span>
            </div>
            <p className="mt-3 text-sm font-bold">{tierMeta.desc}</p>
            <p className="mt-1 font-mono text-xs text-[var(--mc-ink-muted)]">
              {formatMembershipExpiry(
                overview.membership_tier,
                overview.membership_expires_at
              )}
            </p>
          </div>

          <div className="mt-4 grid grid-cols-3 gap-2 text-center text-[11px]">
            {overview.benefits.map((b) => {
              const isCurrent = b.tier === overview.membership_tier;
              return (
                <div
                  key={b.tier}
                  className={`rounded-2xl p-2.5 ${
                    isCurrent
                      ? "border border-[var(--mc-ink)] bg-[var(--mc-surface-muted)]/70"
                      : "bg-[var(--mc-surface-muted)]/40"
                  }`}
                >
                  <div className="font-bold">{getTierLabel(b.tier)}</div>
                  <div className="mt-1 font-mono text-[10px] text-[var(--mc-ink-muted)]">
                    {b.concurrency} 并发 · {b.checkinMultiplier}x 签到
                  </div>
                  <div className="mt-0.5 font-mono text-[10px] text-[var(--mc-ink-muted)]">
                    免费补签 {b.monthlyFreeMakeup} 次/月
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* 卡密 / 兑换码自助核销 */}
        <form
          onSubmit={(e) => void handleRedeem(e)}
          className="mc-card flex flex-col justify-between rounded-[24px] p-5"
        >
          <div>
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[var(--mc-ink)] text-[var(--mc-surface)]">
                <KeyRound className="h-4 w-4 text-amber-400" />
              </span>
              <div>
                <h3 className="text-sm font-extrabold">卡密 / 兑换码激活</h3>
                <p className="text-[11px] text-[var(--mc-ink-muted)]">
                  输入积分卡、Pro / SVIP 会员时长卡或活动组合卡，实时到账
                </p>
              </div>
            </div>

            <div className="mt-4 flex gap-2">
              <input
                type="text"
                value={codeInput}
                onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
                placeholder="例如 MC-A7K9-3P2X-Q8M4"
                className="flex-1 rounded-xl border border-[var(--mc-border)] bg-[var(--mc-surface)] px-3.5 py-2.5 font-mono text-xs uppercase tracking-wider outline-none focus:border-[var(--mc-ink)]"
              />
              <button
                type="submit"
                disabled={redeeming || !codeInput.trim()}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-[var(--mc-ink)] px-4 py-2.5 text-xs font-bold text-[var(--mc-surface)] transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {redeeming ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Gift className="h-3.5 w-3.5 text-amber-400" />
                )}
                立即兑换
              </button>
            </div>

            {redeemResult && (
              <div className="mt-3 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs text-emerald-700">
                {redeemResult}
              </div>
            )}
            {redeemError && (
              <div className="mt-3 rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                {redeemError}
              </div>
            )}
          </div>

          <div className="mt-4 rounded-xl bg-[var(--mc-surface-muted)]/70 px-3 py-2 text-[11px] text-[var(--mc-ink-muted)]">
            支持防并发分布式锁校验与自动幂等入账；同级会员时长自动顺延叠加。
          </div>
        </form>
      </div>

      {/* 会员套餐（Pro / SVIP） */}
      {membershipPlans.length > 0 && (
        <section className="mc-card rounded-[24px] p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-extrabold">会员套餐方案（Free / Pro / SVIP）</h3>
              <p className="mt-0.5 text-[11px] text-[var(--mc-ink-muted)]">
                支持下单预留订单状态机（接入第三方支付网关后自动回调履约，当前可由管理员后台一键确认开通）
              </p>
            </div>
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {membershipPlans.map((plan) => {
              const isSvip = plan.target_tier === "svip";
              return (
                <div
                  key={plan.id}
                  className={`flex flex-col justify-between rounded-2xl border p-4 ${
                    isSvip
                      ? "border-[var(--mc-ink)] bg-[var(--mc-surface-muted)]/35"
                      : "border-[var(--mc-border)] bg-[var(--mc-surface)]"
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-extrabold">{plan.name}</span>
                      {plan.badge && (
                        <span className="rounded-full bg-[var(--mc-ink)] px-2 py-0.5 text-[10px] font-semibold text-[var(--mc-surface)]">
                          {plan.badge}
                        </span>
                      )}
                    </div>

                    <div className="mt-3 flex items-baseline gap-1.5">
                      <span className="font-mono text-2xl font-black tabular-nums">
                        {formatPriceCents(plan.price_cents)}
                      </span>
                      <span className="font-mono text-[11px] text-[var(--mc-ink-muted)]">
                        / {plan.duration_days > 0 ? `${plan.duration_days}天` : "永久"}
                      </span>
                    </div>

                    {plan.bonus_credits > 0 && (
                      <div className="mt-1 inline-flex items-center gap-1 rounded-full bg-amber-500/12 px-2 py-0.5 font-mono text-[10px] font-bold text-amber-700">
                        <Sparkles className="h-2.5 w-2.5" />
                        赠送 {plan.bonus_credits} 积分
                      </div>
                    )}

                    <ul className="mt-3 space-y-1.5 text-[11px] text-[var(--mc-ink-muted)]">
                      {plan.features.map((f) => (
                        <li key={f} className="flex items-start gap-1.5">
                          <Check className="mt-0.5 h-3 w-3 shrink-0 text-emerald-600" />
                          <span>{f}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <button
                    type="button"
                    disabled={creatingPlanId === plan.id}
                    onClick={() => void handleCreateOrder(plan)}
                    className={`mt-4 inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-bold transition ${
                      isSvip
                        ? "bg-[var(--mc-ink)] text-[var(--mc-surface)] hover:opacity-90"
                        : "border border-[var(--mc-ink)] text-[var(--mc-ink)] hover:bg-[var(--mc-ink)] hover:text-[var(--mc-surface)]"
                    } disabled:opacity-50`}
                  >
                    {creatingPlanId === plan.id && (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    )}
                    下单开通
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 积分加油包 */}
      {creditPacks.length > 0 && (
        <section className="mc-card rounded-[24px] p-5">
          <h3 className="text-sm font-extrabold">按需积分加油包</h3>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            {creditPacks.map((pack) => (
              <div
                key={pack.id}
                className="flex items-center justify-between gap-3 rounded-2xl border border-[var(--mc-border)] p-4"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold">{pack.name}</span>
                    {pack.badge && (
                      <span className="rounded-full bg-[var(--mc-surface-muted)] px-2 py-0.5 text-[10px] font-medium text-[var(--mc-ink-muted)]">
                        {pack.badge}
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-[11px] text-[var(--mc-ink-muted)]">
                    {pack.description}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  <span className="font-mono text-base font-black tabular-nums">
                    {formatPriceCents(pack.price_cents)}
                  </span>
                  <button
                    type="button"
                    disabled={creatingPlanId === pack.id}
                    onClick={() => void handleCreateOrder(pack)}
                    className="cursor-pointer rounded-full bg-[var(--mc-ink)] px-3.5 py-1.5 text-[11px] font-semibold text-[var(--mc-surface)] hover:opacity-90 disabled:opacity-50"
                  >
                    下单
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 最近订单与兑换记录 */}
      <section className="mc-card overflow-hidden rounded-[24px]">
        <div className="flex items-center justify-between border-b border-[var(--mc-border)]/70 px-5 py-3.5">
          <div className="flex items-center gap-2 text-xs font-bold">
            <ReceiptText className="h-4 w-4 text-[var(--mc-ink-muted)]" />
            会员订单与卡密兑换记录
          </div>
          {ordersLoading && (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--mc-ink-muted)]" />
          )}
        </div>

        {orders.length === 0 ? (
          <div className="py-10 text-center text-xs text-[var(--mc-ink-muted)]">
            暂无订单或兑换记录
          </div>
        ) : (
          <div className="divide-y divide-[var(--mc-border)]/70 text-xs">
            {orders.map((ord) => {
              const st = ORDER_STATUS_META[ord.status] ?? {
                label: ord.status,
                cls: "bg-[var(--mc-surface-muted)]",
              };
              return (
                <div
                  key={ord.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold">{ord.plan_name}</span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${st.cls}`}
                      >
                        {st.label}
                      </span>
                    </div>
                    <div className="mt-1 font-mono text-[10px] text-[var(--mc-ink-muted)]">
                      单号 {ord.order_no}
                      {ord.redemption_code ? ` · 卡密 ${ord.redemption_code}` : ""}
                      {" · "}
                      {new Date(ord.created_at).toLocaleString("zh-CN", {
                        hour12: false,
                      })}
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <div className="text-right font-mono tabular-nums">
                      {ord.amount_cents > 0 && (
                        <div className="font-bold">
                          {formatPriceCents(ord.amount_cents)}
                        </div>
                      )}
                      {ord.credits_delta > 0 && (
                        <div className="text-[11px] text-emerald-600">
                          +{ord.credits_delta} 积分
                        </div>
                      )}
                    </div>
                    {ord.status === "pending" && (
                      <button
                        type="button"
                        disabled={cancellingOrderNo === ord.order_no}
                        onClick={() => void handleCancelOrder(ord.order_no)}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[var(--mc-border)] px-2.5 py-1 text-[10px] text-[var(--mc-ink-muted)] hover:border-rose-400 hover:text-rose-600"
                      >
                        <XCircle className="h-3 w-3" />
                        取消
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
