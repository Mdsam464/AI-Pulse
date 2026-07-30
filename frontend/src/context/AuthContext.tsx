import React, { createContext, useContext, useEffect, useState, useCallback } from "react";
import * as WebBrowser from "expo-web-browser";
import * as Google from "expo-auth-session/providers/google";
import { api, setToken, clearToken, getToken } from "@/src/lib/api";

const GOOGLE_WEB_CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
const GOOGLE_ANDROID_CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID;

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
  googleLogin: () => Promise<boolean>;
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

  const [, , promptGoogleAsync] = Google.useIdTokenAuthRequest({
    webClientId: GOOGLE_WEB_CLIENT_ID,
    androidClientId: GOOGLE_ANDROID_CLIENT_ID,
    scopes: ["openid", "email", "profile"],
  });

  const refresh = useCallback(async () => {
    try {
      const res = await api<{ user: User }>("/auth/me");
      setUser(res.user);
    } catch {
      await clearToken();
      setUser(null);
    }
  }, []);

  const handleIdToken = useCallback(async (idToken: string) => {
    const res = await api<{ token: string; user: User }>("/auth/google", {
      method: "POST",
      auth: false,
      body: { id_token: idToken },
    });
    await setToken(res.token);
    setUser(res.user);
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const token = await getToken();
        if (token) {
          await refresh();
        }
      } finally {
        setLoading(false);
      }
    })();
  }, [refresh]);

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

  const googleLogin = async (): Promise<boolean> => {
    const result = await promptGoogleAsync();
    if (result?.type === "success") {
      const idToken =
        (result.params && result.params.id_token) ||
        (result.authentication && (result.authentication as any).idToken);
      if (!idToken) {
        throw { detail: "No Google ID token returned." };
      }
      await handleIdToken(idToken);
      return true;
    } else if (result?.type === "cancel" || result?.type === "dismiss") {
      return false;
    } else {
      throw { detail: "Google sign-in failed." };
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
