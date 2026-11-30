import { searchMotionRepos } from "../src/lib/github";
import { ingestGitHubRepo } from "../src/lib/extractors";
import { upsertTemplates } from "../src/lib/store";
import type { TemplateRecord } from "../src/types/template";

/**
 * 定时自动发现与同步脚本（支持本地运行与 GitHub Actions Cron）
 * 策略：
 * 1. 保持高质量种子开源动效模板持续同步（包含用户提供的 HyperFrames 真实案例）
 * 2. 通过精确 GitHub Search Query 自动发现最新开源的 HyperFrames / Remotion / Motion Canvas 模板
 * 3. 通过 isQualifiedMotionTemplate 过滤非动效模板噪声
 */
const SEED_REPOS = [
  "nolangz/popup-book-constraints",
  "remotion-dev/template-tiktok",
  "remotion-dev/template-audiogram",
  "remotion-dev/template-code-hike",
  "reactvideoeditor/remotion-templates",
];

const DISCOVERY_QUERIES = [
  '"hyperframes.heygen.com" in:readme',
  'topic:remotion template OR animation stars:>20',
  'topic:motion-canvas template OR animation stars:>10',
];

async function main() {
  const limitArg = Number(process.env.SYNC_LIMIT ?? "8");
  const maxRepos = Number.isFinite(limitArg) && limitArg > 0 ? limitArg : 8;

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
      const isSeed = SEED_REPOS.includes(fullName);
      const record = await ingestGitHubRepo(fullName, {
        requireQualified: !isSeed,
      });
      if (!record) {
        console.log(`  - 过滤非动效模板噪声：${fullName}`);
        continue;
      }
      console.log(
        `  ✓ ${record.title} (${record.framework}, vars=${record.variables.length}, comps=${record.compositions.length}, media=${record.media.status}/${record.media.kind})`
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
