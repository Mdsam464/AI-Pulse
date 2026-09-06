import React, { useEffect } from "react";
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { LogBox } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { useIconFonts } from "@/src/hooks/use-icon-fonts";
import { AuthProvider } from "@/src/context/AuthContext";
import { initializeRevenueCat, SubscriptionProvider } from "@/src/lib/revenuecat";
import AppErrorBoundary from "@/src/components/AppErrorBoundary";
import { analytics, Events } from "@/src/utils/analytics";
import { crash } from "@/src/utils/crash";

LogBox.ignoreAllLogs(true);
SplashScreen.preventAutoHideAsync();

// Configure RevenueCat once per launch (iOS only; no-op elsewhere).
try {
  initializeRevenueCat();
} catch (e) {
  console.warn("RevenueCat unavailable:", e);
}

export default function RootLayout() {
  const [loaded, error] = useIconFonts();

  useEffect(() => {
    if (loaded || error) {
      SplashScreen.hideAsync();
    }
  }, [loaded, error]);

  useEffect(() => {
    analytics.track(Events.APP_OPEN);
  }, []);

  // Global JS error net for ASYNC/promise errors (Error Boundaries only catch
  // render errors). Logs the real message so it's visible in `adb logcat`
  // (filter: "GlobalJSError"), and prevents non-fatal errors from crashing.
  useEffect(() => {
    const eu: any = (global as any).ErrorUtils;
    if (!eu?.setGlobalHandler) return;
    const previous = eu.getGlobalHandler?.();
    eu.setGlobalHandler((error: any, isFatal?: boolean) => {
      crash.recordError(error, isFatal ? "Global handler (FATAL)" : "Global handler (non-fatal)");
      console.log("GlobalJSError", isFatal ? "FATAL" : "non-fatal", error?.message, "\n", error?.stack);
      if (!isFatal && previous) previous(error, isFatal);
    });
    return () => {
      if (previous) eu.setGlobalHandler(previous);
    };
  }, []);

  if (!loaded && !error) return null;

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <AppErrorBoundary>
          <AuthProvider>
            <SubscriptionProvider>
              <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: "#FDFDFB" } }}>
                <Stack.Screen name="index" />
                <Stack.Screen name="welcome" />
                <Stack.Screen name="auth" />
                <Stack.Screen name="onboarding" />
                <Stack.Screen name="(tabs)" />
                <Stack.Screen name="article/[id]" />
                <Stack.Screen name="paywall" options={{ presentation: "modal" }} />
                <Stack.Screen name="admin/index" />
                <Stack.Screen name="contact" />
              </Stack>
            </SubscriptionProvider>
          </AuthProvider>
        </AppErrorBoundary>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
