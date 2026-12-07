const TOKEN_KEY = "motioncopy_jwt_token_v1";

export function getStoredToken(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string | null): void {
  if (typeof window === "undefined") return;
  try {
    if (token) {
      window.localStorage.setItem(TOKEN_KEY, token);
    } else {
      window.localStorage.removeItem(TOKEN_KEY);
    }
  } catch {
    // 忽略隐私模式写入异常
  }
}

export class ApiError extends Error {
  status: number;
  code?: string;
  data?: Record<string, unknown>;
  constructor(
    status: number,
    message: string,
    code?: string,
    data?: Record<string, unknown>
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

export function isAbortError(err: unknown): boolean {
  return (
    err instanceof DOMException
      ? err.name === "AbortError"
      : Boolean(err && typeof err === "object" && (err as { name?: string }).name === "AbortError")
  );
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(options.headers);
  if (!headers.has("Content-Type") && options.body) {
    headers.set("Content-Type", "application/json");
  }
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const res = await fetch(`/api/v1${path}`, {
    ...options,
    headers,
    cache: options.cache ?? "no-store",
  });

  if (!res.ok) {
    let message = `请求失败 (${res.status})`;
    let code: string | undefined;
    let data: Record<string, unknown> | undefined;
    try {
      const body = (await res.json()) as {
        detail?: string | { code?: string; message?: string; [key: string]: unknown };
        error?: string;
      };
      if (body.detail && typeof body.detail === "object") {
        code = body.detail.code;
        message = body.detail.message || message;
        data = body.detail;
      } else if (typeof body.detail === "string") {
        message = body.detail;
      } else if (body.error) {
        message = body.error;
      }
    } catch {
      // 保持默认错误信息
    }
    throw new ApiError(res.status, message, code, data);
  }

  if (res.status === 204) {
    return undefined as T;
  }
  return (await res.json()) as T;
}

// 轻量客户端只读缓存（TTL + 并发 in-flight Promise 去重，消除跨页重复拉取）
const clientCache = new Map<string, { expiresAt: number; data: unknown }>();
const inFlightRequests = new Map<string, Promise<unknown>>();

export async function cachedApiFetch<T>(
  path: string,
  ttlMs = 60_000,
  options: RequestInit = {}
): Promise<T> {
  const { signal, ...restOptions } = options;
  if (signal?.aborted) {
    throw new DOMException("Aborted", "AbortError");
  }

  const now = Date.now();
  const hit = clientCache.get(path);
  if (hit && hit.expiresAt > now) {
    return hit.data as T;
  }

  // 底层共享请求绝不绑定单个调用方的 AbortSignal，避免 React StrictMode 模拟卸载或切页误杀其他订阅者
  let shared = inFlightRequests.get(path) as Promise<T> | undefined;
  if (!shared) {
    shared = apiFetch<T>(path, {
      ...restOptions,
      cache: restOptions.cache ?? "no-store",
    })
      .then((data) => {
        clientCache.set(path, { expiresAt: Date.now() + ttlMs, data });
        return data;
      })
      .finally(() => {
        inFlightRequests.delete(path);
      });
    inFlightRequests.set(path, shared);
  }

  if (!signal) {
    return shared;
  }

  return new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      reject(new DOMException("Aborted", "AbortError"));
    };
    signal.addEventListener("abort", onAbort, { once: true });
    shared.then(
      (val) => {
        signal.removeEventListener("abort", onAbort);
        resolve(val);
      },
      (err) => {
        signal.removeEventListener("abort", onAbort);
        reject(err);
      }
    );
  });
}

export function invalidateApiCache(prefix?: string): void {
  if (!prefix) {
    clientCache.clear();
    return;
  }
  for (const key of clientCache.keys()) {
    if (key.startsWith(prefix)) clientCache.delete(key);
  }
}
