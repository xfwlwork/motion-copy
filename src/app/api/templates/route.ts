import { NextRequest, NextResponse } from "next/server";
import { readTemplateDb } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const q = searchParams.get("q")?.trim().toLowerCase() ?? "";
  const framework = searchParams.get("framework")?.trim() ?? "";
  const mediaStatus = searchParams.get("mediaStatus")?.trim() ?? "";

  const db = await readTemplateDb();
  let items = db.items;

  if (framework && framework !== "all") {
    items = items.filter((item) => item.framework === framework);
  }
  if (mediaStatus && mediaStatus !== "all") {
    items = items.filter((item) => item.media.status === mediaStatus);
  }
  if (q) {
    items = items.filter((item) => {
      const hay = [
        item.title,
        item.originalName,
        item.repoFullName,
        item.summary,
        item.creativeIntent ?? "",
        ...item.categories,
        ...item.styleTags,
        ...item.techStack,
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }

  return NextResponse.json({
    updatedAt: db.updatedAt,
    total: items.length,
    items,
  });
}
