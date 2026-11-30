import { NextRequest, NextResponse } from "next/server";
import { ingestGitHubRepo } from "@/lib/extractors";
import { upsertTemplates } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as { repoUrl?: string };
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
        { error: "未能从该仓库抽取出有效模板信息" },
        { status: 400 }
      );
    }
    const stats = await upsertTemplates([record]);

    return NextResponse.json({
      ok: true,
      template: record,
      total: stats.total,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "抓取并解析 GitHub 仓库失败";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
