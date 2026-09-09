// Native (Android) analytics → Firebase Analytics (Google Analytics GA4).
// Firebase is Android-only in this app (excluded from the iOS build); on iOS the
// native module is absent so every call safely no-ops. Web uses analytics.web.ts
// (Mixpanel). Calls are guarded so they never crash where the module is missing.
import { Platform } from "react-native";

type Props = Record<string, any>;

// Lazily require so the app never crashes where the native module is absent (iOS/web).
let fbAnalytics: any = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  fbAnalytics = require("@react-native-firebase/analytics").default;
} catch {
  fbAnalytics = null;
}

function instance(): any | null {
  if (Platform.OS !== "android" || !fbAnalytics) return null;
  try {
    return fbAnalytics();
  } catch {
    return null;
  }
}

// GA4 event names must be snake_case, start with a letter, max 40 chars.
function gaName(event: string): string {
  return event
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40);
}

// GA4 param names must be alphanumeric/underscore; values must be primitives.
function cleanParams(props?: Props): Props | undefined {
  if (!props) return undefined;
  const out: Props = {};
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null) continue;
    const key = k.replace(/[^a-zA-Z0-9_]/g, "_").slice(0, 40);
    out[key] = typeof v === "object" ? JSON.stringify(v) : v;
  }
  return out;
}

export const analytics = {
  track(event: string, props?: Props) {
    try {
      instance()?.logEvent(gaName(event), cleanParams(props));
    } catch {
      /* never let analytics break the app */
    }
  },
  // GA4 standard `screen_view` — populates Firebase screen/engagement reports.
  screen(name: string) {
    try {
      instance()?.logScreenView({ screen_name: name, screen_class: name });
    } catch {
      /* never let analytics break the app */
    }
  },
  identify(id: string) {
    try {
      instance()?.setUserId(id);
    } catch {
      /* ignore */
    }
  },
  // GA4 user properties (values coerced to strings) — used for funnel/segment breakdowns.
  registerSuperProps(props: Props) {
    try {
      const c = instance();
      if (!c) return;
      const out: Record<string, string> = {};
      for (const [k, v] of Object.entries(props)) {
        if (v === undefined || v === null) continue;
        out[k.replace(/[^a-zA-Z0-9_]/g, "_").slice(0, 40)] = String(v);
      }
      c.setUserProperties(out);
    } catch {
      /* ignore */
    }
  },
  // GA4 standard `purchase` event — populates Firebase/GA4 revenue reports.
  trackPurchase(data: { productId: string; productName?: string; plan?: string; value?: number; currency?: string; transactionId?: string }) {
    try {
      const c = instance();
      if (!c) return;
      const items = [{ item_id: data.productId, item_name: data.productName || data.productId }];
      const payload: Props = { items };
      if (typeof data.value === "number") payload.value = data.value;
      if (data.currency) payload.currency = data.currency;
      if (data.transactionId) payload.transaction_id = data.transactionId;
      c.logPurchase(payload);
    } catch {
      /* never let analytics break the app */
    }
  },
  setUser(_props: Props) {
    // Intentionally not forwarding email/name to GA to avoid sending PII.
  },
  reset() {
    try {
      instance()?.resetAnalyticsData();
    } catch {
      /* ignore */
    }
  },
};

export const Events = {
  APP_OPEN: "App Open",
  SIGN_UP: "Sign Up",
  LOGIN: "Login",
  ONBOARDING_COMPLETE: "Onboarding Complete",
  FEED_VIEWED: "Feed Viewed",
  ARTICLE_VIEWED: "Article Viewed",
  AI_SUMMARY_GENERATED: "AI Summary Generated",
  FREE_LIMIT_REACHED: "Free Summary Limit Reached",
  PAYWALL_VIEWED: "Paywall Viewed",
  SUBSCRIBE_TAPPED: "Subscribe Tapped",
  PURCHASE_SUCCESS: "Purchase Success",
  AD_REWARD_STARTED: "Ad Reward Started",
  AD_REWARD_EARNED: "Ad Reward Earned",
  AD_CHOICE_SHOWN: "Ad Choice Shown",
  AD_CHOICE_PREMIUM_TAPPED: "Ad Choice Premium Tapped",
  AD_REWARD_CAPPED: "Ad Reward Capped",
  UPSELL_SHOWN: "Upsell Shown",
  UPSELL_ACCEPTED: "Upsell Accepted",
  UPSELL_DISMISSED: "Upsell Dismissed",
  RATING_PROMPT_SHOWN: "Rating Prompt Shown",
  RATING_POSITIVE: "Rating Positive",
  RATING_NEGATIVE: "Rating Negative",
  RATING_STORE_OPENED: "Rating Store Opened",
  RATING_FEEDBACK_TAPPED: "Rating Feedback Tapped",
  RATING_DISMISSED: "Rating Dismissed",
} as const;
