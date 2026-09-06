// Rewarded AdMob ads (native only). Free users can watch a rewarded ad to earn
// one more AI summary. Requires a real Android/iOS build — not Expo Go / web.
import { Platform } from "react-native";
import { initAds, getAdsModule } from "@/src/utils/ads";

const REWARDED_UNIT = process.env.EXPO_PUBLIC_ADMOB_REWARDED_ID || "";

export function adsAvailable(): boolean {
  // AdMob is enabled on Android only. iOS ships without ads for now.
  return Platform.OS === "android" && !!getAdsModule();
}

/**
 * Loads and shows a rewarded ad. Resolves true only if the user earned the
 * reward (watched enough of the ad), false if unavailable / closed early / error.
 */
export async function showRewardedAd(): Promise<boolean> {
  if (!adsAvailable()) return false;
  const mod = getAdsModule();
  const { RewardedAd, RewardedAdEventType, AdEventType, TestIds } = mod;
  // Gather EU/UMP consent and initialize the SDK before requesting an ad.
  await initAds();

  // Use the real unit id in production if provided; otherwise Google's test ad.
  const unitId = __DEV__ || !REWARDED_UNIT ? TestIds.REWARDED : REWARDED_UNIT;

  return new Promise<boolean>((resolve) => {
    let earned = false;
    let settled = false;
    const done = (v: boolean) => {
      if (settled) return;
      settled = true;
      try {
        subs.forEach((u) => u());
      } catch {
        /* ignore */
      }
      resolve(v);
    };

    const rewarded = RewardedAd.createForAdRequest(unitId, {
      requestNonPersonalizedAdsOnly: false,
    });

    const subs: Array<() => void> = [];
    subs.push(
      rewarded.addAdEventListener(RewardedAdEventType.LOADED, () => {
        try {
          rewarded.show();
        } catch {
          done(false);
        }
      })
    );
    subs.push(
      rewarded.addAdEventListener(RewardedAdEventType.EARNED_REWARD, () => {
        earned = true;
      })
    );
    subs.push(rewarded.addAdEventListener(AdEventType.CLOSED, () => done(earned)));
    subs.push(rewarded.addAdEventListener(AdEventType.ERROR, () => done(false)));

    // Safety timeout if the ad never loads.
    setTimeout(() => done(earned), 30000);

    try {
      rewarded.load();
    } catch {
      done(false);
    }
  });
}
