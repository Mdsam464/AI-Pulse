// Non-iOS (web / Android) stub. RevenueCat is used on iOS only; Android keeps
// its existing expo-iap Google Play flow and web has no store. Keeping this in a
// separate file (revenuecat.ios.tsx has the real impl) ensures `react-native-purchases`
// is never bundled on web/Android.
import React, { createContext, useContext } from "react";

export const rcEnabled = false;
export const REVENUECAT_ENTITLEMENT = "pro";

export function initializeRevenueCat() {
  /* no-op off iOS */
}

const defaults = {
  offering: null as any,
  isSubscribed: false,
  identityReady: false,
  loading: false,
  purchasing: false,
  restoring: false,
  error: "",
  purchase: async (_pkg: any) => false,
  restore: async () => false,
};

const Context = createContext(defaults);
export const useSubscription = () => useContext(Context);

export function SubscriptionProvider({ children }: { children: React.ReactNode }) {
  return <Context.Provider value={defaults}>{children}</Context.Provider>;
}
