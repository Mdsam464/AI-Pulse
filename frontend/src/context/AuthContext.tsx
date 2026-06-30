import React, { createContext, useContext, useEffect, useState, useCallback } from "react";
import { Platform } from "react-native";
import * as WebBrowser from "expo-web-browser";
import * as Linking from "expo-linking";
import { api, setToken, clearToken, getToken } from "@/src/lib/api";

export type User = {
  id: string;
  email: string;
  name: string;
  picture?: string | null;
  is_admin: boolean;
  onboarding_completed: boolean;
  onboarding?: any;
  is_premium: boolean;
  subscription?: any;
  summary_count: number;
};

type AuthCtx = {
  user: User | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, password: string, name?: string) => Promise<void>;
  googleLogin: () => Promise<void>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
  setUser: (u: User | null) => void;
};

const Context = createContext<AuthCtx>({} as AuthCtx);
export const useAuth = () => useContext(Context);

WebBrowser.maybeCompleteAuthSession();

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const res = await api<{ user: User }>("/auth/me");
      setUser(res.user);
    } catch {
      await clearToken();
      setUser(null);
    }
  }, []);

  const handleSessionId = useCallback(async (sessionId: string) => {
    const res = await api<{ token: string; user: User }>("/auth/google", {
      method: "POST",
      auth: false,
      body: { session_id: sessionId },
    });
    await setToken(res.token);
    setUser(res.user);
  }, []);

  useEffect(() => {
    (async () => {
      try {
        // Web: parse session_id from URL fragment/query first
        if (Platform.OS === "web" && typeof window !== "undefined") {
          const hash = window.location.hash || "";
          const search = window.location.search || "";
          const m = (hash + search).match(/session_id=([^&]+)/);
          if (m) {
            try {
              await handleSessionId(decodeURIComponent(m[1]));
              window.history.replaceState(null, "", window.location.pathname);
              setLoading(false);
              return;
            } catch {
              /* fall through */
            }
          }
        }
        const token = await getToken();
        if (token) {
          await refresh();
        }
      } finally {
        setLoading(false);
      }
    })();
  }, [refresh, handleSessionId]);

  const login = async (email: string, password: string) => {
    const res = await api<{ token: string; user: User }>("/auth/login", {
      method: "POST",
      auth: false,
      body: { email, password },
    });
    await setToken(res.token);
    setUser(res.user);
  };

  const register = async (email: string, password: string, name?: string) => {
    const res = await api<{ token: string; user: User }>("/auth/register", {
      method: "POST",
      auth: false,
      body: { email, password, name },
    });
    await setToken(res.token);
    setUser(res.user);
  };

  const googleLogin = async () => {
    if (Platform.OS === "web" && typeof window !== "undefined") {
      const redirectUrl = window.location.origin + "/";
      window.location.href = `https://auth.emergentagent.com/?redirect=${encodeURIComponent(redirectUrl)}`;
      return;
    }
    const redirectUrl = Linking.createURL("auth");
    const authUrl = `https://auth.emergentagent.com/?redirect=${encodeURIComponent(redirectUrl)}`;
    const result = await WebBrowser.openAuthSessionAsync(authUrl, redirectUrl);
    if (result.type === "success" && result.url) {
      const m = result.url.match(/session_id=([^&]+)/);
      if (m) {
        await handleSessionId(decodeURIComponent(m[1]));
      }
    }
  };

  const logout = async () => {
    try {
      await api("/auth/logout", { method: "POST" });
    } catch {
      /* ignore */
    }
    await clearToken();
    setUser(null);
  };

  return (
    <Context.Provider value={{ user, loading, login, register, googleLogin, logout, refresh, setUser }}>
      {children}
    </Context.Provider>
  );
}
