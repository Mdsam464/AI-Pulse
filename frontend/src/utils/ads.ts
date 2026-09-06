// Central AdMob init that gathers Google UMP (EU/GDPR) consent BEFORE any ad
// is requested, then initializes the Mobile Ads SDK. Native only.
import { Platform } from "react-native";

let mod: any = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  mod = require("react-native-google-mobile-ads");
} catch {
  mod = null;
}

let initPromise: Promise<void> | null = null;

export function adsAvailable(): boolean {
  // AdMob is enabled on Android only. iOS ships without ads for now.
  return Platform.OS === "android" && !!mod;
}

export function getAdsModule(): any {
  return mod;
}

/**
 * Idempotent. Gathers user consent (shows the UMP consent form only when
 * required — e.g. for EEA/UK users) and then initializes the Mobile Ads SDK.
 * Safe to call from multiple places; the work runs once.
 */
export function initAds(): Promise<void> {
  if (!adsAvailable()) return Promise.resolve();
  if (initPromise) return initPromise;
  initPromise = (async () => {
    try {
      const { AdsConsent } = mod;
      // Requests the latest consent info and presents the consent form if the
      // user is in a region that requires it. No-op for regions that don't.
      await AdsConsent.gatherConsent();
    } catch {
      /* If consent can't be gathered, continue — SDK serves limited ads. */
    }
    try {
      await mod.default().initialize();
    } catch {
      /* ignore */
    }
  })();
  return initPromise;
}

/**
 * Lets users re-open the privacy/consent options (required in the EEA/UK so
 * people can change their choice later). Returns true if a form was shown.
 */
export async function showPrivacyOptions(): Promise<boolean> {
  if (!adsAvailable()) return false;
  try {
    const { AdsConsent } = mod;
    await AdsConsent.showPrivacyOptionsForm();
    return true;
  } catch {
    return false;
  }
}

/** True when the region requires a persistent "privacy options" entry point. */
export async function privacyOptionsRequired(): Promise<boolean> {
  if (!adsAvailable()) return false;
  try {
    const { AdsConsent } = mod;
    const info = await AdsConsent.getConsentInfo();
    const s = info?.privacyOptionsRequirementStatus;
    return s === "REQUIRED" || s === 1;
  } catch {
    return false;
  }
}
