import { ingestGitHubRepo } from "../src/lib/extractors";
import { upsertTemplates } from "../src/lib/store";

async function main() {
  const args = process.argv.slice(2).filter(Boolean);
  if (args.length === 0) {
    console.error("用法：npm run ingest:repo -- <github-url-or-owner/repo> [...]");
    console.error("示例：npm run ingest:repo -- https://github.com/nolangz/popup-book-constraints");
    process.exit(1);
  }

  const results = [];
  for (const input of args) {
    console.log(`\n[MotionCopy] 正在抓取并抽取：${input}`);
    try {
      const record = await ingestGitHubRepo(input);
      if (!record) continue;
      console.log(
        `  ✓ 成功：${record.title} | 框架: ${record.framework} | 变量: ${record.variables.length} | 媒体状态: ${record.media.status} (${record.media.kind})`
      );
      results.push(record);
    } catch (err) {
      console.error(`  ✗ 失败 (${input}):`, err instanceof Error ? err.message : err);
    }
  }

  if (results.length > 0) {
    const stats = await upsertTemplates(results);
    console.log(`\n[MotionCopy] 已写入 data/templates.json（本次更新 ${stats.upserted} 条，当前总计 ${stats.total} 条）。`);
  }
}

main();
