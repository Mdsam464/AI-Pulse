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
