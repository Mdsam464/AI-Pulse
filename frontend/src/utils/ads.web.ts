// Web: AdMob / UMP consent is unavailable. No-ops so shared code stays simple.
export function adsAvailable(): boolean {
  return false;
}
export function getAdsModule(): any {
  return null;
}
export function initAds(): Promise<void> {
  return Promise.resolve();
}
export function showPrivacyOptions(): Promise<boolean> {
  return Promise.resolve(false);
}
export function privacyOptionsRequired(): Promise<boolean> {
  return Promise.resolve(false);
}
