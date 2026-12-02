"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";

interface CopyButtonProps {
  text: string;
  label?: string;
  copiedLabel?: string;
  variant?: "dark" | "light" | "lime";
  className?: string;
}

export function CopyButton({
  text,
  label = "复制",
  copiedLabel = "已复制",
  variant = "light",
  className = "",
}: CopyButtonProps) {
  const [copied, setCopied] = useState(false);

  async function handleCopy(e: React.MouseEvent) {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // 忽略异常
    }
  }

  const baseStyle = copied
    ? "border-[var(--mc-ink)] bg-[var(--mc-ink)] text-[var(--mc-surface)]"
    : variant === "dark" || variant === "lime"
      ? "border-[var(--mc-ink)] bg-[var(--mc-ink)] text-[var(--mc-surface)] hover:opacity-90"
      : "border-[var(--mc-border)] bg-[var(--mc-surface)] text-[var(--mc-ink)] hover:border-[var(--mc-ink)]";

  return (
    <button
      type="button"
      onClick={handleCopy}
      className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition ${baseStyle} ${className}`}
    >
      {copied ? (
        <Check className="h-3.5 w-3.5" />
      ) : (
        <Copy className="h-3.5 w-3.5" />
      )}
      <span>{copied ? copiedLabel : label}</span>
    </button>
  );
}
