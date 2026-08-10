// Web has no AdMob — rewarded ads are a no-op. (Ads only run on native builds.)
export function adsAvailable(): boolean {
  return false;
}

export async function showRewardedAd(): Promise<boolean> {
  return false;
}
