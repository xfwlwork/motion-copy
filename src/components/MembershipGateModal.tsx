"use client";

import Link from "next/link";
import { Coins, Crown, Gauge, ShieldCheck, X } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";

export interface GateReason {
  code: "MEMBERSHIP_REQUIRED" | "INSUFFICIENT_CREDITS" | "CONCURRENCY_LIMIT";
  message: string;
  requiredCredits?: number;
  currentCredits?: number;
}

interface MembershipGateModalProps {
  reason: GateReason | null;
  onClose: () => void;
}

export function MembershipGateModal({
  reason,
  onClose,
}: MembershipGateModalProps) {
  const { user, hasPermission } = useAuth();

  if (!reason) return null;

  const isMembership = reason.code === "MEMBERSHIP_REQUIRED";
  const isCredits = reason.code === "INSUFFICIENT_CREDITS";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="会员与积分拦截提示"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-3xl border border-[var(--mc-border)] bg-[var(--mc-surface)] p-6 text-[var(--mc-ink)] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-2xl bg-[var(--mc-accent)] text-[var(--mc-accent-ink)]">
              {isMembership ? (
                <Crown className="h-5 w-5" />
              ) : isCredits ? (
                <Coins className="h-5 w-5" />
              ) : (
                <Gauge className="h-5 w-5" />
              )}
            </span>
            <div>
              <h3 className="text-base font-extrabold">
                {isMembership
                  ? "SVIP 会员专享通道拦截"
                  : isCredits
                    ? "当前账号积分余额不足"
                    : "已达到并发任务上限"}
              </h3>
              <p className="text-[11px] text-[var(--mc-ink-muted)]">
                流量与算力分级保护 · 保障高并发下稳定出片
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭弹窗"
            className="cursor-pointer rounded-full p-1.5 text-[var(--mc-ink-muted)] hover:bg-[var(--mc-surface-muted)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 rounded-2xl border border-[var(--mc-border)] bg-[var(--mc-bg)] p-4 text-xs leading-relaxed">
          {reason.message}
        </div>

        {/* 权益与通道对比 */}
        <div className="mt-4 grid gap-2.5 sm:grid-cols-3 text-xs">
          <div className="rounded-2xl border border-[var(--mc-border)] bg-[var(--mc-bg)] p-3">
            <div className="font-bold">快速（免费可用）</div>
            <div className="mt-1 font-mono text-[11px] text-[var(--mc-ink-muted)]">
              5 积分/次 · 1 并发
            </div>
            <div className="mt-1 text-[10px] text-[var(--mc-ink-muted)]">
              标准队列 · 720p 预览
            </div>
          </div>
          <div className="rounded-2xl border border-[var(--mc-ink)] bg-[var(--mc-surface-muted)] p-3">
            <div className="flex items-center gap-1 font-bold">
              <Crown className="h-3.5 w-3.5 text-amber-500" />
              SVIP 通道
            </div>
            <div className="mt-1 font-mono text-[11px] font-semibold">
              10 积分/次 · 2 并发
            </div>
            <div className="mt-1 text-[10px] text-[var(--mc-ink-muted)]">
              高优插队 · 1080p 去水印
            </div>
          </div>
          <div className="rounded-2xl border border-[var(--mc-ink)] bg-[var(--mc-surface-muted)] p-3">
            <div className="font-bold">极速快道</div>
            <div className="mt-1 font-mono text-[11px] font-semibold">
              20 积分/次 · 3 并发
            </div>
            <div className="mt-1 text-[10px] text-[var(--mc-ink-muted)]">
              P1 最高优独立通道
            </div>
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-mono text-[var(--mc-ink-muted)]">
            当前：{user?.membership_tier === "svip" ? "SVIP 会员" : "免费用户"} · 余额{" "}
            <strong className="text-[var(--mc-ink)]">{user?.credits ?? 0}</strong> 积分
          </span>
          <div className="flex items-center gap-2">
            {hasPermission("users:manage") ? (
              <Link
                href="/admin/users"
                onClick={onClose}
                className="inline-flex items-center gap-1 rounded-full bg-[var(--mc-accent)] px-4 py-2 font-bold text-[var(--mc-accent-ink)]"
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                去后台开通 SVIP / 充积分
              </Link>
            ) : (
              <Link
                href="/me"
                onClick={onClose}
                className="inline-flex items-center gap-1 rounded-full bg-[var(--mc-ink)] px-4 py-2 font-semibold text-[var(--mc-surface)]"
              >
                查看我的积分与权益
              </Link>
            )}
            <button
              type="button"
              onClick={onClose}
              className="cursor-pointer rounded-full border border-[var(--mc-border)] px-4 py-2 font-medium"
            >
              知道了
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
