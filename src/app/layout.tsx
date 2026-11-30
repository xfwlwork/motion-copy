import type { Metadata } from "next";
import "./globals.css";
import { ThemeProvider } from "@/contexts/ThemeContext";
import { AuthProvider } from "@/contexts/AuthContext";
import { AppShell } from "@/components/AppShell";

export const metadata: Metadata = {
  title: "MotionCopy · 开源 Vibe Motion 创作与模板工作台",
  description:
    "左侧抽屉导航工作台、可配置多主题、Python FastAPI 后端与 RBAC 权限管理。自动采集 GitHub 开源动效模板，参数实时调优直接 Remix。",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN" data-theme="paper-lime">
      <body className="min-h-screen bg-[var(--mc-bg)] text-[var(--mc-ink)] antialiased selection:bg-[var(--mc-accent)] selection:text-[var(--mc-accent-ink)]">
        <ThemeProvider>
          <AuthProvider>
            <AppShell>{children}</AppShell>
          </AuthProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
