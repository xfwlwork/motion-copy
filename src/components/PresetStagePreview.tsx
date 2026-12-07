"use client";

import { memo } from "react";
import type { WorkbenchTemplatePreset } from "@/types/template";

interface PresetStagePreviewProps {
  templateId: WorkbenchTemplatePreset["id"];
  accentColor?: string;
  /** 为 true 时持续播放动效；默认 false 仅在卡片悬停时激活，降低同屏多卡 GPU 消耗 */
  active?: boolean;
}

/**
 * 参考图同款极简视觉预览舞台：
 * 不堆文字说明，直接以干净的高对比微缩动效呈现每种标准模板的视觉特征。
 */
export const PresetStagePreview = memo(function PresetStagePreview({
  templateId,
  accentColor = "#2563EB",
  active = false,
}: PresetStagePreviewProps) {
  const stageClass = active ? "mc-stage-active" : "mc-stage-hoverable";

  if (templateId === "popup-quote") {
    return (
      <div
        className={`${stageClass} relative flex aspect-[16/10] w-full items-center justify-center overflow-hidden rounded-[16px] bg-[#F5F6F8]`}
      >
        <div
          className="mc-anim-tilt transform-gpu relative flex h-[58%] w-[64%] flex-col justify-between rounded-2xl p-3.5 shadow-[0_14px_30px_-14px_rgba(37,99,235,0.45)]"
          style={{
            background: `linear-gradient(135deg, ${accentColor}, #6366F1 62%, #E0E7FF)`,
          }}
        >
          <div className="flex items-center justify-between">
            <span className="h-1.5 w-8 rounded-full bg-white/75" />
            <span className="h-2.5 w-2.5 rounded-full bg-white/90" />
          </div>
          <div className="space-y-1.5">
            <div className="h-2 w-4/5 rounded-full bg-white" />
            <div className="h-1.5 w-1/2 rounded-full bg-white/65" />
          </div>
        </div>
      </div>
    );
  }

  if (templateId === "data-pulse") {
    return (
      <div
        className={`${stageClass} relative flex aspect-[16/10] w-full flex-col items-center justify-center overflow-hidden rounded-[16px] bg-[#0E1015] px-5`}
      >
        <div
          className="pointer-events-none absolute inset-0 opacity-45"
          style={{
            background: `radial-gradient(circle at 50% 8%, ${accentColor}88 0%, transparent 62%)`,
          }}
        />
        <div className="relative z-10 font-mono text-2xl font-extrabold tracking-tight text-white tabular-nums">
          10,000+
        </div>
        <div className="relative z-10 mt-3 flex h-7 items-end gap-1.5">
          {[0.55, 0.8, 0.65, 1, 0.72].map((h, i) => (
            <span
              key={i}
              className="mc-anim-bar w-2 rounded-t-sm"
              style={{
                height: `${Math.round(h * 100)}%`,
                backgroundColor: i === 3 ? accentColor : "rgba(255,255,255,0.28)",
                animationDelay: `${i * 180}ms`,
              }}
            />
          ))}
        </div>
      </div>
    );
  }

  if (templateId === "split-comparison") {
    return (
      <div
        className={`${stageClass} relative flex aspect-[16/10] w-full items-center justify-center gap-2 overflow-hidden rounded-[16px] bg-[#10131A] px-3.5`}
      >
        <div className="flex h-[68%] flex-1 flex-col justify-between rounded-xl border border-white/10 bg-white/[0.04] p-2.5">
          <span className="h-1.5 w-8 rounded-full bg-white/25" />
          <div className="space-y-1.5">
            <div className="h-1.5 w-4/5 rounded-full bg-white/40" />
            <div className="h-1.5 w-3/5 rounded-full bg-white/20" />
          </div>
        </div>
        <div
          className="mc-anim-word z-10 flex h-7 w-7 shrink-0 items-center justify-center rounded-full font-mono text-[10px] font-black text-white shadow-lg"
          style={{ backgroundColor: accentColor }}
        >
          VS
        </div>
        <div
          className="flex h-[68%] flex-1 flex-col justify-between rounded-xl border p-2.5"
          style={{
            borderColor: `${accentColor}66`,
            backgroundColor: `${accentColor}1E`,
          }}
        >
          <span
            className="h-1.5 w-8 rounded-full"
            style={{ backgroundColor: accentColor }}
          />
          <div className="space-y-1.5">
            <div className="h-1.5 w-5/6 rounded-full bg-white" />
            <div className="h-1.5 w-2/3 rounded-full bg-white/70" />
          </div>
        </div>
      </div>
    );
  }

  if (templateId === "story-timeline") {
    return (
      <div
        className={`${stageClass} relative flex aspect-[16/10] w-full flex-col items-center justify-center overflow-hidden rounded-[16px] bg-[#0D111A] px-4`}
      >
        <div className="relative flex w-full items-center justify-between px-2">
          <div className="absolute left-3 right-3 top-1/2 h-[2px] -translate-y-1/2 bg-white/15" />
          <div
            className="absolute left-3 top-1/2 h-[2px] w-[58%] -translate-y-1/2"
            style={{ backgroundColor: accentColor }}
          />
          {[0, 1, 2, 3].map((dot) => {
            const activeDot = dot <= 2;
            const current = dot === 2;
            return (
              <span
                key={dot}
                className={`relative z-10 flex items-center justify-center rounded-full border ${
                  current ? "mc-anim-word h-4 w-4" : "h-2.5 w-2.5"
                }`}
                style={{
                  backgroundColor: activeDot ? accentColor : "#1E2433",
                  borderColor: activeDot ? "#FFFFFF" : "rgba(255,255,255,0.25)",
                }}
              />
            );
          })}
        </div>
        <div className="mt-4 w-full rounded-xl border border-white/10 bg-white/[0.05] px-3 py-2.5">
          <div className="flex items-center gap-2">
            <span
              className="h-1.5 w-6 rounded-full"
              style={{ backgroundColor: accentColor }}
            />
            <span className="h-1.5 w-14 rounded-full bg-white/75" />
          </div>
          <div className="mt-2 h-1.5 w-3/4 rounded-full bg-white/30" />
        </div>
      </div>
    );
  }

  if (templateId === "audiogram-wave") {
    return (
      <div
        className={`${stageClass} relative flex aspect-[16/10] w-full flex-col items-center justify-center overflow-hidden rounded-[16px] bg-[#120F18] px-4`}
      >
        <div
          className="pointer-events-none absolute inset-0 opacity-40"
          style={{
            background: `radial-gradient(circle at 50% 48%, ${accentColor}77 0%, transparent 58%)`,
          }}
        />
        <div className="relative z-10 flex items-center gap-3">
          <div
            className="mc-anim-spin flex h-9 w-9 items-center justify-center rounded-full border-2 border-white/25"
            style={{
              background: `conic-gradient(from 0deg, ${accentColor}, #1F1B2E 45%, ${accentColor}88 75%, #1F1B2E)`,
            }}
          >
            <span className="h-2.5 w-2.5 rounded-full bg-[#120F18]" />
          </div>
          <div className="flex h-8 items-center gap-1">
            {[0.4, 0.75, 1, 0.65, 0.9, 0.55, 0.85, 0.45].map((h, i) => (
              <span
                key={i}
                className="mc-anim-wave w-1 rounded-full"
                style={{
                  height: `${Math.round(h * 100)}%`,
                  backgroundColor: i % 2 === 0 ? accentColor : "rgba(255,255,255,0.75)",
                  animationDelay: `${i * 110}ms`,
                }}
              />
            ))}
          </div>
        </div>
        <div className="relative z-10 mt-3 h-1.5 w-2/3 rounded-full bg-white/75" />
      </div>
    );
  }

  if (templateId === "pixel-dialogue") {
    return (
      <div
        className={`${stageClass} relative flex aspect-[16/10] w-full flex-col justify-between overflow-hidden rounded-[16px] bg-[#0B1026] p-3 font-mono`}
      >
        <div className="flex items-center justify-between">
          <div className="mc-anim-hop flex items-end gap-1">
            <div className="grid grid-cols-3 gap-[2px]">
              <span className="h-2 w-2 bg-amber-300" />
              <span className="h-2 w-2 bg-amber-300" />
              <span className="h-2 w-2 bg-amber-300" />
              <span className="h-2 w-2 bg-[#FFE0BD]" />
              <span className="h-2 w-2 bg-[#111827]" />
              <span className="h-2 w-2 bg-[#FFE0BD]" />
              <span className="h-2 w-2" style={{ backgroundColor: accentColor }} />
              <span className="h-2 w-2" style={{ backgroundColor: accentColor }} />
              <span className="h-2 w-2" style={{ backgroundColor: accentColor }} />
            </div>
          </div>
          <div className="flex gap-1.5">
            <span className="h-1 w-1 bg-white/70" />
            <span className="h-1.5 w-1.5 bg-amber-200/80" />
            <span className="h-1 w-1 bg-white/40" />
          </div>
        </div>

        <div className="rounded-sm border-2 border-white/85 bg-[#11182E] px-2.5 py-2 shadow-[2px_2px_0_rgba(255,255,255,0.22)]">
          <div
            className="text-[9px] font-bold tracking-wider"
            style={{ color: accentColor }}
          >
            PIXEL · RPG
          </div>
          <div className="mt-1 flex items-center gap-1">
            <span className="h-1.5 w-16 bg-white/85" />
            <span
              className="mc-anim-word inline-block h-2 w-1.5"
              style={{ backgroundColor: accentColor }}
            />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`${stageClass} relative flex aspect-[16/10] w-full items-center justify-center overflow-hidden rounded-[16px] bg-[#0F1115]`}
    >
      <div className="relative flex h-[78%] w-[38%] flex-col items-center justify-center overflow-hidden rounded-xl border border-white/10 bg-[#171A21] px-2">
        <span className="h-1 w-6 rounded-full bg-white/25" />
        <div
          className="mc-anim-word mt-2.5 font-mono text-[13px] font-black tracking-wider"
          style={{ color: accentColor === "#111111" ? "#34D399" : accentColor }}
        >
          KINETIC
        </div>
        <div className="mt-1.5 flex gap-1">
          <span className="h-1 w-4 rounded-full bg-white/60" />
          <span className="h-1 w-6 rounded-full bg-white/25" />
        </div>
        <div className="mc-anim-shimmer pointer-events-none absolute inset-y-0 w-10 bg-gradient-to-r from-transparent via-white/12 to-transparent" />
      </div>
    </div>
  );
});
