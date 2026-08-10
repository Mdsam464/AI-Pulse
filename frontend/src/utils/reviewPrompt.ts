// In-app "Rate us" prompt (ASO). Triggered after a few positive moments so the
// native store-review sheet appears when users are most likely to leave a good rating.
//
// Notes:
// - The native review sheet only appears in real iOS/Android builds — NOT in Expo
//   Go or web preview. On web / when unavailable, this is a safe no-op.
// - The OS heavily throttles how often the sheet shows; we also guard so we only
//   ever ask once per install after the threshold is reached.
import { Platform } from "react-native";
import * as StoreReview from "expo-store-review";
import { storage } from "@/src/utils/storage";

const KEY_COUNT = "aso_positive_moments";
const KEY_DONE = "aso_review_requested";
const THRESHOLD = 3; // ask after the 3rd positive moment

/**
 * Records a positive in-app moment (e.g. reading an article, generating an AI
 * summary). Once THRESHOLD moments are reached, requests a native store review
 * exactly once. Never throws — a rating prompt must never break the app.
 */
export async function recordPositiveMoment(): Promise<void> {
  try {
    if (Platform.OS === "web") return;

    const done = await storage.getItem<boolean>(KEY_DONE, false);
    if (done) return;

    const count = (await storage.getItem<number>(KEY_COUNT, 0)) ?? 0;
    const next = count + 1;
    await storage.setItem(KEY_COUNT, next);
    if (next < THRESHOLD) return;

    const available = await StoreReview.isAvailableAsync();
    if (!available) return;

    await StoreReview.requestReview();
    await storage.setItem(KEY_DONE, true);
  } catch {
    // Silently ignore — never disrupt the user for a rating prompt.
  }
}
