import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "MotionCopy · 开源 Vibe Motion 动效模板库",
  description:
    "自动从 GitHub 发现、结构化抽取并展示 HyperFrames / Remotion 开源动效模板。找参考，直接拿模板 Remix 内容，不再从零手搓。",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN" className="dark">
      <body className="min-h-screen bg-[#09090b] text-zinc-100 antialiased selection:bg-amber-400/30 selection:text-amber-200">
        {children}
      </body>
    </html>
  );
}
