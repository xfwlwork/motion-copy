import fs from "node:fs/promises";
import path from "node:path";
import type { TemplateDatabase, TemplateRecord } from "@/types/template";

const DB_PATH = path.join(process.cwd(), "data", "templates.json");

const EMPTY_DB: TemplateDatabase = {
  version: 1,
  updatedAt: new Date(0).toISOString(),
  items: [],
};

export async function readTemplateDb(): Promise<TemplateDatabase> {
  try {
    const raw = await fs.readFile(DB_PATH, "utf-8");
    const parsed = JSON.parse(raw) as TemplateDatabase;
    if (!parsed || !Array.isArray(parsed.items)) {
      return { ...EMPTY_DB };
    }
    return parsed;
  } catch {
    return { ...EMPTY_DB };
  }
}

export async function writeTemplateDb(db: TemplateDatabase): Promise<void> {
  await fs.mkdir(path.dirname(DB_PATH), { recursive: true });
  const payload: TemplateDatabase = {
    version: 1,
    updatedAt: new Date().toISOString(),
    items: db.items,
  };
  await fs.writeFile(DB_PATH, JSON.stringify(payload, null, 2) + "\n", "utf-8");
}

export async function upsertTemplates(
  records: TemplateRecord[]
): Promise<{ total: number; upserted: number }> {
  const db = await readTemplateDb();
  const bySlug = new Map<string, TemplateRecord>();

  for (const existing of db.items) {
    bySlug.set(existing.slug, existing);
  }
  for (const incoming of records) {
    bySlug.set(incoming.slug, incoming);
  }

  // 有可用预览视频/GIF 的优先，再按最新入库/Star 排序（保留用户重点关注的 HyperFrames 案例靠前）
  const sorted = Array.from(bySlug.values()).sort((a, b) => {
    if (a.slug === "nolangz--popup-book-constraints") return -1;
    if (b.slug === "nolangz--popup-book-constraints") return 1;
    const aReady = a.media.status === "ready" ? 1 : 0;
    const bReady = b.media.status === "ready" ? 1 : 0;
    if (aReady !== bReady) return bReady - aReady;
    return b.stars - a.stars;
  });

  await writeTemplateDb({
    version: 1,
    updatedAt: new Date().toISOString(),
    items: sorted,
  });

  return { total: sorted.length, upserted: records.length };
}

export async function getAllTemplates(): Promise<TemplateRecord[]> {
  const db = await readTemplateDb();
  return db.items;
}

export async function getTemplateBySlug(
  slug: string
): Promise<TemplateRecord | undefined> {
  const db = await readTemplateDb();
  return db.items.find((item) => item.slug === slug);
}
