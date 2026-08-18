// In-app "Rate us" prompt (ASO).
//
// We intentionally do NOT use Google's in-app review API (expo-store-review):
// its native PlayCoreDialogWrapperActivity crashes when launched externally
// (Play pre-launch robots / crawlers), so instead we show our own friendly
// two-step prompt and, for happy users, open the Play Store listing directly
// (no Play Core dependency, zero crash risk).
import { Platform } from "react-native";
import * as Linking from "expo-linking";
import { storage } from "@/src/utils/storage";

const PACKAGE = "com.aipulse.app";
const MARKET_URL = `market://details?id=${PACKAGE}`;
const WEB_URL = `https://play.google.com/store/apps/details?id=${PACKAGE}`;

const KEY_COUNT = "rating_positive_moments";
const KEY_DONE = "rating_prompt_done";
const KEY_SNOOZE_UNTIL = "rating_prompt_snooze_until";

const THRESHOLD = 3; // show after the 3rd positive moment
const SNOOZE_MS = 3 * 24 * 60 * 60 * 1000; // "Maybe later" → wait 3 days

/**
 * Records a positive in-app moment (e.g. reading an article, generating an AI
 * summary). Capped so the counter never grows unbounded. Never throws.
 */
export async function recordPositiveMoment(): Promise<void> {
  try {
    const done = await storage.getItem<boolean>(KEY_DONE, false);
    if (done) return;
    const count = (await storage.getItem<number>(KEY_COUNT, 0)) ?? 0;
    if (count >= THRESHOLD + 1) return;
    await storage.setItem(KEY_COUNT, count + 1);
  } catch {
    /* never disrupt the user for a rating prompt */
  }
}

/**
 * Returns true when it's a good time to show the in-app rating prompt:
 * not already handled, past the positive-moment threshold, and not snoozed.
 * Web is always false (nothing to rate).
 */
export async function shouldShowRatingPrompt(): Promise<boolean> {
  try {
    if (Platform.OS === "web") return false;
    const done = await storage.getItem<boolean>(KEY_DONE, false);
    if (done) return false;
    const count = (await storage.getItem<number>(KEY_COUNT, 0)) ?? 0;
    if (count < THRESHOLD) return false;
    const snoozeUntil = (await storage.getItem<number>(KEY_SNOOZE_UNTIL, 0)) ?? 0;
    if (snoozeUntil && Date.now() < snoozeUntil) return false;
    return true;
  } catch {
    return false;
  }
}

/** Marks the prompt as fully handled — never ask again this install. */
export async function markRatingPromptDone(): Promise<void> {
  try {
    await storage.setItem(KEY_DONE, true);
  } catch {
    /* ignore */
  }
}

/** "Maybe later" — snooze the prompt for a few days, then it may reappear. */
export async function snoozeRatingPrompt(): Promise<void> {
  try {
    await storage.setItem(KEY_SNOOZE_UNTIL, Date.now() + SNOOZE_MS);
  } catch {
    /* ignore */
  }
}

/**
 * Opens the Play Store listing so the user can rate/review the app.
 * Falls back to the https listing if the Play Store app isn't available.
 * Never throws — a rating action must never break the app.
 */
export async function openStoreListing(): Promise<void> {
  try {
    const supported = await Linking.canOpenURL(MARKET_URL);
    await Linking.openURL(supported ? MARKET_URL : WEB_URL);
  } catch {
    try {
      await Linking.openURL(WEB_URL);
    } catch {
      /* ignore */
    }
  }
}
