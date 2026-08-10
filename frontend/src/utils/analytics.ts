// Analytics is WEB-ONLY (per project choice). This native/default implementation
// is a safe no-op so imports work everywhere; Metro loads analytics.web.ts on web.
type Props = Record<string, any>;

export const analytics = {
  track(_event: string, _props?: Props) {},
  identify(_id: string) {},
  setUser(_props: Props) {},
  reset() {},
};

// Named event constants keep tracking consistent across the app.
export const Events = {
  APP_OPEN: "App Open",
  SIGN_UP: "Sign Up",
  LOGIN: "Login",
  ONBOARDING_COMPLETE: "Onboarding Complete",
  ARTICLE_VIEWED: "Article Viewed",
  AI_SUMMARY_GENERATED: "AI Summary Generated",
  PAYWALL_VIEWED: "Paywall Viewed",
  SUBSCRIBE_TAPPED: "Subscribe Tapped",
  PURCHASE_SUCCESS: "Purchase Success",
} as const;
