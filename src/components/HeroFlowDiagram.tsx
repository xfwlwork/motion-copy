"use client";

import { useEffect, useState } from "react";
import { Code2, Pause, Play, Sparkles } from "lucide-react";

const TOTAL_FRAMES = 180; // 6s @ 30fps 逻辑周期

const SOURCE_REPOS = [
  { name: "HyperFrames", tag: "立体书定格", bars: ["w-8 bg-[#C5F038]", "w-11 bg-[#181818]/20", "w-6 bg-amber-300"] },
  { name: "Remotion", tag: "TikTok 字幕", bars: ["w-10 bg-sky-300", "w-7 bg-[#181818]/20", "w-9 bg-[#C5F038]"] },
  { name: "Three.js", tag: "代码交互演示", bars: ["w-6 bg-emerald-300", "w-10 bg-[#181818]/20", "w-8 bg-violet-300"] },
];

const OUTPUT_CARDS = [
  {
    title: "你的标题",
    subtitle: "替换文案与字幕",
    bg: "from-[#E8EED8] to-[#DCE8C3]",
    accent: "bg-[#181818] text-[#C5F038]",
    chip: "你的标题",
  },
  {
    title: "你的配色",
    subtitle: "一键映射品牌色",
    bg: "from-[#EAE8F6] to-[#DFDCF3]",
    accent: "bg-indigo-600 text-white",
    chip: "主题切换",
  },
  {
    title: "你的内容",
    subtitle: "直出 1080p 成片",
    bg: "from-[#F3EBDD] to-[#EAE0CE]",
    accent: "bg-amber-900 text-amber-100",
    chip: "你的内容",
  },
];

export function HeroFlowDiagram() {
  const [frame, setFrame] = useState(45);
  const [playing, setPlaying] = useState(true);

  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => {
      setFrame((prev) => (prev + 1) % TOTAL_FRAMES);
    }, 33);
    return () => clearInterval(timer);
  }, [playing]);

  // 0..59: 顶部源码高亮；60..119: 中间 Remix 节点激活；120..179: 底部成片依次弹出
  const stage = frame < 60 ? 0 : frame < 120 ? 1 : 2;
  const activeSourceIdx = Math.floor((frame % 60) / 20);
  const activeOutputIdx = Math.floor((frame % 60) / 20);
  const sec = Math.floor(frame / 30);

  return (
    <div className="flex flex-col items-center">
      <div className="relative w-full max-w-[440px] rounded-3xl border border-[#E5E1D8] bg-[#FCFBF8] p-5 shadow-[0_18px_50px_-24px_rgba(24,24,24,0.16)]">
        {/* 顶层：GitHub 开源模板代码片段 */}
        <div className="grid grid-cols-3 gap-2.5">
          {SOURCE_REPOS.map((repo, idx) => {
            const highlighted = stage === 0 && activeSourceIdx === idx;
            return (
              <div
                key={repo.name}
                className={`rounded-2xl border p-2.5 transition-all duration-300 ${
                  highlighted
                    ? "-translate-y-1 border-[#181818] bg-white shadow-md"
                    : "border-[#E8E4DB] bg-white/80"
                }`}
              >
                <div className="flex items-center justify-between text-[10px] font-medium text-[#6B6860]">
                  <span className="truncate">{repo.name}</span>
                  <Code2 className="h-3 w-3 shrink-0 text-[#181818]" />
                </div>
                <div className="mt-2.5 space-y-1.5">
                  {repo.bars.map((barClass, bIdx) => (
                    <div key={bIdx} className={`h-1.5 rounded-full ${barClass}`} />
                  ))}
                </div>
                <div className="mt-2.5 truncate text-[10px] text-[#8B877E]">
                  {repo.tag}
                </div>
              </div>
            );
          })}
        </div>

        {/* 上连线 */}
        <div className="relative my-2.5 flex h-7 items-center justify-center">
          <div className="h-full w-px bg-[#D8D3C8]" />
          <div
            className={`absolute top-1/2 h-px w-[66%] -translate-y-1/2 transition-colors duration-300 ${
              stage === 1 ? "bg-[#181818]" : "bg-[#DDD8CE]"
            }`}
          />
          <div
            className={`absolute h-2 w-2 rounded-full transition-all duration-300 ${
              stage === 1
                ? "scale-125 bg-[#C5F038] ring-4 ring-[#C5F038]/40"
                : "bg-[#C7C1B5]"
            }`}
          />
        </div>

        {/* 中层：AI Remix 转换核心 */}
        <div className="flex items-center justify-center gap-3">
          <div
            className={`inline-flex items-center gap-2 rounded-2xl border px-4 py-2.5 text-xs font-semibold transition-all duration-300 ${
              stage === 1
                ? "scale-105 border-[#181818] bg-[#181818] text-white shadow-lg"
                : "border-[#E2DDD2] bg-white text-[#181818] shadow-sm"
            }`}
          >
            <span
              className={`flex h-5 w-5 items-center justify-center rounded-full ${
                stage === 1
                  ? "bg-[#C5F038] text-[#181818]"
                  : "bg-[#EFECE6] text-[#181818]"
              }`}
            >
              <Sparkles className="h-3 w-3" />
            </span>
            <span>AI + 参数模板</span>
          </div>
          <span className="font-serif text-lg italic tracking-tight text-[#181818]">
            Remix
          </span>
        </div>

        {/* 下连线 */}
        <div className="relative my-2.5 flex h-7 items-center justify-center">
          <div className="h-full w-px bg-[#D8D3C8]" />
          <div
            className={`absolute top-1/2 h-px w-[66%] -translate-y-1/2 transition-colors duration-300 ${
              stage === 2 ? "bg-[#181818]" : "bg-[#DDD8CE]"
            }`}
          />
          <div
            className={`absolute h-2 w-2 rounded-full transition-all duration-300 ${
              stage === 2
                ? "scale-125 bg-[#C5F038] ring-4 ring-[#C5F038]/40"
                : "bg-[#C7C1B5]"
            }`}
          />
        </div>

        {/* 底层：直接输出个性化内容 */}
        <div className="grid grid-cols-3 gap-2.5">
          {OUTPUT_CARDS.map((card, idx) => {
            const highlighted = stage === 2 && activeOutputIdx === idx;
            return (
              <div
                key={card.title}
                className={`flex flex-col justify-between rounded-2xl border bg-gradient-to-br p-2.5 transition-all duration-300 ${card.bg} ${
                  highlighted
                    ? "-translate-y-1 border-[#181818] shadow-md"
                    : "border-[#E5E1D8]"
                }`}
              >
                <div className="flex h-12 items-center justify-center rounded-xl bg-white/75 px-2 text-center">
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${card.accent}`}
                  >
                    {card.chip}
                  </span>
                </div>
                <div className="mt-2">
                  <div className="text-[11px] font-semibold text-[#181818]">
                    {card.title}
                  </div>
                  <div className="text-[10px] text-[#6B6860]">{card.subtitle}</div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 底部迷你播放与进度条（参考 motionface.cc 互动感） */}
      <div className="mt-3 flex w-full max-w-[260px] items-center gap-2.5">
        <button
          type="button"
          onClick={() => setPlaying((p) => !p)}
          aria-label={playing ? "暂停流程图动画" : "播放流程图动画"}
          className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-full border border-[#DDD8CE] bg-white text-[#181818] transition hover:border-[#181818]"
        >
          {playing ? (
            <Pause className="h-3 w-3" />
          ) : (
            <Play className="h-3 w-3 translate-x-[0.5px]" />
          )}
        </button>
        <input
          type="range"
          min={0}
          max={TOTAL_FRAMES - 1}
          value={frame}
          onChange={(e) => {
            setPlaying(false);
            setFrame(Number(e.target.value));
          }}
          aria-label="拖动查看工作流进度"
          className="mc-slider flex-1"
        />
        <span className="tabular-nums font-mono text-[11px] text-[#6B6860]">
          0:0{sec} / 0:06
        </span>
      </div>
    </div>
  );
}
