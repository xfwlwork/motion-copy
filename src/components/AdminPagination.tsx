"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";

interface AdminPaginationProps {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  onPageChange: (nextPage: number) => void;
  onPageSizeChange: (nextSize: number) => void;
  pageSizeOptions?: number[];
}

function buildPageNumbers(current: number, total: number): Array<number | "..."> {
  if (total <= 7) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }
  const pages: Array<number | "..."> = [1];
  const start = Math.max(2, current - 1);
  const end = Math.min(total - 1, current + 1);
  if (start > 2) pages.push("...");
  for (let p = start; p <= end; p++) pages.push(p);
  if (end < total - 1) pages.push("...");
  pages.push(total);
  return pages;
}

export function AdminPagination({
  page,
  pageSize,
  total,
  totalPages,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = [10, 20, 50],
}: AdminPaginationProps) {
  const safeTotalPages = Math.max(1, totalPages);
  const pageNums = buildPageNumbers(page, safeTotalPages);

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--mc-border)]/70 px-4 py-3 text-xs">
      <div className="flex items-center gap-2.5 text-[var(--mc-ink-muted)]">
        <span className="font-mono tabular-nums">共 {total} 条</span>
        <select
          value={pageSize}
          onChange={(e) => onPageSizeChange(Number(e.target.value))}
          aria-label="每页条数"
          className="cursor-pointer rounded-full border border-[var(--mc-border)] bg-[var(--mc-surface)] px-2.5 py-1 font-mono text-[11px] text-[var(--mc-ink)] focus:outline-none"
        >
          {pageSizeOptions.map((n) => (
            <option key={n} value={n}>
              {n} / 页
            </option>
          ))}
        </select>
      </div>

      <div className="flex items-center gap-1">
        <button
          type="button"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
          aria-label="上一页"
          className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border border-[var(--mc-border)] bg-[var(--mc-surface)] text-[var(--mc-ink)] transition hover:border-[var(--mc-ink)] disabled:cursor-not-allowed disabled:opacity-40"
        >
          <ChevronLeft className="h-3.5 w-3.5" />
        </button>

        {pageNums.map((item, idx) =>
          item === "..." ? (
            <span
              key={`ellipsis-${idx}`}
              className="px-1.5 font-mono text-[var(--mc-ink-muted)]"
            >
              …
            </span>
          ) : (
            <button
              key={item}
              type="button"
              onClick={() => onPageChange(item)}
              className={`inline-flex h-7 min-w-[28px] cursor-pointer items-center justify-center rounded-full px-2 font-mono text-[11px] font-semibold tabular-nums transition ${
                item === page
                  ? "bg-[var(--mc-ink)] text-[var(--mc-surface)]"
                  : "text-[var(--mc-ink-muted)] hover:bg-[var(--mc-surface-muted)] hover:text-[var(--mc-ink)]"
              }`}
            >
              {item}
            </button>
          )
        )}

        <button
          type="button"
          disabled={page >= safeTotalPages}
          onClick={() => onPageChange(page + 1)}
          aria-label="下一页"
          className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border border-[var(--mc-border)] bg-[var(--mc-surface)] text-[var(--mc-ink)] transition hover:border-[var(--mc-ink)] disabled:cursor-not-allowed disabled:opacity-40"
        >
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
