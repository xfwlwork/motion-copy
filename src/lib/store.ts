import fs from "node:fs/promises";
import path from "node:path";
import type { TemplateDatabase, TemplateRecord } from "@/types/template";

const DB_PATH = path.join(process.cwd(), "data", "templates.json");

const EMPTY_DB: TemplateDatabase = {
  version: 1,
  updatedAt: new Date(0).toISOString(),
  items: [],
};

// 基于文件 mtimeMs 的进程内缓存 + O(1) slug 索引，避免每次请求重复读盘 JSON.parse
let cachedMtimeMs = -1;
let cachedDb: TemplateDatabase | null = null;
let cachedBySlug: Map<string, TemplateRecord> = new Map();
let writeQueue: Promise<unknown> = Promise.resolve();

function updateMemoryCache(db: TemplateDatabase, mtimeMs: number) {
  cachedDb = db;
  cachedMtimeMs = mtimeMs;
  const nextMap = new Map<string, TemplateRecord>();
  for (const item of db.items) {
    nextMap.set(item.slug, item);
  }
  cachedBySlug = nextMap;
}

export async function readTemplateDb(): Promise<TemplateDatabase> {
  try {
    const st = await fs.stat(DB_PATH);
    if (cachedDb && cachedMtimeMs === st.mtimeMs) {
      return cachedDb;
    }
    const raw = await fs.readFile(DB_PATH, "utf-8");
    const parsed = JSON.parse(raw) as TemplateDatabase;
    if (!parsed || !Array.isArray(parsed.items)) {
      return { ...EMPTY_DB };
    }
    updateMemoryCache(parsed, st.mtimeMs);
    return parsed;
  } catch {
    return { ...EMPTY_DB };
  }
}

export async function writeTemplateDb(db: TemplateDatabase): Promise<void> {
  const run = async () => {
    await fs.mkdir(path.dirname(DB_PATH), { recursive: true });
    const payload: TemplateDatabase = {
      version: 1,
      updatedAt: new Date().toISOString(),
      items: db.items,
    };
    const tmpPath = `${DB_PATH}.${process.pid}.${Date.now()}.tmp`;
    await fs.writeFile(
      tmpPath,
      JSON.stringify(payload, null, 2) + "\n",
      "utf-8"
    );
    await fs.rename(tmpPath, DB_PATH);
    const st = await fs.stat(DB_PATH);
    updateMemoryCache(payload, st.mtimeMs);
  };
  const next = writeQueue.then(run, run);
  writeQueue = next.catch(() => undefined);
  await next;
}

export async function upsertTemplates(
  records: TemplateRecord[]
): Promise<{ total: number; upserted: number }> {
  const run = async () => {
    const db = await readTemplateDb();
    const bySlug = new Map<string, TemplateRecord>();

    for (const existing of db.items) {
      bySlug.set(existing.slug, existing);
    }
    for (const incoming of records) {
      bySlug.set(incoming.slug, incoming);
    }

    const sorted = Array.from(bySlug.values()).sort((a, b) => {
      if (a.slug === "nolangz--popup-book-constraints") return -1;
      if (b.slug === "nolangz--popup-book-constraints") return 1;
      const aReady = a.media.status === "ready" ? 1 : 0;
      const bReady = b.media.status === "ready" ? 1 : 0;
      if (aReady !== bReady) return bReady - aReady;
      return b.stars - a.stars;
    });

    await fs.mkdir(path.dirname(DB_PATH), { recursive: true });
    const payload: TemplateDatabase = {
      version: 1,
      updatedAt: new Date().toISOString(),
      items: sorted,
    };
    const tmpPath = `${DB_PATH}.${process.pid}.${Date.now()}.tmp`;
    await fs.writeFile(
      tmpPath,
      JSON.stringify(payload, null, 2) + "\n",
      "utf-8"
    );
    await fs.rename(tmpPath, DB_PATH);
    const st = await fs.stat(DB_PATH);
    updateMemoryCache(payload, st.mtimeMs);

    return { total: sorted.length, upserted: records.length };
  };

  const next = writeQueue.then(run, run);
  writeQueue = next.catch(() => undefined);
  return next;
}

export async function getAllTemplates(): Promise<TemplateRecord[]> {
  const db = await readTemplateDb();
  return db.items;
}

export async function getTemplateBySlug(
  slug: string
): Promise<TemplateRecord | undefined> {
  await readTemplateDb();
  return cachedBySlug.get(slug);
}
