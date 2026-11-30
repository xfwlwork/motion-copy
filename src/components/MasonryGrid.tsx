"use client";

import { useEffect, useMemo, useState } from "react";
import type { TemplateRecord } from "@/types/template";

interface MasonryGridProps {
  items: TemplateRecord[];
  renderItem: (item: TemplateRecord) => React.ReactNode;
}

function estimateCardWeight(template: TemplateRecord): number {
  let mediaRatio = 0.65; // 默认 16:10 高度权重
  if (template.media.width && template.media.height && template.media.width > 0) {
    mediaRatio = Math.min(1.65, Math.max(0.5, template.media.height / template.media.width));
  } else if (template.aspectRatio === "9:16") {
    mediaRatio = 1.45;
  } else if (template.aspectRatio === "1:1") {
    mediaRatio = 1.0;
  } else if (template.aspectRatio === "16:9") {
    mediaRatio = 0.62;
  }
  // 加上卡片底部文字区的相对高度权重
  return mediaRatio + 0.52;
}

function getColumnCount(width: number): number {
  if (width >= 1280) return 4;
  if (width >= 960) return 3;
  if (width >= 600) return 2;
  return 1;
}

/**
 * 行优先最短列瀑布流：
 * 保证排序结果（如 Star 最多 / 参数最全）严格遵循从左到右、从上到下的阅读直觉，
 * 同时天然兼容横屏 16:9、方形 1:1、竖屏 9:16 混合比例不裁切。
 */
export function MasonryGrid({ items, renderItem }: MasonryGridProps) {
  const [colCount, setColCount] = useState(3);

  useEffect(() => {
    function syncCols() {
      setColCount(getColumnCount(window.innerWidth));
    }
    syncCols();
    window.addEventListener("resize", syncCols);
    return () => window.removeEventListener("resize", syncCols);
  }, []);

  const columns = useMemo(() => {
    const count = Math.max(1, Math.min(colCount, items.length || 1));
    const cols: TemplateRecord[][] = Array.from({ length: count }, () => []);
    const heights = new Array<number>(count).fill(0);

    for (const item of items) {
      let shortestIdx = 0;
      for (let i = 1; i < count; i++) {
        if (heights[i] < heights[shortestIdx]) {
          shortestIdx = i;
        }
      }
      cols[shortestIdx].push(item);
      heights[shortestIdx] += estimateCardWeight(item);
    }
    return cols;
  }, [items, colCount]);

  return (
    <div
      className="grid items-start gap-5"
      style={{ gridTemplateColumns: `repeat(${columns.length}, minmax(0, 1fr))` }}
    >
      {columns.map((col, colIdx) => (
        <div key={colIdx} className="flex min-w-0 flex-col gap-6">
          {col.map((item) => (
            <div key={item.slug}>{renderItem(item)}</div>
          ))}
        </div>
      ))}
    </div>
  );
}
