import { NextRequest, NextResponse } from "next/server";
import { ingestGitHubRepo } from "@/lib/extractors";
import { upsertTemplates } from "@/lib/store";
import type { TemplateRecord } from "@/types/template";

export const dynamic = "force-dynamic";

function formatFriendlyError(err: unknown): string {
  const raw = err instanceof Error ? err.message : "抓取并解析 GitHub 仓库失败";
  if (raw.includes("(404)")) {
    return "未找到该仓库（404）：请检查链接拼写，或确认目标仓库为公开仓库（暂不支持私有仓库）。";
  }
  if (raw.includes("(403)") || raw.toLowerCase().includes("rate limit")) {
    return "GitHub API 访问频率已达上限（403）：请在服务端环境变量配置 GITHUB_TOKEN 后重试。";
  }
  return raw;
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      repoUrl?: string;
      mode?: "preview" | "commit";
      template?: TemplateRecord;
    };

    // 模式 2：用户在收录向导第 2 步确认微调后的模板并正式上架
    if (body.mode === "commit" && body.template) {
      const incoming = body.template;
      if (!incoming.slug || !incoming.repoFullName || !incoming.title?.trim()) {
        return NextResponse.json(
          { error: "待上架模板缺少必要字段（slug / repoFullName / title）" },
          { status: 400 }
        );
      }
      const cleaned: TemplateRecord = {
        ...incoming,
        title: incoming.title.trim(),
        summary: incoming.summary.trim(),
        ingestedAt: new Date().toISOString(),
      };
      const stats = await upsertTemplates([cleaned]);
      return NextResponse.json({
        ok: true,
        template: cleaned,
        total: stats.total,
      });
    }

    const repoUrl = body.repoUrl?.trim();
    if (!repoUrl) {
      return NextResponse.json(
        { error: "请提供有效的 GitHub 仓库地址（如 https://github.com/owner/repo）" },
        { status: 400 }
      );
    }

    const record = await ingestGitHubRepo(repoUrl);
    if (!record) {
      return NextResponse.json(
        { error: "未能从该仓库抽取出有效动效模板信息" },
        { status: 400 }
      );
    }

    // 模式 1：仅预抽取预览，不落库，由用户在向导第 2 步微调确认
    if (body.mode === "preview") {
      return NextResponse.json({
        ok: true,
        preview: record,
      });
    }

    // 兼容模式：直接抽取并入库
    const stats = await upsertTemplates([record]);
    return NextResponse.json({
      ok: true,
      template: record,
      total: stats.total,
    });
  } catch (err) {
    return NextResponse.json(
      { error: formatFriendlyError(err) },
      { status: 400 }
    );
  }
}
