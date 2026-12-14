# Migrating AI Pulse from Emergent to Self-Managed Infrastructure

This repository has been decoupled from Emergent's runtime (`emergentintegrations`, `EMERGENT_LLM_KEY`, container cron/cmd-guard shims) and migrated from MongoDB to **Supabase PostgreSQL** (`asyncpg`). You can run the backend on **Railway / Render / Fly.io** with **Supabase** and **OpenAI**, and ship mobile updates via **Expo EAS**.

---

## 1. Zero-Downtime Checklist for Live Play Store & App Store Users

Because your Play Store (`com.aipulse.app`) and App Store (`com.aipulseus.app`) apps are already live:

1. **Keep the Emergent backend running temporarily** until your new backend is deployed AND your updated app builds are approved on both stores (unless your live builds already use a custom domain you control).
2. **Reuse your exact `JWT_SECRET`** from Emergent so existing users are not logged out when switching to the new backend.
3. **Preserve your signing credentials**:
   - **Android (`com.aipulse.app`)**: Keep the exact same **Upload Keystore** (Play App Signing rejects updates signed with a different upload key unless you request an upload key reset in Play Console).
   - **iOS (`com.aipulseus.app`)**: Use the same Apple Developer account & Bundle ID; EAS can manage or reuse your Distribution Certificate and Provisioning Profile.
   - Do **not** change `expo.android.package` (`com.aipulse.app`) or `expo.ios.bundleIdentifier` (`com.aipulseus.app`) in `frontend/app.json`.

---

## 2. Database: Supabase PostgreSQL (`ai-pulse` / `bbrwvjyilibyqzsjrprn`)

Your Supabase project **`ai-pulse`** (ref `bbrwvjyilibyqzsjrprn`, region `ap-south-1`) is already provisioned and the schema migration (`initial_ai_pulse_schema` from [backend/schema.sql](backend/schema.sql)) is applied with RLS enabled across all 9 tables.

1. Open [Supabase Dashboard -> ai-pulse](https://supabase.com/dashboard/project/bbrwvjyilibyqzsjrprn) -> **Connect** -> **Transaction pooler** (port `6543`) and copy the PostgreSQL URI.
   - *Tip*: Always use the **Pooler** URI (`*.pooler.supabase.com`) for Railway/Render containers because Supabase's direct `db.<ref>.supabase.co` host is IPv6-only by default. `backend/server.py` sets `statement_cache_size=0` so `asyncpg` works cleanly with PgBouncer transaction pooling.
2. Set that URI as `DATABASE_URL` in your Railway/Render backend environment variables.
3. On first boot, `seed()` automatically creates the default categories, 6 AI RSS sources, reviewer/admin accounts, and starts ingesting fresh articles.

---

## 3. Backend: Deploy FastAPI with Docker (Railway or Render)

The backend runs a single-process FastAPI server (`backend/Dockerfile`) with a built-in hourly RSS ingestion loop (`INGEST_INTERVAL_SECONDS=3600`). Keep `--workers 1` (already set in `Dockerfile`) so ingestion does not duplicate.

### Option A: Railway (Recommended)
1. Push this repo to GitHub.
2. In [Railway](https://railway.app/), click **New Project -> Deploy from GitHub repo** and select `AI-Pulse`.
3. Set the service **Root Directory** to `backend` (Railway automatically detects `backend/Dockerfile` and `backend/railway.toml`).
4. Add all environment variables from `backend/.env.example`:
   - Required: `DATABASE_URL`, `JWT_SECRET`, `OPENAI_API_KEY`, `OPENAI_MODEL=gpt-4o-mini`
   - Auth & Billing (copy from your Emergent backend `.env` / consoles):
     - `GOOGLE_WEB_CLIENT_ID`
     - `GOOGLE_PLAY_PACKAGE_NAME=com.aipulse.app`
     - `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON` (single-line JSON)
     - `APPLE_AUDIENCES=com.aipulseus.app`
     - `APPLE_TEAM_ID`, `APPLE_KEY_ID`, `APPLE_CLIENT_ID=com.aipulseus.app`, `APPLE_PRIVATE_KEY`
5. Generate a public domain in Railway (or attach a custom domain like `https://api.yourdomain.com`) and verify:
   - `GET https://<your-backend>/health` returns `{"status":"ok"}`
   - `GET https://<your-backend>/api/` returns `{"message":"AI Daily API","status":"ok"}`

### Option B: Render
1. Use the included root `render.yaml` Blueprint (**New -> Blueprint** in Render).
2. Note: Choose an always-on instance (`starter` or higher) rather than a sleeping free instance so the hourly RSS background ingestion keeps running.

---

## 4. Mobile App: Build & Submit with Expo EAS

1. Install dependencies & EAS CLI locally:
   ```bash
   cd frontend
   yarn install
   npm install -g eas-cli
   eas login
   ```
2. Link the project to your Expo account (this writes `extra.eas.projectId` to `frontend/app.json`):
   ```bash
   eas init
   ```
3. Configure **EAS Environment Variables** (for `production` profile in Expo Dashboard or via `eas env:create`):
   - Set every variable listed in `frontend/.env.example`, especially:
     - `EXPO_PUBLIC_BACKEND_URL=https://<your-new-backend-domain>` (no trailing slash)
     - `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`
     - `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID`
     - `EXPO_PUBLIC_REVENUECAT_IOS_API_KEY`
     - `EXPO_PUBLIC_ADMOB_BANNER_ID`
     - `EXPO_PUBLIC_ADMOB_REWARDED_ID`
     - `EXPO_PUBLIC_PRIVACY_POLICY_URL`
     - `EXPO_PUBLIC_MIXPANEL_TOKEN`
   - **Android `google-services.json`**: Since `google-services.json` is gitignored, place your Firebase `google-services.json` in `frontend/google-services.json` before running `eas build` locally, or upload it via an EAS File Secret.
4. Build production binaries:
   ```bash
   eas build --platform android --profile production
   eas build --platform ios --profile production
   ```
   - On Android, when EAS asks for your keystore, import/select the **existing Play Store upload keystore** if you generated one in Emergent/Expo before, or verify its SHA-1 matches Play Console -> *App Integrity*.
5. Submit to stores:
   ```bash
   eas submit --platform android --profile production
   eas submit --platform ios --profile production
   ```

---

## 5. External Services Check (No Emergent Proxy Needed)

- **RevenueCat (iOS)**: Manage directly at `https://app.revenuecat.com/projects/projbd4704d2` (ensure App Store Connect `.p8` key and `AIPulse.monthly` / `AIPulse.annual` product IDs are mapped to entitlement `pro`).
- **Google Play RTDN Webhook**: If configured in Google Cloud Pub/Sub, update the push endpoint URL to `https://<your-new-backend-domain>/api/webhooks/google-play/rtdn`.
- **OpenAI Billing**: Ensure your OpenAI API account has active billing credits and access to `OPENAI_MODEL` (default `gpt-4o-mini`).
