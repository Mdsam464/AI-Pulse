// Native (Android/iOS) analytics is disabled. iOS relies on Apple App Store
// Connect metrics; Android ships without a third-party analytics SDK. The web
// build uses analytics.web.ts (Mixpanel). These no-ops keep shared call sites
// simple so screens can import { analytics, Events } on every platform.
type Props = Record<string, any>;

export const analytics = {
  track(_event: string, _props?: Props) {},
  identify(_id: string) {},
  registerSuperProps(_props: Props) {},
  trackPurchase(_data: {
    productId: string;
    productName?: string;
    plan?: string;
    value?: number;
    currency?: string;
    transactionId?: string;
  }) {},
  setUser(_props: Props) {},
  reset() {},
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
