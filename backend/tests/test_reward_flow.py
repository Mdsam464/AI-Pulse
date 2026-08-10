"""
Tests for the new rewarded-ad summary flow:
- POST /api/summary/reward increments bonus_summaries (auth required)
- 401 without auth
- Effective limit = FREE_SUMMARY_LIMIT (3) + bonus_summaries
- Premium user is unlimited
"""
import os
import uuid
import pytest
import requests

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL", "https://smart-headlines-8.preview.emergentagent.com").rstrip("/")
API = f"{BASE_URL}/api"


def _auth(token):
    return {"Authorization": f"Bearer {token}", "Content-Type": "application/json"}


@pytest.fixture(scope="module")
def http():
    return requests.Session()


@pytest.fixture(scope="module")
def articles(http):
    r = http.get(f"{API}/articles?limit=10")
    assert r.status_code == 200, r.text
    arts = r.json()["articles"]
    assert len(arts) >= 5, f"Need >=5 articles seeded, got {len(arts)}"
    return arts


@pytest.fixture()
def fresh_free_user(http):
    email = f"testreward_{uuid.uuid4().hex[:8]}@aidaily.com"
    r = http.post(f"{API}/auth/register", json={"email": email, "password": "Reward123!", "name": "RewardUser"})
    assert r.status_code == 200, r.text
    data = r.json()
    assert data["user"]["is_premium"] is False
    return {"email": email, "token": data["token"], "user": data["user"]}


@pytest.fixture(scope="module")
def premium_token(http):
    r = http.post(f"{API}/auth/login", json={"email": "review@aipulse.app", "password": "Review2026!"})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["user"]["is_premium"] is True
    return body["token"]


# ---------------------------------------------------------------------------
# /summary/reward auth + counting
# ---------------------------------------------------------------------------

class TestRewardEndpoint:
    def test_reward_requires_auth(self, http):
        r = http.post(f"{API}/summary/reward")
        assert r.status_code == 401, r.text

    def test_reward_increments_bonus_for_free_user(self, http, fresh_free_user):
        token = fresh_free_user["token"]
        # summary_count=0, bonus=0 -> after 1 reward -> remaining = 3+1-0 = 4
        r1 = http.post(f"{API}/summary/reward", headers=_auth(token))
        assert r1.status_code == 200, r1.text
        d1 = r1.json()
        assert d1.get("ok") is True
        assert d1.get("remaining") == 4, f"expected remaining=4 first call, got {d1}"

        r2 = http.post(f"{API}/summary/reward", headers=_auth(token))
        assert r2.status_code == 200, r2.text
        d2 = r2.json()
        assert d2.get("remaining") == 5, f"expected remaining=5 second call, got {d2}"

    def test_reward_premium_returns_unlimited(self, http, premium_token):
        r = http.post(f"{API}/summary/reward", headers=_auth(premium_token))
        assert r.status_code == 200, r.text
        d = r.json()
        assert d.get("ok") is True
        assert d.get("unlimited") is True


# ---------------------------------------------------------------------------
# Summary limit + reward end-to-end (real LLM calls — expensive, kept minimal)
# ---------------------------------------------------------------------------

class TestSummaryLimitEndToEnd:
    def test_free_user_3_summaries_then_402_then_reward_unlocks(self, http, articles, fresh_free_user):
        token = fresh_free_user["token"]
        headers = _auth(token)

        # Use 4 distinct articles
        chosen = articles[:4]
        assert len({a["id"] for a in chosen}) == 4

        # First 3 must succeed
        for i, art in enumerate(chosen[:3]):
            r = http.post(f"{API}/articles/{art['id']}/summarize", headers=headers, timeout=90)
            assert r.status_code == 200, f"summary {i+1} failed: {r.status_code} {r.text[:400]}"
            body = r.json()
            assert isinstance(body.get("ai_summary"), str) and len(body["ai_summary"]) > 0

        # 4th must be 402
        r4 = http.post(f"{API}/articles/{chosen[3]['id']}/summarize", headers=headers, timeout=90)
        assert r4.status_code == 402, f"expected 402 on 4th, got {r4.status_code} {r4.text[:400]}"

        # Grant one reward
        rr = http.post(f"{API}/summary/reward", headers=headers)
        assert rr.status_code == 200, rr.text
        # remaining should be (3+1) - 3 = 1
        assert rr.json().get("remaining") == 1, rr.text

        # Now the 4th article should succeed
        r4b = http.post(f"{API}/articles/{chosen[3]['id']}/summarize", headers=headers, timeout=90)
        assert r4b.status_code == 200, f"expected 200 after reward, got {r4b.status_code} {r4b.text[:400]}"
        assert isinstance(r4b.json().get("ai_summary"), str)


# ---------------------------------------------------------------------------
# Regression: premium user & core endpoints
# ---------------------------------------------------------------------------

class TestRegression:
    def test_premium_login_ok(self, http):
        r = http.post(f"{API}/auth/login", json={"email": "review@aipulse.app", "password": "Review2026!"})
        assert r.status_code == 200, r.text
        assert r.json()["user"]["is_premium"] is True

    def test_list_articles_public(self, http):
        r = http.get(f"{API}/articles?limit=5")
        assert r.status_code == 200, r.text
        assert "articles" in r.json()
        assert len(r.json()["articles"]) > 0

    def test_premium_can_summarize_without_limit(self, http, articles, premium_token):
        # Cached summaries are fine; premium doesn't count toward quota anyway.
        art_id = articles[0]["id"]
        r = http.post(f"{API}/articles/{art_id}/summarize", headers=_auth(premium_token), timeout=90)
        assert r.status_code == 200, r.text
        assert isinstance(r.json().get("ai_summary"), str)
