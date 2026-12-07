"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  CalendarCheck2,
  ChevronLeft,
  ChevronRight,
  Coins,
  Flame,
  Gift,
  Loader2,
  RotateCcw,
  Sparkles,
  Zap,
} from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import type {
  CheckinActionResponse,
  CheckinCalendarResponse,
} from "@/types/template";

interface CheckinCalendarCardProps {
  initialCalendar?: CheckinCalendarResponse | null;
  onChanged?: (res: CheckinActionResponse) => void;
  onNotify?: (msg: string) => void;
}

const WEEKDAYS = ["日", "一", "二", "三", "四", "五", "六"];

function shiftMonth(monthStr: string, delta: number): string {
  const [y, m] = monthStr.split("-").map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

export function CheckinCalendarCard({
  initialCalendar,
  onChanged,
  onNotify,
}: CheckinCalendarCardProps) {
  const [calendar, setCalendar] = useState<CheckinCalendarResponse | null>(
    initialCalendar ?? null
  );
  const [month, setMonth] = useState<string | null>(
    initialCalendar?.month ?? null
  );
  const [loading, setLoading] = useState(!initialCalendar);
  const [checking, setChecking] = useState(false);
  const [makeupDate, setMakeupDate] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadCalendar = useCallback(async (targetMonth?: string | null) => {
    setLoading(true);
    setError(null);
    try {
      const qs = targetMonth ? `?month=${encodeURIComponent(targetMonth)}` : "";
      const data = await apiFetch<CheckinCalendarResponse>(
        `/checkin/calendar${qs}`
      );
      setCalendar(data);
      setMonth(data.month);
    } catch (err) {
      setError(err instanceof Error ? err.message : "加载签到月历失败");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (initialCalendar) {
      setCalendar(initialCalendar);
      setMonth(initialCalendar.month);
      setLoading(false);
      return;
    }
    void loadCalendar(null);
  }, [initialCalendar, loadCalendar]);

  async function handleCheckin() {
    if (checking || calendar?.checked_today) return;
    setChecking(true);
    setError(null);
    try {
      const res = await apiFetch<CheckinActionResponse>("/checkin", {
        method: "POST",
      });
      setCalendar(res.calendar);
      setMonth(res.calendar.month);
      onChanged?.(res);
      if (res.already_checked) {
        onNotify?.("今日已完成签到");
      } else if (res.milestone_triggered) {
        onNotify?.(
          `签到成功 +${res.base_credits} 分，连续 ${res.streak_days} 天额外奖励 +${res.bonus_credits} 分`
        );
      } else {
        onNotify?.(
          `签到成功 +${res.net_credits} 积分（已连续 ${res.streak_days} 天）`
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "签到失败";
      setError(msg);
      onNotify?.(msg);
    } finally {
      setChecking(false);
    }
  }

  async function handleMakeup(dateStr: string) {
    if (makeupDate) return;
    setMakeupDate(dateStr);
    setError(null);
    try {
      const res = await apiFetch<CheckinActionResponse>("/checkin/makeup", {
        method: "POST",
        body: JSON.stringify({ date: dateStr }),
      });
      setCalendar(res.calendar);
      setMonth(res.calendar.month);
      onChanged?.(res);
      const costTip =
        res.makeup_cost > 0 ? `（消耗 ${res.makeup_cost} 分）` : "（会员免费补签）";
      const bonusTip =
        res.bonus_credits > 0 ? `，触发连签奖励 +${res.bonus_credits} 分` : "";
      onNotify?.(`补签 ${dateStr} 成功 +${res.base_credits} 分${costTip}${bonusTip}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "补签失败";
      setError(msg);
      onNotify?.(msg);
    } finally {
      setMakeupDate(null);
    }
  }

  const gridCells = useMemo(() => {
    if (!calendar) return [];
    const [y, m] = calendar.month.split("-").map(Number);
    const firstWeekday = new Date(y, m - 1, 1).getDay();
    const checkedSet = new Set(calendar.checked_days);
    const makeupSet = new Set(calendar.makeup_days);
    const todayMonth = calendar.today.slice(0, 7);
    const todayDay = Number(calendar.today.slice(8, 10));
    const isCurrentMonth = calendar.month === todayMonth;

    const cells: Array<{
      key: string;
      day: number | null;
      dateStr?: string;
      checked?: boolean;
      isMakeup?: boolean;
      isToday?: boolean;
      canMakeup?: boolean;
      isFuture?: boolean;
    }> = [];

    for (let i = 0; i < firstWeekday; i++) {
      cells.push({ key: `empty-${i}`, day: null });
    }
    for (let d = 1; d <= calendar.days_in_month; d++) {
      const dateStr = `${calendar.month}-${String(d).padStart(2, "0")}`;
      const checked = checkedSet.has(d);
      const isToday = isCurrentMonth && d === todayDay;
      const isPastInCurrentMonth = isCurrentMonth && d < todayDay;
      const isFuture = isCurrentMonth ? d > todayDay : calendar.month > todayMonth;
      cells.push({
        key: dateStr,
        day: d,
        dateStr,
        checked,
        isMakeup: makeupSet.has(d),
        isToday,
        canMakeup: isPastInCurrentMonth && !checked,
        isFuture,
      });
    }
    return cells;
  }, [calendar]);

  const currentMonthStr = calendar?.today.slice(0, 7) ?? "";

  return (
    <section className="mc-card rounded-[24px] p-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[var(--mc-ink)] text-[var(--mc-surface)]">
              <CalendarCheck2 className="h-4 w-4 text-amber-400" />
            </span>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-extrabold tracking-tight">
                  每日签到领积分
                </h2>
                {calendar && (
                  <span
                    title={
                      calendar.redis_mode === "redis"
                        ? "已启用 Redis Bitmap 高速位图引擎"
                        : "本地内存位图 + DB 持久化模式（配置 REDIS_URL 即可无缝切换 Redis）"
                    }
                    className="inline-flex items-center gap-1 rounded-full bg-[var(--mc-surface-muted)] px-2 py-0.5 font-mono text-[10px] font-semibold text-[var(--mc-ink-muted)]"
                  >
                    <Zap className="h-2.5 w-2.5 text-amber-500" />
                    {calendar.redis_mode === "redis" ? "Redis Bitmap" : "Bitmap 引擎"}
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-[11px] text-[var(--mc-ink-muted)]">
                {calendar
                  ? `今日可领 +${calendar.expected_today_credits} 积分${
                      calendar.tier_multiplier > 1
                        ? `（含会员 ${calendar.tier_multiplier}x 加成）`
                        : ""
                    } · 连续签到可叠加里程碑大奖`
                  : "加载签到规则中…"}
              </p>
            </div>
          </div>
        </div>

        <button
          type="button"
          disabled={loading || checking || Boolean(calendar?.checked_today)}
          onClick={() => void handleCheckin()}
          className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-5 py-2.5 text-xs font-bold transition ${
            calendar?.checked_today
              ? "border border-emerald-500/30 bg-emerald-500/10 text-emerald-700"
              : "bg-[var(--mc-ink)] text-[var(--mc-surface)] shadow-sm hover:opacity-90"
          } disabled:cursor-not-allowed`}
        >
          {checking ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : calendar?.checked_today ? (
            <Sparkles className="h-3.5 w-3.5" />
          ) : (
            <Coins className="h-3.5 w-3.5 text-amber-400" />
          )}
          {calendar?.checked_today
            ? "今日已签到"
            : `立即签到 +${calendar?.expected_today_credits ?? 10}`}
        </button>
      </div>

      {error && (
        <div className="mt-3 rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-2 text-xs text-rose-700">
          {error}
        </div>
      )}

      {loading && !calendar ? (
        <div className="flex items-center justify-center py-12 text-xs text-[var(--mc-ink-muted)]">
          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          正在解码月度签到 Bitmap…
        </div>
      ) : (
        calendar && (
          <div className="mt-5 grid gap-5 lg:grid-cols-[1.15fr_0.85fr]">
            {/* 左侧：月度日历网格 */}
            <div className="rounded-2xl border border-[var(--mc-border)]/70 bg-[var(--mc-surface-muted)]/40 p-4">
              <div className="mb-3 flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void loadCalendar(shiftMonth(month ?? calendar.month, -1))}
                    aria-label="上个月"
                    className="cursor-pointer rounded-lg p-1 text-[var(--mc-ink-muted)] hover:bg-[var(--mc-surface)] hover:text-[var(--mc-ink)]"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <span className="font-mono text-xs font-bold tabular-nums">
                    {calendar.month}
                  </span>
                  <button
                    type="button"
                    disabled={calendar.month >= currentMonthStr}
                    onClick={() => void loadCalendar(shiftMonth(month ?? calendar.month, 1))}
                    aria-label="下个月"
                    className="cursor-pointer rounded-lg p-1 text-[var(--mc-ink-muted)] hover:bg-[var(--mc-surface)] hover:text-[var(--mc-ink)] disabled:cursor-not-allowed disabled:opacity-30"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
                <span className="font-mono text-[11px] text-[var(--mc-ink-muted)] tabular-nums">
                  本月已签 {calendar.month_total_days} / {calendar.days_in_month} 天
                </span>
              </div>

              <div className="grid grid-cols-7 gap-1.5 text-center font-mono text-[10px] font-semibold text-[var(--mc-ink-muted)]">
                {WEEKDAYS.map((w) => (
                  <div key={w} className="py-1">
                    {w}
                  </div>
                ))}
              </div>

              <div className="mt-1 grid grid-cols-7 gap-1.5">
                {gridCells.map((cell) => {
                  if (cell.day === null) {
                    return <div key={cell.key} className="h-9" />;
                  }
                  const isBusy = makeupDate === cell.dateStr;
                  return (
                    <button
                      key={cell.key}
                      type="button"
                      disabled={!cell.canMakeup || Boolean(makeupDate)}
                      onClick={() => {
                        if (cell.canMakeup && cell.dateStr) {
                          void handleMakeup(cell.dateStr);
                        }
                      }}
                      title={
                        cell.checked
                          ? cell.isMakeup
                            ? `${cell.dateStr} 已补签`
                            : `${cell.dateStr} 已签到`
                          : cell.canMakeup
                            ? `点击补签 ${cell.dateStr}（${
                                calendar.monthly_free_makeup_remaining > 0
                                  ? `免费，本月剩余 ${calendar.monthly_free_makeup_remaining} 次`
                                  : `消耗 ${calendar.makeup_cost_credits} 积分`
                              }）`
                            : cell.isToday
                              ? "今日待签到"
                              : cell.dateStr
                      }
                      className={`relative flex h-9 flex-col items-center justify-center rounded-xl font-mono text-xs transition ${
                        cell.checked
                          ? "bg-[var(--mc-ink)] font-bold text-[var(--mc-surface)]"
                          : cell.isToday
                            ? "border-2 border-[var(--mc-ink)] bg-[var(--mc-surface)] font-bold text-[var(--mc-ink)]"
                            : cell.canMakeup
                              ? "cursor-pointer border border-dashed border-amber-500/60 bg-amber-500/5 font-semibold text-amber-700 hover:bg-amber-500/15"
                              : "bg-[var(--mc-surface)]/70 text-[var(--mc-ink-muted)]/60"
                      }`}
                    >
                      {isBusy ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <>
                          <span>{cell.day}</span>
                          {cell.isMakeup && (
                            <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-amber-400" />
                          )}
                          {cell.canMakeup && (
                            <span className="text-[8px] leading-none text-amber-600">
                              补
                            </span>
                          )}
                        </>
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[10px] text-[var(--mc-ink-muted)]">
                <div className="flex items-center gap-3">
                  <span className="inline-flex items-center gap-1">
                    <span className="h-2.5 w-2.5 rounded-sm bg-[var(--mc-ink)]" />
                    已签到
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="h-2.5 w-2.5 rounded-sm border border-dashed border-amber-500 bg-amber-500/10" />
                    漏签可点补签
                  </span>
                </div>
                <span className="inline-flex items-center gap-1 font-mono">
                  <RotateCcw className="h-3 w-3" />
                  免费补签剩余 {calendar.monthly_free_makeup_remaining}/
                  {calendar.monthly_free_makeup_quota} · 超额 {calendar.makeup_cost_credits} 分/次
                </span>
              </div>
            </div>

            {/* 右侧：连签统计与里程碑阶梯 */}
            <div className="flex flex-col justify-between gap-3">
              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-2xl bg-[var(--mc-surface-muted)] p-3.5">
                  <div className="flex items-center gap-1.5 text-[11px] text-[var(--mc-ink-muted)]">
                    <Flame className="h-3.5 w-3.5 text-orange-500" />
                    当前连续签到
                  </div>
                  <div className="mt-1.5 font-mono text-2xl font-black tabular-nums">
                    {calendar.current_streak}
                    <span className="ml-1 text-xs font-medium text-[var(--mc-ink-muted)]">
                      天
                    </span>
                  </div>
                </div>
                <div className="rounded-2xl bg-[var(--mc-surface-muted)] p-3.5">
                  <div className="flex items-center gap-1.5 text-[11px] text-[var(--mc-ink-muted)]">
                    <Gift className="h-3.5 w-3.5 text-amber-500" />
                    下一里程碑
                  </div>
                  <div className="mt-1.5 font-mono text-sm font-bold tabular-nums">
                    {calendar.next_milestone ? (
                      <>
                        还差 {Math.max(1, calendar.next_milestone.days - calendar.current_streak)} 天
                        <div className="mt-0.5 text-[11px] text-emerald-600">
                          奖励 +{calendar.next_milestone.bonus} 积分
                        </div>
                      </>
                    ) : (
                      <span className="text-emerald-600">本月里程碑已全达成</span>
                    )}
                  </div>
                </div>
              </div>

              <div className="rounded-2xl border border-[var(--mc-border)]/70 p-3.5">
                <div className="text-xs font-bold">连续签到里程碑奖励</div>
                <div className="mt-2.5 grid grid-cols-2 gap-2">
                  {calendar.milestones.map((ms) => {
                    const reached = calendar.current_streak >= ms.days;
                    return (
                      <div
                        key={ms.days}
                        className={`flex items-center justify-between rounded-xl px-3 py-2 text-xs ${
                          reached
                            ? "bg-emerald-500/12 font-semibold text-emerald-700"
                            : "bg-[var(--mc-surface-muted)] text-[var(--mc-ink-muted)]"
                        }`}
                      >
                        <span>连签 {ms.days} 天</span>
                        <span className="font-mono font-bold tabular-nums">
                          +{ms.bonus}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        )
      )}
    </section>
  );
}
