"""Tests for the new GPT-5.5 daily digest endpoint."""
import time
import pytest


class TestDailyDigest:
    def test_unauthorized(self, api, base_url):
        r = api.get(f"{base_url}/digest/today")
        assert r.status_code == 401, f"Expected 401 without auth, got {r.status_code} {r.text}"

    def test_generate_and_cache(self, api, base_url, test_user_token):
        h = {"Authorization": f"Bearer {test_user_token}"}
        # First call -- may need to actually generate (slow if uncached)
        t0 = time.time()
        r1 = api.get(f"{base_url}/digest/today", headers=h, timeout=90)
        elapsed1 = time.time() - t0
        assert r1.status_code == 200, f"Digest failed: {r1.status_code} {r1.text}"
        d1 = r1.json().get("digest")
        assert d1 is not None
        # Required fields
        for k in ("date", "digest", "article_count", "generated_at"):
            assert k in d1, f"Missing field {k}"
        assert isinstance(d1["digest"], str) and len(d1["digest"]) > 20
        assert d1["article_count"] > 0
        # date is today's UTC date YYYY-MM-DD
        assert len(d1["date"]) == 10
        print(
            f"[digest] first call: {elapsed1:.2f}s, "
            f"len={len(d1['digest'])}, count={d1['article_count']}"
        )

        # Second call -- must return SAME cached record (same generated_at)
        t1 = time.time()
        r2 = api.get(f"{base_url}/digest/today", headers=h, timeout=30)
        elapsed2 = time.time() - t1
        assert r2.status_code == 200
        d2 = r2.json()["digest"]
        assert d2["generated_at"] == d1["generated_at"], (
            "Digest not cached -- generated_at differs between calls"
        )
        assert d2["digest"] == d1["digest"], "Digest text changed between calls (no caching)"
        assert d2["date"] == d1["date"]
        print(f"[digest] cached call: {elapsed2:.2f}s")

    def test_admin_sees_same_digest(self, api, base_url, admin_token, test_user_token):
        """Different users get the same cached digest for the day."""
        d_user = api.get(
            f"{base_url}/digest/today",
            headers={"Authorization": f"Bearer {test_user_token}"},
            timeout=90,
        ).json()["digest"]
        d_admin = api.get(
            f"{base_url}/digest/today",
            headers={"Authorization": f"Bearer {admin_token}"},
            timeout=90,
        ).json()["digest"]
        assert d_user["generated_at"] == d_admin["generated_at"]
        assert d_user["digest"] == d_admin["digest"]
