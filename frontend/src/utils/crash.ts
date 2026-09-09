// Native (Android) crash reporting → Firebase Crashlytics. Firebase is Android-only
// in this app (excluded from the iOS build); on iOS the native module is absent so
// every call safely no-ops. Web uses crash.web.ts. Guarded so it never throws where
// the module is missing. Crashlytics only reports from a real build, not Expo Go/web.
import { Platform } from "react-native";

let mod: any = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  mod = require("@react-native-firebase/crashlytics").default;
} catch {
  mod = null;
}

function instance(): any | null {
  if (Platform.OS !== "android" || !mod) return null;
  try {
    return mod();
  } catch {
    return null;
  }
}

export const crash = {
  /** Records a non-fatal error (with optional breadcrumb) to Crashlytics. */
  recordError(error: any, context?: string) {
    try {
      const c = instance();
      if (!c) return;
      if (context) c.log(context);
      const err = error instanceof Error ? error : new Error(String(error?.message ?? error ?? "Unknown error"));
      c.recordError(err);
    } catch {
      /* never let crash reporting crash the app */
    }
  },
  /** Adds a breadcrumb log shown alongside the next crash. */
  log(message: string) {
    try {
      instance()?.log(message);
    } catch {
      /* ignore */
    }
  },
  /** Associates subsequent reports with a user id. */
  setUserId(id: string) {
    try {
      instance()?.setUserId(id);
    } catch {
      /* ignore */
    }
  },
  /** Forces a native crash — used only to verify Crashlytics is wired. */
  testCrash() {
    try {
      instance()?.crash();
    } catch {
      /* ignore */
    }
  },
};
