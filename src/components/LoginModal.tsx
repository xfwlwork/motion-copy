"use client";

import { useState } from "react";
import { Loader2, X } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";

export function LoginModal() {
  const {
    loginModalOpen,
    setLoginModalOpen,
    hasAdmin,
    login,
    register,
  } = useAuth();

  const [mode, setMode] = useState<"login" | "register">("login");
  const [account, setAccount] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!loginModalOpen) return null;

  const effectiveMode = !hasAdmin ? "register" : mode;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      if (effectiveMode === "login") {
        await login(account, password);
      } else {
        await register(username, email, password);
      }
      setLoginModalOpen(false);
      setAccount("");
      setUsername("");
      setEmail("");
      setPassword("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "操作失败");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="登录与注册"
      onClick={() => setLoginModalOpen(false)}
    >
      <div
        className="mc-card w-full max-w-sm rounded-[24px] p-6 text-[var(--mc-ink)] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h3 className="text-base font-bold">
            {!hasAdmin
              ? "初始化管理员"
              : effectiveMode === "login"
                ? "登录"
                : "注册"}
          </h3>
          <button
            type="button"
            onClick={() => setLoginModalOpen(false)}
            aria-label="关闭"
            className="cursor-pointer rounded-full p-1.5 text-[var(--mc-ink-muted)] hover:bg-[var(--mc-surface-muted)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {hasAdmin && (
          <div className="mt-4 grid grid-cols-2 gap-1 rounded-full bg-[var(--mc-surface-muted)] p-1 text-xs">
            <button
              type="button"
              onClick={() => {
                setMode("login");
                setError(null);
              }}
              className={`cursor-pointer rounded-full py-1.5 font-semibold transition ${
                mode === "login"
                  ? "bg-[var(--mc-ink)] text-[var(--mc-surface)]"
                  : "text-[var(--mc-ink-muted)]"
              }`}
            >
              登录
            </button>
            <button
              type="button"
              onClick={() => {
                setMode("register");
                setError(null);
              }}
              className={`cursor-pointer rounded-full py-1.5 font-semibold transition ${
                mode === "register"
                  ? "bg-[var(--mc-ink)] text-[var(--mc-surface)]"
                  : "text-[var(--mc-ink-muted)]"
              }`}
            >
              注册
            </button>
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-4 space-y-3">
          {effectiveMode === "login" ? (
            <input
              type="text"
              required
              value={account}
              onChange={(e) => setAccount(e.target.value)}
              placeholder="用户名或邮箱"
              className="w-full rounded-xl border border-[var(--mc-border)] bg-[var(--mc-surface-muted)] px-3.5 py-2.5 text-sm focus:border-[var(--mc-ink)] focus:outline-none"
            />
          ) : (
            <>
              <input
                type="text"
                required
                minLength={2}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="用户名"
                className="w-full rounded-xl border border-[var(--mc-border)] bg-[var(--mc-surface-muted)] px-3.5 py-2.5 text-sm focus:border-[var(--mc-ink)] focus:outline-none"
              />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="邮箱"
                className="w-full rounded-xl border border-[var(--mc-border)] bg-[var(--mc-surface-muted)] px-3.5 py-2.5 text-sm focus:border-[var(--mc-ink)] focus:outline-none"
              />
            </>
          )}

          <input
            type="password"
            required
            minLength={6}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="密码（至少 6 位）"
            className="w-full rounded-xl border border-[var(--mc-border)] bg-[var(--mc-surface-muted)] px-3.5 py-2.5 text-sm focus:border-[var(--mc-ink)] focus:outline-none"
          />

          {error && (
            <div className="rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-600">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-[var(--mc-ink)] py-2.5 text-xs font-bold text-[var(--mc-surface)] transition hover:opacity-90 disabled:opacity-50"
          >
            {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {!hasAdmin
              ? "创建管理员"
              : effectiveMode === "login"
                ? "登录"
                : "注册"}
          </button>
        </form>
      </div>
    </div>
  );
}
