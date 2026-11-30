"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";
import type { UserPublic } from "@/types/template";
import { apiFetch, getStoredToken, setStoredToken } from "@/lib/api-client";
import { useTheme } from "./ThemeContext";

interface AuthContextValue {
  user: UserPublic | null;
  loading: boolean;
  hasAdmin: boolean;
  loginModalOpen: boolean;
  setLoginModalOpen: (open: boolean) => void;
  hasPermission: (perm: string) => boolean;
  hasAnyAdminPermission: boolean;
  login: (account: string, password: string) => Promise<UserPublic>;
  register: (username: string, email: string, password: string) => Promise<UserPublic>;
  logout: () => void;
  refreshMe: () => Promise<void>;
  syncThemePreferences: (presetId: string, accentColor: string | null) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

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
    await refreshBootstrap();
    if (!token) {
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      const me = await apiFetch<UserPublic>("/auth/me");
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
      hydrateFromRemote(res.user.theme_preset, res.user.accent_color);
      await refreshBootstrap();
      return res.user;
    },
    [hydrateFromRemote, refreshBootstrap]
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
      await refreshBootstrap();
      return res.user;
    },
    [refreshBootstrap]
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

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        hasAdmin,
        loginModalOpen,
        setLoginModalOpen,
        hasPermission,
        hasAnyAdminPermission,
        login,
        register,
        logout,
        refreshMe,
        syncThemePreferences,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
