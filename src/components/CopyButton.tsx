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
      // 忽略剪贴板权限异常
    }
  }

  const baseStyle = copied
    ? "border-[#181818] bg-[#C5F038] text-[#181818]"
    : variant === "dark"
      ? "border-[#181818] bg-[#181818] text-white hover:bg-[#2d2d2d]"
      : variant === "lime"
        ? "border-[#b4df2b] bg-[#C5F038] text-[#181818] hover:bg-[#d2f659]"
        : "border-[#DDD8CE] bg-white text-[#181818] hover:border-[#181818]";

  return (
    <button
      type="button"
      onClick={handleCopy}
      className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-medium transition ${baseStyle} ${className}`}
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
