import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "MotionCopy · 开源 Vibe Motion 动效广场",
  description:
    "自动从 GitHub 发现、结构化抽取并展示 HyperFrames / Remotion 开源动效模板。跳过 AI 从零复刻，找参考，直接拿开源代码 Remix 你的内容。",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN">
      <body className="min-h-screen bg-[#F7F5F0] text-[#181818] antialiased selection:bg-[#C5F038] selection:text-[#181818]">
        {children}
      </body>
    </html>
  );
}
