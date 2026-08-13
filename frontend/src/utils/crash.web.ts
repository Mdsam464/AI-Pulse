// Web: Firebase Crashlytics is native-only. No-ops keep shared code simple.
export const crash = {
  recordError(_error: any, _context?: string) {},
  log(_message: string) {},
  setUserId(_id: string) {},
  testCrash() {},
};
