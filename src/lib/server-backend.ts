const BACKEND_ORIGIN =
  process.env.BACKEND_ORIGIN?.trim() || "http://127.0.0.1:8000";

/**
 * 在 Next.js Server Component 中安全预取 FastAPI 公开只读接口（带 ISR 缓存与短超时保护）。
 * 若构建阶段或后端暂未启动，返回 null，交由客户端优雅兜底拉取。
 */
export async function fetchBackendPublicJson<T>(
  path: string,
  revalidateSeconds = 60
): Promise<T | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 5000);
  try {
    const res = await fetch(`${BACKEND_ORIGIN}/api/v1${path}`, {
      signal: ctrl.signal,
      next: { revalidate: revalidateSeconds },
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
