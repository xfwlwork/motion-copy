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

const THEME_INIT_SCRIPT = `(function(){try{var raw=localStorage.getItem("motioncopy_theme_v2");if(!raw)return;var d=JSON.parse(raw);var allowed={"studio-minimal":1,"paper-lime":1,"obsidian-amber":1,"nordic-sky":1,"midnight-violet":1};var id=d&&allowed[d.presetId]?d.presetId:"studio-minimal";var r=document.documentElement;r.dataset.theme=id;if(d&&d.customAccent&&/^#[0-9a-fA-F]{6}$/.test(d.customAccent)){var h=d.customAccent;var rr=parseInt(h.slice(1,3),16),gg=parseInt(h.slice(3,5),16),bb=parseInt(h.slice(5,7),16);var ink=(0.299*rr+0.587*gg+0.114*bb)/255>0.62?"#111111":"#FFFFFF";r.style.setProperty("--mc-accent",h);r.style.setProperty("--mc-accent-ink",ink);r.style.setProperty("--mc-signal",h);r.style.setProperty("--mc-lime",h);}}catch(e){}})();`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN" data-theme="studio-minimal" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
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
