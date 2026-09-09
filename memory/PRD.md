# AI Daily — Product Requirements Document

## Original Problem Statement
AI News Mobile App: personalized AI news feed, AI-generated summaries, bookmarks, alerts, premium 7-day free trial, and an admin panel for source/content control. Stack: Expo React Native (TS) + FastAPI + MongoDB.

## Architecture
- **Frontend**: Expo Router file-based routing. Screens: welcome, auth, onboarding, (tabs: Home/Search/Saved/Premium/Settings), article/[id], paywall (modal), admin/index. AuthContext provides session state (JWT in expo-secure-store / localStorage on web). Editorial Light theme (serif headlines, terracotta accent #A3432A).
- **Backend**: FastAPI single server.py, `/api` prefix. JWT auth + Emergent Google OAuth. RSS ingestion via feedparser (6 AI sources, keyword categorization, URL-hash dedup). GPT-5.5 summaries via emergentintegrations (cached, free-tier limited to 3). Mock premium billing.
- **DB (MongoDB)**: users, bookmarks, articles, news_sources, categories, notification_preferences, admin_logs.

## User Personas
- AI enthusiasts, founders/builders, researchers/developers, students.

## Core Requirements (static)
- Welcome + Email/Google auth + mandatory onboarding
- Personalized feed, article detail + AI summary, search, category filters, bookmarks, share
- Alert preferences (push/email), premium 7-day trial + paywall, admin panel

## Implemented (2026-06-30)
- ✅ Welcome screen, Email/password + Google auth, JWT sessions
- ✅ 5-step card onboarding (user type, content types, interests, alert mode, frequency)
- ✅ RSS ingestion (82+ articles), personalized feed with featured hero + category chips
- ✅ Article detail + GPT-5.5 AI summary (cached, free limit 3 → 402 paywall)
- ✅ Search, bookmarks (add/remove/list), native share
- ✅ Notification preferences, premium trial (mock) + elegant blurred paywall
- ✅ Admin panel: stats, source CRUD, manual ingestion, logs (RBAC enforced)
- ✅ Tested: 25/25 backend pytest + full frontend flow passed

## MOCKED / Limitations
- Premium billing is MOCKED (start-trial grants premium directly, no payment processor).
- Apple Sign-In shows unavailable message in preview (requires native build).
- Email/push alert delivery: preferences are stored; actual sending not wired (no email provider / push build).

## Backlog
- **P1**: Real subscription billing (App Store/Play/Stripe), Resend/SendGrid email digests, Emergent push notifications (needs google-services.json + build).
- **P1**: Scheduled background ingestion (cron) + summary pre-generation queue.
- **P2**: Apple Sign-In (native build), bookmark collections/folders, follow companies/labs, audio briefings, community/discussions, multi-language summaries.

## Next Tasks
1. Wire email digests (Resend/SendGrid) for users who chose email alerts.
2. Add scheduled ingestion + dedupe improvements.
3. Real billing integration for the 7-day trial.


## Deployment Fixes (Aug 2026)
- **Android build blocker RESOLVED**: `react-native-google-mobile-ads` downgraded 16.4.0 -> 15.8.3. v16.4.0 pulled Google Play Services Ads 25.4.0 (Kotlin metadata 2.3.0) which the Expo SDK 54 Kotlin 2.1.0 compiler cannot read, failing `:react-native-google-mobile-ads:compileReleaseKotlin`. v15.8.3 uses Ads SDK 24.6.0 (Kotlin metadata 2.1.0) and supports RN 0.81 / new arch. Ad code (rewardedAd.ts, AdBanner.tsx) uses stable APIs unchanged.
- **Security**: Removed exposed Play service-account key `backend/google_play_sa.json` from source (was being bundled into deployment archive). Backend loads credential env-first via `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON`; user must ROTATE the leaked key in Google Cloud and set the new JSON as a deployment secret env var. Local backup at /tmp/google_play_sa.backup.json.
- Build success must be verified by user re-triggering Publish/Android build (native Gradle compile can't be validated in sandbox).

## Account Deletion (Aug 2026)
- Backend: `DELETE /api/auth/account` (auth required) permanently deletes the user plus bookmarks, notification_preferences, and subscriptions. Verified via curl: me 200 -> delete 200 -> me 401 -> login 401.
- Frontend: Settings "Delete Account" row (destructive) with confirm Alert -> AuthContext.deleteAccount() -> clears token/Google session -> redirects to /auth. Satisfies Play/App Store in-app account deletion requirement.

## Play Service Account (rotated, Aug 2026)
- New rotated key set as backend deployment secret env `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON` (compact single-line JSON in backend/.env; NOT in source). Old leaked key deleted by user in Google Cloud.
- Loader hardened to strip surrounding quotes before json.loads. Verified: verify endpoint returns 502 (real Google call) instead of 503 (unconfigured).
- Production requires Redeploy/Publish for the env var to propagate.

## Ad Consent / UMP (Aug 2026)
- Added src/utils/ads.ts (+ads.web.ts): initAds() gathers Google UMP consent via AdsConsent.gatherConsent() BEFORE mobileAds().initialize() and before any ad request. Idempotent.
- rewardedAd.ts awaits initAds() before loading; AdBanner.tsx waits for initAds() (ready gate) before rendering the banner.
- Settings shows conditional "Ad Privacy Settings" row (free users, only when privacyOptionsRequirementStatus REQUIRED -> EEA/UK) calling AdsConsent.showPrivacyOptionsForm().
- REQUIRES user to create+publish a GDPR consent message in AdMob console (Privacy & messaging > European regulations) for the form to actually appear. Native-only; validate on signed build.

## Billing product-query resilience (Aug 2026)
- GooglePlaySubscribe.android.tsx now handles fetchProducts failures: loading state, query-failed state with guidance + "Try again" (reconnect+refetch), and treats empty product list as failure. Prevents dead buttons on "Failed to query products". Restore still available in failed state.
- Root cause of "Failed to query products" is environmental: app must be installed from a Play testing track (Internal/Closed), signed with the Play-expected key, tester account licensed, products/base plans Active, and allow propagation time.

## Play "Unresponsive app" rejection fix (Aug 2026)
- Root cause (most probable): api() had NO network timeout -> if backend slow/unreachable, every screen stuck on infinite spinner = appears frozen/unresponsive.
- Fix: src/lib/api.ts now uses AbortController 15s timeout + graceful network-error (isNetwork). app/(tabs)/index.tsx feed shows error state + Retry (testID feed-retry) on failure; FlatList stays scrollable.
- Verified by testing_agent iteration_13: 25/25 backend pass; all 5 tabs load+scroll; article detail scrolls+summary; network-abort shows Retry and recovers. Ads/billing native-only skipped.
- IMPORTANT for resubmit: ensure production backend is deployed/reachable and the build points to the production EXPO_PUBLIC_BACKEND_URL (redeploy before generating the build).

## Crash resilience for JavascriptException (Aug 2026)
- Added src/components/AppErrorBoundary.tsx wrapping the whole Stack in app/_layout.tsx -> uncaught RENDER errors show a "Something went wrong / Try again" screen instead of a full-app crash.
- Added global ErrorUtils handler in _layout.tsx for ASYNC/promise errors: logs real message as "GlobalJSError" (capture via adb logcat) and prevents non-fatal errors from crashing.
- Verified iteration_14: 25/25 backend pass; zero regression across all tabs/flows. Root JS error still needs the real message from Play Console Android vitals or adb logcat.

## Firebase Crashlytics (Aug 2026)
- Installed @react-native-firebase/crashlytics@26.1.0 (matches app/analytics 26.1.0); config plugin auto-added to app.json; firebase.json added (auto/debug collection). Uses existing google-services.json — no new keys.
- src/utils/crash.ts (native, fully guarded) + crash.web.ts (no-op). Wired into AppErrorBoundary.componentDidCatch and global ErrorUtils handler in _layout.tsx (records JS crashes/non-fatals with breadcrumbs). crash.setUserId on login (x3) and cleared on logout/deleteAccount.
- Admin Overview has "Send Test Crash (Crashlytics)" button (testID admin-test-crash) to verify on real builds.
- Verified iteration_15: zero frontend regression; web no-ops clean. Native delivery requires a real build + Firebase console.

## AD_ID permission fix (Aug 2026)
- Added com.google.android.gms.permission.AD_ID to expo.android.permissions in app.json (recent AdMob/Firebase SDKs no longer auto-add it). Verified present in manifest via `expo config --type introspect`. Regression: iteration_16 zero regression.
- User must: redeploy + new Android build, then in Play Console re-enable release-blocking errors on the Advertising ID declaration.

## Price update (Aug 2026)
- App display/fallback updated: monthly $7.99->$3.99, annual $70.99->$19.99 in backend DEFAULT_PRICING (/api/subscription/pricing), GooglePlaySubscribe.android.tsx static default, and premium.tsx fine print. SmartUpsell savings auto-recompute.
- REAL charged prices must be set in Google Play Console base plans (aipulse-monthly, aipulse-annual) per currency: USD 3.99/19.99, INR 99/599, etc. App shows live localized Play price first; fallback used only when live unavailable.

## Purchase/subscription analytics (Aug 2026)
- Added analytics.trackPurchase in analytics.ts (Firebase GA4 standard `purchase` event via logPurchase: value+currency+items+transaction_id) and analytics.web.ts (Mixpanel Purchase + people.track_charge).
- GooglePlaySubscribe.android.tsx: added paidPhaseFor/priceInfoFor (numeric price+currency from Play pricing phase), captured pending purchase in a ref at buy(); on success fires PURCHASE_SUCCESS + trackPurchase with real value/currency/transaction_id; subscribe_tapped now includes value/currency.
- Native-only; revenue shows in Firebase/GA4 only after a real Play purchase in a signed build. Smoke: app boots clean, no regression.

## Mixpanel funnels/flows (Aug 2026, web-only per user)
- Added events FEED_VIEWED and FREE_LIMIT_REACHED; enriched existing. Super properties via analytics.registerSuperProps (web: mixpanel.register platform/is_premium/plan/logged_in on user change; native: GA4 setUserProperties). platform=web registered at Mixpanel init.
- Feed fires FEED_VIEWED (category,count); article fires FREE_LIMIT_REACHED on 402 before AD_CHOICE_SHOWN.
- Firebase kept on native (dual). Verified web: mixpanel /track + /engage requests fire across login->feed->article->summary. Native funnels not in Mixpanel by design.

## Admin Revenue Dashboard (Aug 2026)
- Backend GET /api/admin/revenue (admin-only): active/trialing/cancelled counts, monthly/annual split (from subscription.base_plan), estimated MRR (active only, annual/12) + ARR, trial_pipeline_mrr, prices, total users. Uses DEFAULT_PRICING USD.
- Frontend admin "Revenue" tab: two MRR/ARR hero cards + stat grid + trial pipeline + estimate note. Verified web e2e (MRR $7.98/ARR $95.76 with seeded data).

## FIX: SoLoader libc++_shared.so startup crash (Aug 2026)
- Crashlytics captured real crash: SoLoaderDSONotFoundError libc++_shared.so at New Architecture startup (DefaultNewArchitectureEntryPoint.load). Play-AAB split delivery + compressed jniLibs -> SoLoader cannot find lib on some devices (esp. x86_64 Play-review emulators). This also explains earlier "unresponsive app" rejection.
- Fix: app.json expo-build-properties -> android.useLegacyPackaging=true. Verified via prebuild: gradle.properties has expo.useLegacyPackaging=true; app/build.gradle jniLibs.useLegacyPackaging=true; reactNativeArchitectures includes x86,x86_64. Managed workflow restored (android/ removed).
- Native config; requires user redeploy + new build to validate on device/Play.

## FIX: Native startup crashes — PlayCoreDialogWrapperActivity + ProxyBillingActivity (Aug 2026, build 1.0.15)
- Crashlytics captured 2 native crashes: (1) PlayCoreDialogWrapperActivity NPE (Bundle.get on null) from Google Play review lib (com.google.android.play:review:2.0.1 -> core-common:2.0.2), pulled in ONLY by expo-store-review; (2) ProxyBillingActivity NPE (getIntentSender on null PendingIntent) from Play Billing 9.1.0 via expo-iap. Both are the same class: Google's exported transparent proxy activities crashing when launched EXTERNALLY (Play pre-launch report robots / crawlers / ADB), NOT by our app. Per Google/RevenueCat docs, ProxyBillingActivity crash is a known billing bug, not app/expo-iap caused, and does not affect real users making valid purchases.
- Fix 1 (review): REMOVED expo-store-review entirely (yarn remove). Replaced in-app review popup with Play Store deep-link in src/utils/reviewPrompt.ts (openStoreListing: market://details?id=com.aipulse.app, fallback https). settings.tsx "Rate AI Pulse" now calls openStoreListing (no Play Core dep, zero crash risk). Removed recordPositiveMoment auto-prompt calls from article/[id].tsx.
- Fix 2 (billing): Added Expo config plugin frontend/plugins/withBillingActivityHardening.js (added to app.json plugins) that marks com.android.billingclient.api.ProxyBillingActivity android:exported=false via manifest merger (tools:node=merge + tools:replace). Blocks external/robot launches; in-app BillingClient launches (same-process) still work.
- Verified: prebuild manifest shows <activity ProxyBillingActivity exported=false tools:node=merge tools:replace> with xmlns:tools present; no PlayCoreDialogWrapperActivity declared. android/ removed (managed workflow restored). Lint clean. testing_agent iteration_17: 25/25 backend pass, all tabs/article/summary/rate flows regress-clean, 0 console errors.
- NATIVE-scope: requires user redeploy + fresh Android build; validate on device / Play Console pre-launch report + Crashlytics.

## In-App Rating Prompt (Aug 2026)
- Replaced the removed native in-app review with a custom cross-platform 2-step prompt (src/components/RatingPromptModal.tsx). Step 1 "Enjoying AI Pulse?" Yes/Not really. Yes -> "Rate on Play Store" (openStoreListing deep-link, marks done). Not really -> "Send Feedback" -> routes to /contact (marks done, avoids bad reviews).
- Gating in src/utils/reviewPrompt.ts: recordPositiveMoment() counts article reads + AI summaries; shouldShowRatingPrompt() true after 3 moments, not done, not snoozed. "Maybe later" snoozes 3 days (snoozeRatingPrompt); rate/feedback mark done permanently. Web returns false (nothing to rate).
- Wired into feed (app/(tabs)/index.tsx) via useFocusEffect with 1.2s delay so it doesn't fight initial load. Analytics events added (RATING_PROMPT_SHOWN/POSITIVE/NEGATIVE/STORE_OPENED/FEEDBACK_TAPPED/DISMISSED).
- Visually verified both steps render (forced-visible screenshots, then reverted to useState(false)). Lint clean. Native store deep-link opens on real device only.

## Branding: replaced Emergent placeholder icon/splash (Aug 2026)
- User reported the default "Start building apps on emergent" splash + Emergent "e" app icon. Generated a custom AI Pulse brand mark via Gemini image gen (nano banana, gemini-3.1-flash-image-preview, EMERGENT_LLM_KEY): a rust/terracotta (#A3432A/#C1634B) glowing pulse-waveform + neural-signal node on charcoal (#1C1917). User approved the concept.
- Processed with PIL into full-bleed dark assets (cropped baked rounded-corners/white margins): assets/images/icon.png (1024), favicon.png (512), splash-image.png (1024), adaptive-icon.png (art at 80% safe-zone on #1C1917). app.json: splash backgroundColor + adaptiveIcon backgroundColor set to #1C1917 for seamless look.
- Icon/splash are baked at build time — requires redeploy + fresh Android build to appear on device; not visible in Expo Go until rebuilt.

## App Store Readiness Work (2026-06)
- Removed Firebase entirely (iOS prebuild blocker); iOS uses Apple App Store Connect analytics. Web keeps Mixpanel.
- AdMob disabled on iOS (crash-safe via Google sample GADApplicationIdentifier); Android ads unchanged.
- Expo bumped to 54.0.37 / expo-constants 18.0.14; expo-doctor 18/18.
- Added Sign in with Apple: native button (auth.tsx), backend /api/auth/apple (JWKS RS256 verify), mirrors /auth/google JWT flow.
- Apple IAP via Emergent-managed RevenueCat (iOS only; Android keeps expo-iap). Products $rc_monthly $3.99/P1M, $rc_annual $19.99/P1Y, 7-day trial. Entitlement "pro". Client-gated + mirrored to backend via /api/subscription/apple/activate so server-enforced summary limit unlocks. See /app/memory/revenuecat.md.
- Rebrand: visible "AI Daily" -> "AI Pulse" (welcome, feed, settings, premium).
- Apple token revocation on account deletion implemented (dormant until backend .env Apple keys set: APPLE_TEAM_ID/APPLE_KEY_ID/APPLE_CLIENT_ID/APPLE_PRIVATE_KEY_PATH). Sign-in now sends authorization_code; backend exchanges for refresh_token; DELETE /auth/account revokes best-effort.
- Google Sign-In gated to hide on iOS until EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID is set.
- Privacy Policy in-app link (settings) shown when EXPO_PUBLIC_PRIVACY_POLICY_URL is set.

### Still needed before App Store submit (user/console side)
- Production backend URL in shipped build (not preview host).
- Paste Privacy Policy URL (set EXPO_PUBLIC_PRIVACY_POLICY_URL) + set it in App Store Connect.
- Provide Apple SIWA key (.p8 + Team/Key/Client IDs) to activate revocation.
- Provide iOS Google client ID (or keep Google hidden on iOS).
- App Store Connect: demo account, App Privacy labels, upload ASC IAP key + create matching products, privacy manifest verification, device/TestFlight testing.

## Correction (2026-06): Firebase is Android-only (not removed)
- Firebase re-added for ANDROID ONLY. Packages @react-native-firebase/app+analytics+crashlytics 26.4.0.
- Do NOT use the official @react-native-firebase config plugins (iOS mod requires GoogleService-Info.plist and breaks iOS prebuild). Instead: custom plugins/withAndroidFirebase.js applies google-services (4.4.2) + crashlytics (3.0.2) Gradle plugins on Android only; android.googleServicesFile=./google-services.json.
- react-native.config.js excludes react-native-google-mobile-ads AND all @react-native-firebase/* from iOS autolinking (platforms.ios=null) -> zero AdMob/Firebase footprint in iOS binary; iOS needs no GoogleService-Info.plist.
- analytics.ts/crash.ts use Firebase but gated to Platform.OS==="android"; iOS no-ops (module absent), web uses Mixpanel.

## iOS build fix (2026-06): correct Firebase/AdMob iOS exclusion
- ROOT CAUSE of failed EAS iOS build (INSTALL_PODS): RNFirebase pods still installed on iOS -> "SPM + static linkage not supported" duplicate symbols. react-native.config.js platform:{ios:null} is IGNORED by Expo SDK 54 autolinking.
- FIX: package.json expo.autolinking with BOTH "apple" and "ios" keys excluding @react-native-firebase/app|analytics|crashlytics + react-native-google-mobile-ads. The react-native-config command (Podfile source) runs platform=ios; apple->ios fallback is one-way, so the "ios" key is REQUIRED.
- Verified: `expo-modules-autolinking react-native-config -p ios` => firebase/admob ABSENT; `-p android` => PRESENT.
