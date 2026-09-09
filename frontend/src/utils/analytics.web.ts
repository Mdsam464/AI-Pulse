// Web-only Mixpanel analytics (autocapture + session replay).
// Loaded automatically by Metro on the web build; native uses analytics.ts (no-op).
import mixpanel from "mixpanel-browser";

const MIXPANEL_TOKEN = process.env.EXPO_PUBLIC_MIXPANEL_TOKEN || "5caf45aade00e5376717ad3abc8c9f0b";

let ready = false;
try {
  mixpanel.init(MIXPANEL_TOKEN, {
    autocapture: true,
    record_sessions_percent: 100,
  });
  mixpanel.register({ platform: "web" });
  ready = true;
} catch {
  ready = false;
}

type Props = Record<string, any>;

export const analytics = {
  track(event: string, props?: Props) {
    try {
      if (ready) mixpanel.track(event, props);
    } catch {
      /* never let analytics break the app */
    }
  },
  // Mixpanel screen view — a normalized event so screens are trackable in funnels.
  screen(name: string) {
    try {
      if (ready) mixpanel.track("Screen Viewed", { screen: name });
    } catch {
      /* never let analytics break the app */
    }
  },
  identify(id: string) {
    try {
      if (ready) mixpanel.identify(id);
    } catch {
      /* ignore */
    }
  },
  // Super properties attached to every subsequent event (great for funnel breakdowns).
  registerSuperProps(props: Props) {
    try {
      if (ready) mixpanel.register(props);
    } catch {
      /* ignore */
    }
  },
  trackPurchase(data: { productId: string; productName?: string; plan?: string; value?: number; currency?: string; transactionId?: string }) {
    try {
      if (!ready) return;
      mixpanel.track("Purchase", {
        product_id: data.productId,
        plan: data.plan,
        value: data.value,
        currency: data.currency,
        transaction_id: data.transactionId,
      });
      if (typeof data.value === "number") mixpanel.people.track_charge(data.value);
    } catch {
      /* never let analytics break the app */
    }
  },
  setUser(props: Props) {
    try {
      if (ready) mixpanel.people.set(props);
    } catch {
      /* ignore */
    }
  },
  reset() {
    try {
      if (ready) mixpanel.reset();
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
} as const;
