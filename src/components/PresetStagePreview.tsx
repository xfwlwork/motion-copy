"use client";

import type { WorkbenchTemplatePreset } from "@/types/template";

interface PresetStagePreviewProps {
  templateId: WorkbenchTemplatePreset["id"];
  accentColor?: string;
}

/**
 * 参考图同款极简视觉预览舞台：
 * 不堆文字说明，直接以干净的高对比微缩动效呈现每种标准模板的视觉特征。
 */
export function PresetStagePreview({
  templateId,
  accentColor = "#2563EB",
}: PresetStagePreviewProps) {
  if (templateId === "popup-quote") {
    return (
      <div className="relative flex aspect-[16/10] w-full items-center justify-center overflow-hidden rounded-[16px] bg-[#F5F6F8]">
        <div
          className="mc-anim-tilt transform-gpu will-change-transform relative flex h-[58%] w-[64%] flex-col justify-between rounded-2xl p-3.5 shadow-[0_14px_30px_-14px_rgba(37,99,235,0.45)]"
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
      <div className="relative flex aspect-[16/10] w-full flex-col items-center justify-center overflow-hidden rounded-[16px] bg-[#0E1015] px-5">
        <div
          className="pointer-events-none absolute -top-10 left-1/2 h-28 w-40 -translate-x-1/2 rounded-full opacity-35 blur-2xl"
          style={{ backgroundColor: accentColor }}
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

  return (
    <div className="relative flex aspect-[16/10] w-full items-center justify-center overflow-hidden rounded-[16px] bg-[#0F1115]">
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
}
