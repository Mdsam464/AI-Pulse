# RevenueCat — integrated (iOS only) (2026-06; reconnected + pricing re-synced)

# NOTE (2026-06): OAuth was revoked once and reconnected by user. Pricing re-pushed:
# $rc_monthly=$3.99/P1M (trial P1W), $rc_annual=$19.99/P1Y (trial P1W). Both attached to "pro".
# OUTSTANDING: App Store product IDs the user created (AIPulse.monthly / AIPulse.annual) must be
# matched to the RevenueCat products' App Store store identifiers in the RevenueCat DASHBOARD —
# the proxy /products endpoint only sets price/duration/trial, NOT the store identifier.

This file is a memory aid for interacting with the user's RevenueCat account via the
integration proxy later. Do NOT store SDK keys / tokens here (they live in frontend/.env).

Scope in this app: **iOS uses RevenueCat** (client-gated premium, mirrored to backend via
`/api/subscription/apple/activate`). **Android keeps its existing expo-iap Google Play flow**
(`/api/subscription/google/verify`) — untouched.

## Identifiers (from /setup response — verbatim)
- rc_project_id: projbd4704d2
- apple_app_id: appa17d1c085f
- play_app_id: app4ee4f3902b
- entitlement_lookup_key: pro
- offering_lookup_key: default
- Packages (package -> product_id, current price):
  - $rc_monthly -> prod6ac6d5949b  ($3.99 / P1M, trial: P1W)
  - $rc_annual  -> prod5ab2d017eb  ($19.99 / P1Y, trial: P1W)
- Dashboard: https://app.revenuecat.com/projects/projbd4704d2

## Status check
    AUTH='Authorization: Bearer <emergent key, pre-substituted by platform>'
    curl -sS -H "$AUTH" "$INTEGRATION_PROXY_URL/internal/revenuecat/projects/ab3ad77c-4ebc-4d77-b605-a68093f8fc6e/status"
If project_state < project_created, re-fetch the RevenueCat playbook via integration_expert.

## Updates to products (integration proxy ONLY — NEVER call RevenueCat REST directly)
- Change price/duration/trial OR add a package (upsert):
  POST $INTEGRATION_PROXY_URL/internal/revenuecat/projects/ab3ad77c-4ebc-4d77-b605-a68093f8fc6e/products
  body: {"products":[{"package":"$rc_monthly","price":3.99,"currency":"USD","period":"P1M","trial":"P1W","prices":[{"amount_micros":3990000,"currency":"USD"}]}]}
  (amount_micros = price × 1,000,000; omit "trial" for none)
- Remove a package:
  DELETE $INTEGRATION_PROXY_URL/internal/revenuecat/projects/ab3ad77c-4ebc-4d77-b605-a68093f8fc6e/products/%24rc_monthly
- Recover identifiers / repopulate .env: re-run the idempotent /setup call.

## Going LIVE (user does these — agent cannot perform/verify)
Needed only for REAL App Store purchases in release builds:
- Upload App Store Connect API key (.p8) to RevenueCat dashboard (Apps → app).
- Create matching auto-renewable subscription products in App Store Connect using the SAME
  product IDs shown in the RevenueCat dashboard, with a 7-day free trial intro offer.
- Build via Emergent Publish, test in TestFlight, then submit.
All steps are in the FAQ section of the payments panel.
