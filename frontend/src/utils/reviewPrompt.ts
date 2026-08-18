// "Rate us" via the Play Store listing (ASO).
//
// We intentionally do NOT use Google's in-app review API (expo-store-review):
// its native PlayCoreDialogWrapperActivity crashes when launched externally
// (Play pre-launch robots / crawlers), so we open the store listing directly,
// which has no Play Core dependency and zero crash risk.
import * as Linking from "expo-linking";

const PACKAGE = "com.aipulse.app";
const MARKET_URL = `market://details?id=${PACKAGE}`;
const WEB_URL = `https://play.google.com/store/apps/details?id=${PACKAGE}`;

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
