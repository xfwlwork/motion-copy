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
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="会员与积分拦截"
      onClick={onClose}
    >
      <div
        className="mc-card w-full max-w-md rounded-[26px] p-6 text-[var(--mc-ink)] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[var(--mc-ink)] text-[var(--mc-surface)]">
              {isMembership ? (
                <Crown className="h-4 w-4 text-amber-400" />
              ) : isCredits ? (
                <Coins className="h-4 w-4 text-amber-400" />
              ) : (
                <Gauge className="h-4 w-4" />
              )}
            </span>
            <h3 className="text-base font-bold">
              {isMembership
                ? "SVIP 专享通道"
                : isCredits
                  ? "积分不足"
                  : "并发上限"}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭"
            className="cursor-pointer rounded-full p-1.5 text-[var(--mc-ink-muted)] hover:bg-[var(--mc-surface-muted)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 rounded-2xl bg-[var(--mc-surface-muted)] p-3.5 text-xs">
          {reason.message}
        </div>

        <div className="mt-4 grid grid-cols-3 gap-2 text-center text-xs">
          <div className="rounded-2xl bg-[var(--mc-surface-muted)] p-3">
            <div className="font-bold">快速</div>
            <div className="mt-1 font-mono text-[11px] text-[var(--mc-ink-muted)]">
              5 分 · 1 并发
            </div>
          </div>
          <div className="rounded-2xl border border-[var(--mc-ink)] p-3">
            <div className="font-bold">SVIP</div>
            <div className="mt-1 font-mono text-[11px]">10 分 · 2 并发</div>
          </div>
          <div className="rounded-2xl border border-[var(--mc-ink)] p-3">
            <div className="font-bold">极速</div>
            <div className="mt-1 font-mono text-[11px]">20 分 · 3 并发</div>
          </div>
        </div>

        <div className="mt-5 flex items-center justify-between gap-2 text-xs">
          <span className="font-mono text-[var(--mc-ink-muted)] tabular-nums">
            余额 {user?.credits ?? 0}
          </span>
          <div className="flex items-center gap-2">
            {hasPermission("users:manage") ? (
              <Link
                href="/admin/users"
                onClick={onClose}
                className="inline-flex items-center gap-1 rounded-full bg-[var(--mc-ink)] px-4 py-2 font-semibold text-[var(--mc-surface)]"
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                去开通
              </Link>
            ) : (
              <Link
                href="/me"
                onClick={onClose}
                className="rounded-full bg-[var(--mc-ink)] px-4 py-2 font-semibold text-[var(--mc-surface)]"
              >
                我的积分
              </Link>
            )}
            <button
              type="button"
              onClick={onClose}
              className="cursor-pointer rounded-full border border-[var(--mc-border)] px-4 py-2 font-medium"
            >
              关闭
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
