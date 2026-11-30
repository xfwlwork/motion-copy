import { searchMotionRepos } from "../src/lib/github";
import { ingestGitHubRepo } from "../src/lib/extractors";
import { upsertTemplates } from "../src/lib/store";
import type { TemplateRecord } from "../src/types/template";

/**
 * 定时自动发现与同步脚本（支持本地运行与 GitHub Actions Cron）
 * 策略：
 * 1. 始终保持种子高质量案例同步更新（如 nolangz/popup-book-constraints）
 * 2. 通过 GitHub Search API 自动发现最新开源的 HyperFrames / Remotion / Vibe Motion 模板
 */
const SEED_REPOS = [
  "nolangz/popup-book-constraints",
];

const DISCOVERY_QUERIES = [
  'hyperframes composition OR "hyperframes.json" in:readme,description',
  '"remotion" template OR showcase stars:>30 pushed:>2025-01-01',
  '"vibe-motion" OR "vibe motion" remotion OR animation stars:>5',
];

async function main() {
  const limitArg = Number(process.env.SYNC_LIMIT ?? "6");
  const maxRepos = Number.isFinite(limitArg) && limitArg > 0 ? limitArg : 6;

  const candidateSet = new Set<string>(SEED_REPOS);

  for (const query of DISCOVERY_QUERIES) {
    if (candidateSet.size >= maxRepos) break;
    console.log(`[Sync] 搜索 GitHub：${query}`);
    try {
      const found = await searchMotionRepos(query, 6);
      for (const repo of found) {
        if (candidateSet.size >= maxRepos) break;
        candidateSet.add(repo.full_name);
      }
    } catch (err) {
      console.warn(
        `[Sync] 搜索跳过 (${query}):`,
        err instanceof Error ? err.message : err
      );
    }
  }

  const ingested: TemplateRecord[] = [];
  for (const fullName of candidateSet) {
    console.log(`[Sync] 抽取仓库：${fullName}`);
    try {
      const record = await ingestGitHubRepo(fullName);
      console.log(
        `  ✓ ${record.title} (${record.framework}, media=${record.media.status}/${record.media.kind})`
      );
      ingested.push(record);
    } catch (err) {
      console.warn(
        `  ✗ 跳过 ${fullName}:`,
        err instanceof Error ? err.message : err
      );
    }
  }

  if (ingested.length > 0) {
    const stats = await upsertTemplates(ingested);
    console.log(
      `\n[Sync] 定时同步完成：更新 ${stats.upserted} 条，库内总计 ${stats.total} 条。`
    );
  } else {
    console.log("\n[Sync] 本次未成功抽取新模板。");
  }
}

main();
