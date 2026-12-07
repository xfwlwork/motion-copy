import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ExternalLink, Film, Terminal } from "lucide-react";
import { getTemplateBySlug } from "@/lib/store";
import { fetchBackendPublicJson } from "@/lib/server-backend";
import type { TemplateRecord } from "@/types/template";
import { CopyButton } from "@/components/CopyButton";
import { RemixStudio } from "@/components/RemixStudio";

export const revalidate = 300;

export default async function TemplateDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  // 优先读取 FastAPI 数据库（与广场/制作页数据源统一），不可达时优雅回退本地模板缓存
  const template =
    (await fetchBackendPublicJson<TemplateRecord>(
      `/templates/${encodeURIComponent(slug)}`,
      300
    )) ?? (await getTemplateBySlug(slug));

  if (!template) {
    notFound();
  }

  const mediaSrc = template.media.localPath || template.media.sourceUrl;
  const hasVisualMedia =
    (template.media.status === "ready" ||
      template.media.status === "external_only") &&
    Boolean(mediaSrc);

  const cloneCommand = `git clone ${template.repoUrl}.git\ncd ${template.originalName}\nnpm install\n${template.commands.dev?.split("#")[0].trim() || "npm run dev"}`;

  return (
    <main className="mx-auto max-w-[1160px] px-5 pb-16 pt-8 sm:px-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/plaza"
          className="mc-card inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium text-[var(--mc-ink)]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          广场
        </Link>

        <a
          href={template.repoUrl}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1.5 rounded-full bg-[var(--mc-ink)] px-4 py-1.5 text-xs font-semibold text-[var(--mc-surface)]"
        >
          GitHub
          <ExternalLink className="h-3.5 w-3.5" />
        </a>
      </div>

      <section className="mt-6">
        <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">
          {template.title}
        </h1>
        <div className="mt-1.5 flex flex-wrap items-center gap-2 font-mono text-xs text-[var(--mc-ink-muted)]">
          <span>{template.framework}</span>
          <span>·</span>
          <span>{template.repoFullName}</span>
          {template.width && template.height && (
            <>
              <span>·</span>
              <span>
                {template.width}×{template.height}
              </span>
            </>
          )}
        </div>
      </section>

      <div className="mt-6 grid gap-5 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-6">
          <section className="mc-card overflow-hidden rounded-[22px] p-3">
            <div className="flex min-h-[260px] w-full items-center justify-center overflow-hidden rounded-[16px] bg-[#0F1115]">
              {hasVisualMedia && template.media.kind === "video" ? (
                <video
                  src={mediaSrc}
                  controls
                  autoPlay
                  loop
                  muted
                  playsInline
                  className="max-h-[440px] w-full object-contain"
                />
              ) : hasVisualMedia &&
                (template.media.kind === "gif" ||
                  template.media.kind === "image") ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={mediaSrc}
                  alt={template.title}
                  className="max-h-[440px] w-full object-contain"
                />
              ) : (
                <div className="flex flex-col items-center justify-center py-12 text-center text-white">
                  <Film className="h-7 w-7 opacity-60" />
                  <div className="mt-2 font-mono text-xs">
                    {template.framework}
                  </div>
                </div>
              )}
            </div>
          </section>

          <section className="mc-card rounded-[22px] p-4">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold">
                <Terminal className="h-3.5 w-3.5 text-[var(--mc-ink-muted)]" />
                CLI
              </span>
              <CopyButton text={cloneCommand} label="复制" />
            </div>
            <pre className="mt-2.5 overflow-x-auto rounded-2xl bg-[#0F1115] p-3.5 font-mono text-[11px] text-zinc-200">
              {cloneCommand}
            </pre>
          </section>
        </div>

        <aside id="remix" className="lg:col-span-6">
          <RemixStudio template={template} enableCopyShortcut />
        </aside>
      </div>
    </main>
  );
}
