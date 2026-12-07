"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import type { UserPublic } from "@/types/template";
import { apiFetch, getStoredToken, setStoredToken } from "@/lib/api-client";
import { useTheme } from "./ThemeContext";

interface AuthStateValue {
  user: UserPublic | null;
  loading: boolean;
  hasAdmin: boolean;
  hasPermission: (perm: string) => boolean;
  hasAnyAdminPermission: boolean;
  login: (account: string, password: string) => Promise<UserPublic>;
  register: (username: string, email: string, password: string) => Promise<UserPublic>;
  logout: () => void;
  refreshMe: () => Promise<void>;
  syncThemePreferences: (presetId: string, accentColor: string | null) => Promise<void>;
}

interface LoginModalContextValue {
  loginModalOpen: boolean;
  setLoginModalOpen: (open: boolean) => void;
}

const AuthContext = createContext<AuthStateValue | null>(null);
const LoginModalContext = createContext<LoginModalContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserPublic | null>(null);
  const [loading, setLoading] = useState(true);
  const [hasAdmin, setHasAdmin] = useState(true);
  const [loginModalOpen, setLoginModalOpen] = useState(false);
  const { hydrateFromRemote } = useTheme();

  const refreshBootstrap = useCallback(async () => {
    try {
      const res = await apiFetch<{ hasAdmin: boolean; userCount: number }>(
        "/auth/bootstrap-status"
      );
      setHasAdmin(res.hasAdmin);
    } catch {
      // 忽略网络暂时不可达
    }
  }, []);

  const refreshMe = useCallback(async () => {
    const token = getStoredToken();
    if (!token) {
      await refreshBootstrap();
      setUser(null);
      setLoading(false);
      return;
    }
    // 并行发起 bootstrap 与 /auth/me，消除 1 个串行 RTT Waterfall
    try {
      const [, me] = await Promise.all([
        refreshBootstrap(),
        apiFetch<UserPublic>("/auth/me"),
      ]);
      setUser(me);
      hydrateFromRemote(me.theme_preset, me.accent_color);
    } catch {
      setStoredToken(null);
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, [hydrateFromRemote, refreshBootstrap]);

  useEffect(() => {
    void refreshMe();
  }, [refreshMe]);

  const login = useCallback(
    async (account: string, password: string) => {
      const res = await apiFetch<{ access_token: string; user: UserPublic }>(
        "/auth/login",
        {
          method: "POST",
          body: JSON.stringify({ account, password }),
        }
      );
      setStoredToken(res.access_token);
      setUser(res.user);
      setHasAdmin(true);
      hydrateFromRemote(res.user.theme_preset, res.user.accent_color);
      return res.user;
    },
    [hydrateFromRemote]
  );

  const register = useCallback(
    async (username: string, email: string, password: string) => {
      const res = await apiFetch<{ access_token: string; user: UserPublic }>(
        "/auth/register",
        {
          method: "POST",
          body: JSON.stringify({ username, email, password }),
        }
      );
      setStoredToken(res.access_token);
      setUser(res.user);
      setHasAdmin(true);
      return res.user;
    },
    []
  );

  const logout = useCallback(() => {
    setStoredToken(null);
    setUser(null);
  }, []);

  const hasPermission = useCallback(
    (perm: string) => Boolean(user?.permissions.includes(perm)),
    [user]
  );

  const hasAnyAdminPermission = Boolean(user && user.permissions.length > 0);

  const syncThemePreferences = useCallback(
    async (presetId: string, accentColor: string | null) => {
      if (!user) return;
      try {
        const updated = await apiFetch<UserPublic>("/auth/preferences", {
          method: "PATCH",
          body: JSON.stringify({
            theme_preset: presetId,
            accent_color: accentColor ?? "",
          }),
        });
        setUser(updated);
      } catch {
        // 静默忽略偏好同步失败
      }
    },
    [user]
  );

  const authValue = useMemo<AuthStateValue>(
    () => ({
      user,
      loading,
      hasAdmin,
      hasPermission,
      hasAnyAdminPermission,
      login,
      register,
      logout,
      refreshMe,
      syncThemePreferences,
    }),
    [
      user,
      loading,
      hasAdmin,
      hasPermission,
      hasAnyAdminPermission,
      login,
      register,
      logout,
      refreshMe,
      syncThemePreferences,
    ]
  );

  const modalValue = useMemo<LoginModalContextValue>(
    () => ({ loginModalOpen, setLoginModalOpen }),
    [loginModalOpen]
  );

  return (
    <AuthContext.Provider value={authValue}>
      <LoginModalContext.Provider value={modalValue}>
        {children}
      </LoginModalContext.Provider>
    </AuthContext.Provider>
  );
}

export function useAuthState() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuthState must be used inside AuthProvider");
  return ctx;
}

export function useLoginModal() {
  const ctx = useContext(LoginModalContext);
  if (!ctx) throw new Error("useLoginModal must be used inside AuthProvider");
  return ctx;
}

export function useAuth() {
  const auth = useAuthState();
  const modal = useLoginModal();
  return useMemo(() => ({ ...auth, ...modal }), [auth, modal]);
}
