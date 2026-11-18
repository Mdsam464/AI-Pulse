import React, { createContext, useContext, useEffect, useState, useCallback } from "react";
import { Platform } from "react-native";
import * as AppleAuthentication from "expo-apple-authentication";
import {
  GoogleSignin,
  isSuccessResponse,
  isErrorWithCode,
  statusCodes,
} from "@react-native-google-signin/google-signin";
import { api, setToken, clearToken, getToken } from "@/src/lib/api";
import { analytics, Events } from "@/src/utils/analytics";
import { crash } from "@/src/utils/crash";

const GOOGLE_WEB_CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;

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
  appleLogin: () => Promise<boolean>;
  logout: () => Promise<void>;
  deleteAccount: () => Promise<void>;
  refresh: () => Promise<void>;
  setUser: (u: User | null) => void;
};

const Context = createContext<AuthCtx>({} as AuthCtx);
export const useAuth = () => useContext(Context);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (Platform.OS !== "web") {
      GoogleSignin.configure({
        webClientId: GOOGLE_WEB_CLIENT_ID,
        iosClientId: process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID,
      });
    }
  }, []);

  // Keep analytics super properties in sync with the user's premium status/plan
  // so every event can be broken down by these in funnels.
  useEffect(() => {
    analytics.registerSuperProps({
      is_premium: !!user?.is_premium,
      plan: user?.subscription?.plan || (user?.is_premium ? "premium" : "free"),
      logged_in: !!user,
    });
  }, [user?.is_premium, user?.subscription?.plan, user]);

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
    analytics.identify(res.user.id);
    crash.setUserId(res.user.id);
    analytics.setUser({ $email: res.user.email, $name: res.user.name });
    analytics.track(Events.LOGIN, { method: "google" });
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
    analytics.identify(res.user.id);
    crash.setUserId(res.user.id);
    analytics.setUser({ $email: res.user.email, $name: res.user.name });
    analytics.track(Events.LOGIN, { method: "email" });
  };

  const register = async (email: string, password: string, name?: string) => {
    const res = await api<{ token: string; user: User }>("/auth/register", {
      method: "POST",
      auth: false,
      body: { email, password, name },
    });
    await setToken(res.token);
    setUser(res.user);
    analytics.identify(res.user.id);
    crash.setUserId(res.user.id);
    analytics.setUser({ $email: res.user.email, $name: res.user.name });
    analytics.track(Events.SIGN_UP, { method: "email" });
  };

  const googleLogin = async (): Promise<boolean> => {
    if (Platform.OS === "web") {
      throw { detail: "Google sign-in is available in the mobile app build." };
    }
    if (!GOOGLE_WEB_CLIENT_ID) {
      throw { detail: "Google Web Client ID is not configured." };
    }
    try {
      await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
      const response = await GoogleSignin.signIn();
      if (!isSuccessResponse(response)) {
        return false; // user cancelled
      }
      const idToken = response.data?.idToken;
      if (!idToken) {
        throw { detail: "No Google ID token returned. Check that the Web Client ID is a Web OAuth client." };
      }
      await handleIdToken(idToken);
      return true;
    } catch (e: any) {
      if (isErrorWithCode(e)) {
        if (e.code === statusCodes.SIGN_IN_CANCELLED) return false;
        if (e.code === statusCodes.IN_PROGRESS) return false;
        if (e.code === statusCodes.PLAY_SERVICES_NOT_AVAILABLE) {
          throw { detail: "Google Play Services not available or outdated on this device." };
        }
        if (String(e.code) === "DEVELOPER_ERROR" || String(e.code) === "10") {
          throw {
            detail:
              "Google sign-in config error (DEVELOPER_ERROR). The app's SHA-1 fingerprint likely isn't registered on the Android OAuth client in Google Cloud.",
          };
        }
        throw { detail: `Google sign-in failed (code ${e.code}): ${e.message || ""}` };
      }
      if (e?.detail) throw e;
      throw { detail: `Google sign-in failed: ${e?.message || "unknown error"}` };
    }
  };

  const appleLogin = async (): Promise<boolean> => {
    if (Platform.OS !== "ios") {
      throw { detail: "Apple sign-in is available on iOS only." };
    }
    try {
      const credential = await AppleAuthentication.signInAsync({
        requestedScopes: [
          AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
          AppleAuthentication.AppleAuthenticationScope.EMAIL,
        ],
      });
      const identityToken = credential.identityToken;
      if (!identityToken) {
        throw { detail: "No Apple identity token returned." };
      }
      // Name/email are only provided on the first sign-in — forward them so the
      // backend can persist them (they'll be null on subsequent logins).
      const fn = credential.fullName;
      const name =
        fn && (fn.givenName || fn.familyName)
          ? [fn.givenName, fn.familyName].filter(Boolean).join(" ")
          : undefined;
      const res = await api<{ token: string; user: User }>("/auth/apple", {
        method: "POST",
        auth: false,
        body: {
          identity_token: identityToken,
          authorization_code: credential.authorizationCode || undefined,
          name,
          email: credential.email || undefined,
        },
      });
      await setToken(res.token);
      setUser(res.user);
      analytics.identify(res.user.id);
      crash.setUserId(res.user.id);
      analytics.setUser({ $email: res.user.email, $name: res.user.name });
      analytics.track(Events.LOGIN, { method: "apple" });
      return true;
    } catch (e: any) {
      if (e?.code === "ERR_REQUEST_CANCELED") return false; // user cancelled
      if (e?.detail) throw e;
      throw { detail: `Apple sign-in failed: ${e?.message || "unknown error"}` };
    }
  };

  const logout = async () => {
    // Clear the local session FIRST so logout always works, even if a network
    // call or GoogleSignin (hidden on iOS) hangs. The rest is best-effort.
    await clearToken();
    setUser(null);
    analytics.reset();
    crash.setUserId("");
    api("/auth/logout", { method: "POST" }).catch(() => {});
    if (Platform.OS !== "web") {
      GoogleSignin.signOut().catch(() => {});
    }
  };

  const deleteAccount = async () => {
    await api("/auth/account", { method: "DELETE" });
    if (Platform.OS !== "web") {
      try {
        await GoogleSignin.signOut();
      } catch {
        /* ignore */
      }
    }
    await clearToken();
    setUser(null);
    analytics.reset();
    crash.setUserId("");
  };

  return (
    <Context.Provider value={{ user, loading, login, register, googleLogin, appleLogin, logout, deleteAccount, refresh, setUser }}>
      {children}
    </Context.Provider>
  );
}
