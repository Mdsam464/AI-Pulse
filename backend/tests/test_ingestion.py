"""Regression tests for the recurring RSS ingestion fix.

Bug: previously ingest_all_sources only ran on startup and only if
article count < 10. Fix: periodic_ingest background task runs on boot and
every INGEST_INTERVAL_SECONDS regardless of existing count.

These tests verify (deterministically, via the admin manual-ingest endpoint):
  1. Startup ingestion actually ran (article count >> 10, admin_logs present).
  2. POST /api/admin/ingest works and returns {ok, ingested}.
  3. GET /api/articles returns articles sorted by published_at DESC.
  4. GET /api/articles/featured returns an article.
  5. Regression: /api/digest/today still works (auth required), and login works.
"""
import pytest
from datetime import datetime


# ---------- Startup ingestion ran unconditionally ----------
class TestStartupIngestion:
    def test_article_count_exceeds_ten(self, api, base_url, admin_token):
        """If startup ingest still had the 'count<10' gate, count would stay small.
        With the fix, sources are pulled on every boot so count should be far larger."""
        r = api.get(f"{base_url}/admin/stats", headers={"Authorization": f"Bearer {admin_token}"})
        assert r.status_code == 200
        stats = r.json()
        assert stats["articles"] > 10, f"Expected >10 articles after startup ingest, got {stats['articles']}"
        assert stats["sources"] >= 1

    def test_admin_logs_contain_ingest_success(self, api, base_url, admin_token):
        """Startup ingestion writes per-source success entries into admin_logs."""
        r = api.get(f"{base_url}/admin/logs", headers={"Authorization": f"Bearer {admin_token}"})
        assert r.status_code == 200
        logs = r.json()["logs"]
        assert len(logs) > 0, "No admin_logs entries — startup ingest may not have run"
        success_logs = [l for l in logs if l.get("status") == "success"]
        assert len(success_logs) > 0, "No successful ingest logs found"


# ---------- Manual admin ingest endpoint ----------
class TestAdminIngest:
    def test_admin_ingest_returns_ok_and_count(self, api, base_url, admin_token):
        r = api.post(f"{base_url}/admin/ingest",
                     headers={"Authorization": f"Bearer {admin_token}"},
                     timeout=120)
        assert r.status_code == 200, f"Admin ingest failed: {r.status_code} {r.text}"
        body = r.json()
        assert body.get("ok") is True
        assert "ingested" in body
        assert isinstance(body["ingested"], int)
        assert body["ingested"] >= 0  # 0 is valid — feeds may already be up to date

    def test_admin_ingest_requires_admin(self, api, base_url, test_user_token):
        r = api.post(f"{base_url}/admin/ingest",
                     headers={"Authorization": f"Bearer {test_user_token}"})
        assert r.status_code == 403

    def test_admin_ingest_requires_auth(self, api, base_url):
        r = api.post(f"{base_url}/admin/ingest")
        assert r.status_code == 401


# ---------- Feed sort order + newest-first ----------
class TestFeedOrdering:
    def test_articles_sorted_newest_first(self, api, base_url):
        r = api.get(f"{base_url}/articles?limit=30")
        assert r.status_code == 200
        arts = r.json()["articles"]
        assert len(arts) >= 2
        # published_at is ISO 8601 — string sort works, but parse for safety
        dates = []
        for a in arts:
            pa = a.get("published_at")
            assert pa, f"Article missing published_at: {a.get('id')}"
            try:
                dates.append(datetime.fromisoformat(pa.replace("Z", "+00:00")))
            except Exception:
                pytest.fail(f"Bad published_at: {pa}")
        # Note: interest boost may re-order when a user is authenticated, but for
        # anonymous /articles request the sort must be strict DESC.
        for i in range(len(dates) - 1):
            assert dates[i] >= dates[i + 1], (
                f"Articles not sorted DESC at index {i}: {dates[i]} < {dates[i+1]}"
            )

    def test_featured_returns_article(self, api, base_url):
        r = api.get(f"{base_url}/articles/featured")
        assert r.status_code == 200
        a = r.json()["article"]
        assert a is not None, "Featured article should exist after ingestion"
        for k in ("id", "title", "published_at"):
            assert k in a


# ---------- Regression: digest + auth ----------
class TestRegressionAfterFix:
    def test_login_still_works(self, api, base_url):
        r = api.post(f"{base_url}/auth/login",
                     json={"email": "admin@aidaily.com", "password": "Admin123!"})
        assert r.status_code == 200
        assert r.json()["user"]["is_admin"] is True

    def test_reviewer_login_works(self, api, base_url):
        r = api.post(f"{base_url}/auth/login",
                     json={"email": "review@aipulse.app", "password": "Review2026!"})
        assert r.status_code == 200

    def test_digest_today_requires_auth(self, api, base_url):
        r = api.get(f"{base_url}/digest/today")
        assert r.status_code == 401

    def test_digest_today_returns_digest(self, api, base_url, admin_token):
        r = api.get(f"{base_url}/digest/today",
                    headers={"Authorization": f"Bearer {admin_token}"},
                    timeout=60)
        assert r.status_code == 200, f"Digest failed: {r.status_code} {r.text}"
        d = r.json()["digest"]
        assert d is not None
        assert d.get("digest"), "Digest text should not be empty"
        assert d.get("article_count", 0) > 0
