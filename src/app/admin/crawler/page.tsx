"use client";

import { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  Trash2,
} from "lucide-react";
import type { CrawlJobRecord, CrawlerRuleRecord } from "@/types/template";
import { apiFetch } from "@/lib/api-client";

export default function AdminCrawlerPage() {
  const [rules, setRules] = useState<CrawlerRuleRecord[]>([]);
  const [jobs, setJobs] = useState<CrawlJobRecord[]>([]);

  // 单仓与批量抓取参数
  const [singleRepo, setSingleRepo] = useState("");
  const [singleAutoPublish, setSingleAutoPublish] = useState(false);
  const [batchLimit, setBatchLimit] = useState(20);
  const [batchAutoPublish, setBatchAutoPublish] = useState(false);
  const [running, setRunning] = useState(false);

  // 新增规则
  const [ruleType, setRuleType] = useState<"seed_repo" | "search_query">("search_query");
  const [ruleValue, setRuleValue] = useState("");
  const [ruleAutoPublish, setRuleAutoPublish] = useState(false);
  const [ruleNote, setRuleNote] = useState("");

  const [toast, setToast] = useState<string | null>(null);

  function showToast(msg: string) {
    setToast(msg);
    setTimeout(() => setToast((c) => (c === msg ? null : c)), 2600);
  }

  const loadAll = useCallback(async () => {
    const [rList, jList] = await Promise.all([
      apiFetch<CrawlerRuleRecord[]>("/admin/crawler/rules"),
      apiFetch<CrawlJobRecord[]>("/admin/crawler/jobs"),
    ]);
    setRules(rList);
    setJobs(jList);
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function runCrawl(mode: "single" | "batch") {
    if (mode === "single" && !singleRepo.trim()) return;
    setRunning(true);
    try {
      const job = await apiFetch<CrawlJobRecord>("/admin/crawler/run", {
        method: "POST",
        body: JSON.stringify({
          mode,
          repo_url: mode === "single" ? singleRepo.trim() : undefined,
          auto_publish: mode === "single" ? singleAutoPublish : batchAutoPublish,
          limit: batchLimit,
        }),
      });
      showToast(
        `采集完成：新增 ${job.created_count}，更新 ${job.updated_count}，失败 ${job.failed_count}`
      );
      if (mode === "single") setSingleRepo("");
      await loadAll();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "采集执行失败");
    } finally {
      setRunning(false);
    }
  }

  async function addRule(e: React.FormEvent) {
    e.preventDefault();
    if (!ruleValue.trim()) return;
    await apiFetch("/admin/crawler/rules", {
      method: "POST",
      body: JSON.stringify({
        rule_type: ruleType,
        value: ruleValue.trim(),
        enabled: true,
        auto_publish: ruleAutoPublish,
        note: ruleNote.trim() || null,
      }),
    });
    setRuleValue("");
    setRuleNote("");
    showToast("已新增采集规则");
    await loadAll();
  }

  async function toggleRule(rule: CrawlerRuleRecord, field: "enabled" | "auto_publish") {
    await apiFetch(`/admin/crawler/rules/${rule.id}`, {
      method: "PATCH",
      body: JSON.stringify({ [field]: !rule[field] }),
    });
    await loadAll();
  }

  async function deleteRule(id: number) {
    await apiFetch(`/admin/crawler/rules/${id}`, { method: "DELETE" });
    showToast("已删除采集规则");
    await loadAll();
  }

  return (
    <div className="space-y-6">
      {toast && (
        <div className="fixed left-1/2 top-5 z-[60] flex -translate-x-1/2 items-center gap-2 rounded-full bg-[var(--mc-ink)] px-4 py-2 text-xs font-medium text-[var(--mc-surface)] shadow-xl">
          <CheckCircle2 className="h-3.5 w-3.5 text-[var(--mc-accent)]" />
          <span>{toast}</span>
        </div>
      )}

      {/* 即时触发采集面板 */}
      <section className="grid gap-4 lg:grid-cols-12">
        <div className="rounded-3xl border border-[var(--mc-border)] bg-[var(--mc-surface)] p-5 lg:col-span-8">
          <h2 className="text-sm font-bold">单仓即时采集（GitHub → 结构化入库）</h2>
          <p className="mt-1 text-xs text-[var(--mc-ink-muted)]">
            默认进入「内容审核编辑」的待审核队列（pending）；勾选自动上架后将直接展示在广场。
          </p>
          <div className="mt-3 flex flex-col gap-2.5 sm:flex-row">
            <input
              type="text"
              value={singleRepo}
              onChange={(e) => setSingleRepo(e.target.value)}
              placeholder="https://github.com/nolangz/popup-book-constraints"
              className="flex-1 rounded-full border border-[var(--mc-border)] bg-[var(--mc-bg)] px-4 py-2 text-xs text-[var(--mc-ink)]"
              disabled={running}
            />
            <button
              type="button"
              disabled={running || !singleRepo.trim()}
              onClick={() => void runCrawl("single")}
              className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-full bg-[var(--mc-ink)] px-5 py-2 text-xs font-semibold text-[var(--mc-surface)] disabled:opacity-50"
            >
              {running ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Play className="h-3.5 w-3.5 text-[var(--mc-accent)]" />
              )}
              立即抓取
            </button>
          </div>
          <label className="mt-2.5 inline-flex cursor-pointer items-center gap-2 text-xs text-[var(--mc-ink-muted)]">
            <input
              type="checkbox"
              checked={singleAutoPublish}
              onChange={(e) => setSingleAutoPublish(e.target.checked)}
            />
            新抓取模板跳过审核直接上架广场（默认先审后发）
          </label>
        </div>

        <div className="flex flex-col justify-between rounded-3xl border border-[var(--mc-border)] bg-[var(--mc-surface)] p-5 lg:col-span-4">
          <div className="space-y-2.5">
            <h2 className="text-sm font-bold">批量规则同步</h2>
            <p className="text-xs text-[var(--mc-ink-muted)]">
              按启用的种子仓库与 GitHub 搜索词批量发现并抽取最新开源动效。
            </p>
            <div className="flex items-center justify-between text-xs">
              <span className="text-[var(--mc-ink-muted)]">单次最多采集数量</span>
              <span className="font-mono font-bold">{batchLimit} 个</span>
            </div>
            <input
              type="range"
              min={6}
              max={40}
              step={2}
              value={batchLimit}
              onChange={(e) => setBatchLimit(Number(e.target.value))}
              className="mc-slider w-full"
            />
            <label className="inline-flex cursor-pointer items-center gap-2 text-[11px] text-[var(--mc-ink-muted)]">
              <input
                type="checkbox"
                checked={batchAutoPublish}
                onChange={(e) => setBatchAutoPublish(e.target.checked)}
              />
              本次批量结果直接上架（默认进待审核）
            </label>
          </div>
          <button
            type="button"
            disabled={running}
            onClick={() => void runCrawl("batch")}
            className="mt-4 inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-full bg-[var(--mc-accent)] py-2.5 text-xs font-bold text-[var(--mc-accent-ink)] disabled:opacity-50"
          >
            {running ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
            立即执行批量规则采集
          </button>
        </div>
      </section>

      {/* 采集规则管理 */}
      <section className="rounded-3xl border border-[var(--mc-border)] bg-[var(--mc-surface)] p-5">
        <h2 className="text-sm font-bold">采集规则与种子仓库清单（{rules.length}）</h2>

        <form onSubmit={addRule} className="mt-3 grid gap-2 sm:grid-cols-12">
          <select
            value={ruleType}
            onChange={(e) => setRuleType(e.target.value as typeof ruleType)}
            className="rounded-full border border-[var(--mc-border)] bg-[var(--mc-bg)] px-3 py-2 text-xs sm:col-span-2"
          >
            <option value="search_query">搜索关键词</option>
            <option value="seed_repo">种子仓库</option>
          </select>
          <input
            type="text"
            value={ruleValue}
            onChange={(e) => setRuleValue(e.target.value)}
            placeholder={
              ruleType === "seed_repo"
                ? "owner/repo"
                : '例如：topic:remotion template stars:>15'
            }
            className="rounded-full border border-[var(--mc-border)] bg-[var(--mc-bg)] px-4 py-2 text-xs sm:col-span-5"
          />
          <input
            type="text"
            value={ruleNote}
            onChange={(e) => setRuleNote(e.target.value)}
            placeholder="备注说明（选填）"
            className="rounded-full border border-[var(--mc-border)] bg-[var(--mc-bg)] px-4 py-2 text-xs sm:col-span-3"
          />
          <button
            type="submit"
            className="inline-flex cursor-pointer items-center justify-center gap-1 rounded-full bg-[var(--mc-ink)] px-4 py-2 text-xs font-semibold text-[var(--mc-surface)] sm:col-span-2"
          >
            <Plus className="h-3.5 w-3.5" />
            添加规则
          </button>
        </form>

        <div className="mt-4 divide-y divide-[var(--mc-border)] text-xs">
          {rules.map((r) => (
            <div
              key={r.id}
              className="flex flex-wrap items-center justify-between gap-2 py-3"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="rounded-md bg-[var(--mc-surface-muted)] px-2 py-0.5 font-mono text-[10px]">
                    {r.rule_type === "seed_repo" ? "种子仓库" : "搜索词"}
                  </span>
                  <span className="font-mono font-semibold">{r.value}</span>
                </div>
                {r.note && (
                  <p className="mt-0.5 text-[11px] text-[var(--mc-ink-muted)]">
                    {r.note}
                  </p>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void toggleRule(r, "auto_publish")}
                  className={`cursor-pointer rounded-full px-2.5 py-1 text-[11px] font-medium ${
                    r.auto_publish
                      ? "bg-[var(--mc-accent)] text-[var(--mc-accent-ink)]"
                      : "border border-[var(--mc-border)] text-[var(--mc-ink-muted)]"
                  }`}
                >
                  {r.auto_publish ? "自动上架" : "先审后发"}
                </button>
                <button
                  type="button"
                  onClick={() => void toggleRule(r, "enabled")}
                  className={`cursor-pointer rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                    r.enabled
                      ? "bg-emerald-500/15 text-emerald-600"
                      : "bg-[var(--mc-surface-muted)] text-[var(--mc-ink-muted)]"
                  }`}
                >
                  {r.enabled ? "已启用" : "已暂停"}
                </button>
                <button
                  type="button"
                  onClick={() => void deleteRule(r.id)}
                  aria-label="删除规则"
                  className="cursor-pointer rounded-full p-1.5 text-[var(--mc-ink-muted)] hover:bg-rose-50 hover:text-rose-600"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 采集历史任务日志 */}
      <section className="rounded-3xl border border-[var(--mc-border)] bg-[var(--mc-surface)] p-5">
        <h2 className="text-sm font-bold">采集任务运行日志（最近 {jobs.length} 条）</h2>
        {jobs.length === 0 ? (
          <p className="mt-3 text-xs text-[var(--mc-ink-muted)]">
            尚无任务运行记录，可点击上方按钮立即触发一次采集。
          </p>
        ) : (
          <div className="mt-3 space-y-3">
            {jobs.map((j) => (
              <div
                key={j.id}
                className="rounded-2xl border border-[var(--mc-border)] bg-[var(--mc-bg)] p-3.5 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-mono">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        j.status === "success"
                          ? "bg-emerald-500/15 text-emerald-600"
                          : j.status === "failed"
                            ? "bg-rose-500/15 text-rose-600"
                            : "bg-amber-500/15 text-amber-600"
                      }`}
                    >
                      {j.status}
                    </span>
                    <span className="font-semibold">{j.target}</span>
                    <span className="text-[var(--mc-ink-muted)]">
                      by {j.triggered_by}
                    </span>
                  </div>
                  <div className="font-mono text-[11px] text-[var(--mc-ink-muted)]">
                    发现 {j.total_found} · 新增 {j.created_count} · 更新 {j.updated_count} · 失败 {j.failed_count}
                  </div>
                </div>
                {j.log_text && (
                  <pre className="mt-2 max-h-32 overflow-auto whitespace-pre-wrap rounded-xl bg-[var(--mc-surface)] p-2.5 font-mono text-[10px] text-[var(--mc-ink-muted)]">
                    {j.log_text}
                  </pre>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
