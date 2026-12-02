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
    cache: "no-store",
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
