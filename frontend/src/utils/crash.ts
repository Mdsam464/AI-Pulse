// Native crash reporting is disabled (Firebase Crashlytics removed). iOS relies
// on Apple's crash reports via App Store Connect. These no-ops keep shared call
// sites simple across platforms; web uses crash.web.ts.
export const crash = {
  recordError(_error: any, _context?: string) {},
  log(_message: string) {},
  setUserId(_id: string) {},
  testCrash() {},
};
