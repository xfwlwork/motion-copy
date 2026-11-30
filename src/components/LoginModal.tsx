"use client";

import { useState } from "react";
import { Loader2, ShieldCheck, UserPlus, LogIn, X } from "lucide-react";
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
      setError(err instanceof Error ? err.message : "操作失败，请稍后重试");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="账号登录与注册"
      onClick={() => setLoginModalOpen(false)}
    >
      <div
        className="w-full max-w-md rounded-3xl border border-[var(--mc-border)] bg-[var(--mc-surface)] p-6 text-[var(--mc-ink)] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h3 className="text-base font-bold">
            {!hasAdmin
              ? "初始化系统管理员账号"
              : effectiveMode === "login"
                ? "登录 MotionCopy"
                : "注册创作者账号"}
          </h3>
          <button
            type="button"
            onClick={() => setLoginModalOpen(false)}
            aria-label="关闭登录弹窗"
            className="cursor-pointer rounded-full p-1.5 text-[var(--mc-ink-muted)] hover:bg-[var(--mc-surface-muted)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {!hasAdmin ? (
          <div className="mt-3 flex items-start gap-2 rounded-2xl border border-[var(--mc-border)] bg-[var(--mc-surface-muted)] p-3 text-xs">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
            <p className="leading-relaxed text-[var(--mc-ink-muted)]">
              当前系统尚未创建管理员。首位注册的账号将自动获得{" "}
              <strong className="text-[var(--mc-ink)]">超级管理员（admin）</strong>{" "}
              权限，可解锁左侧抽屉的「后台管理」（审核编辑 / 用户管理 / 采集管理）。
            </p>
          </div>
        ) : (
          <div className="mt-4 grid grid-cols-2 gap-1 rounded-full bg-[var(--mc-surface-muted)] p-1 text-xs">
            <button
              type="button"
              onClick={() => {
                setMode("login");
                setError(null);
              }}
              className={`inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-full py-1.5 font-semibold transition ${
                mode === "login"
                  ? "bg-[var(--mc-ink)] text-[var(--mc-surface)]"
                  : "text-[var(--mc-ink-muted)]"
              }`}
            >
              <LogIn className="h-3.5 w-3.5" />
              登录
            </button>
            <button
              type="button"
              onClick={() => {
                setMode("register");
                setError(null);
              }}
              className={`inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-full py-1.5 font-semibold transition ${
                mode === "register"
                  ? "bg-[var(--mc-ink)] text-[var(--mc-surface)]"
                  : "text-[var(--mc-ink-muted)]"
              }`}
            >
              <UserPlus className="h-3.5 w-3.5" />
              注册新用户
            </button>
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-4 space-y-3">
          {effectiveMode === "login" ? (
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--mc-ink-muted)]">
                用户名或邮箱
              </label>
              <input
                type="text"
                required
                value={account}
                onChange={(e) => setAccount(e.target.value)}
                placeholder="输入用户名或邮箱"
                className="w-full rounded-xl border border-[var(--mc-border)] bg-[var(--mc-bg)] px-3.5 py-2 text-sm text-[var(--mc-ink)] focus:border-[var(--mc-ink)] focus:outline-none"
              />
            </div>
          ) : (
            <>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--mc-ink-muted)]">
                  用户名
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder={!hasAdmin ? "例如：admin" : "例如：alice"}
                  className="w-full rounded-xl border border-[var(--mc-border)] bg-[var(--mc-bg)] px-3.5 py-2 text-sm text-[var(--mc-ink)] focus:border-[var(--mc-ink)] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--mc-ink-muted)]">
                  邮箱
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@example.com"
                  className="w-full rounded-xl border border-[var(--mc-border)] bg-[var(--mc-bg)] px-3.5 py-2 text-sm text-[var(--mc-ink)] focus:border-[var(--mc-ink)] focus:outline-none"
                />
              </div>
            </>
          )}

          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--mc-ink-muted)]">
              密码（至少 6 位）
            </label>
            <input
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="请输入密码"
              className="w-full rounded-xl border border-[var(--mc-border)] bg-[var(--mc-bg)] px-3.5 py-2 text-sm text-[var(--mc-ink)] focus:border-[var(--mc-ink)] focus:outline-none"
            />
          </div>

          {error && (
            <div className="rounded-xl border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-700">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="mt-2 flex w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-[var(--mc-accent)] py-2.5 text-xs font-bold text-[var(--mc-accent-ink)] transition hover:opacity-90 disabled:opacity-50"
          >
            {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {!hasAdmin
              ? "创建管理员并进入系统"
              : effectiveMode === "login"
                ? "立即登录"
                : "注册并登录"}
          </button>
        </form>
      </div>
    </div>
  );
}
