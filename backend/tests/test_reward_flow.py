"""
Tests for the rewarded-ad summary flow + daily cap (DAILY_AD_REWARD_CAP=5):

- GET  /api/summary/reward-status  (auth required; premium & free branches)
- POST /api/summary/reward         (auth required; enforces daily cap)
- POST /api/articles/{id}/summarize  (free-limit=3 + bonus_summaries)
"""
import os
import uuid
import pytest
import requests

BASE_URL = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/")
API = f"{BASE_URL}/api"
DAILY_CAP = 5


def _auth(token):
    return {"Authorization": f"Bearer {token}", "Content-Type": "application/json"}


@pytest.fixture(scope="module")
def http():
    return requests.Session()


@pytest.fixture(scope="module")
def articles(http):
    r = http.get(f"{API}/articles?limit=50")
    assert r.status_code == 200, r.text
    return r.json()["articles"]


@pytest.fixture(scope="module")
def uncached_articles(articles):
    uncached = [a for a in articles if not a.get("has_ai_summary")]
    assert len(uncached) >= 5, f"Need >=5 uncached articles, got {len(uncached)}"
    return uncached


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
# /summary/reward-status
# ---------------------------------------------------------------------------

class TestRewardStatus:
    def test_status_requires_auth(self, http):
        r = http.get(f"{API}/summary/reward-status")
        assert r.status_code == 401, r.text

    def test_status_fresh_free_user(self, http, fresh_free_user):
        r = http.get(f"{API}/summary/reward-status", headers=_auth(fresh_free_user["token"]))
        assert r.status_code == 200, r.text
        d = r.json()
        assert d == {"is_premium": False, "cap": DAILY_CAP, "used_today": 0, "ads_remaining": DAILY_CAP}, d

    def test_status_premium_user(self, http, premium_token):
        r = http.get(f"{API}/summary/reward-status", headers=_auth(premium_token))
        assert r.status_code == 200, r.text
        d = r.json()
        assert d.get("is_premium") is True
        assert d.get("cap") == DAILY_CAP
        assert d.get("ads_remaining") == DAILY_CAP


# ---------------------------------------------------------------------------
# /summary/reward  (auth + daily cap)
# ---------------------------------------------------------------------------

class TestRewardEndpoint:
    def test_reward_requires_auth(self, http):
        r = http.post(f"{API}/summary/reward")
        assert r.status_code == 401, r.text

    def test_reward_premium_returns_unlimited(self, http, premium_token):
        r = http.post(f"{API}/summary/reward", headers=_auth(premium_token))
        assert r.status_code == 200, r.text
        d = r.json()
        assert d.get("ok") is True and d.get("unlimited") is True

    def test_daily_cap_enforced_for_free_user(self, http, fresh_free_user):
        """5 successful reward calls, then calls 6 & 7 are capped and don't increment."""
        token = fresh_free_user["token"]
        headers = _auth(token)

        expected_remaining = [4, 3, 2, 1, 0]
        for i, exp in enumerate(expected_remaining, start=1):
            r = http.post(f"{API}/summary/reward", headers=headers)
            assert r.status_code == 200, r.text
            d = r.json()
            assert d.get("ok") is True, f"call {i}: {d}"
            assert d.get("ads_remaining") == exp, f"call {i}: expected ads_remaining={exp}, got {d}"

        # 6th call: capped
        r6 = http.post(f"{API}/summary/reward", headers=headers)
        assert r6.status_code == 200, r6.text
        d6 = r6.json()
        assert d6.get("ok") is False and d6.get("capped") is True and d6.get("ads_remaining") == 0, d6

        # 7th call: still capped, still 0
        r7 = http.post(f"{API}/summary/reward", headers=headers)
        assert r7.status_code == 200, r7.text
        d7 = r7.json()
        assert d7.get("ok") is False and d7.get("capped") is True and d7.get("ads_remaining") == 0, d7

        # Reward-status agrees: used_today=5, ads_remaining=0
        rs = http.get(f"{API}/summary/reward-status", headers=headers)
        assert rs.status_code == 200
        ds = rs.json()
        assert ds.get("used_today") == DAILY_CAP and ds.get("ads_remaining") == 0, ds


# ---------------------------------------------------------------------------
# Summary limit + reward end-to-end (real LLM calls — expensive, kept minimal)
# ---------------------------------------------------------------------------

class TestSummaryLimitEndToEnd:
    def test_free_user_3_summaries_then_402_then_reward_unlocks(self, http, uncached_articles, fresh_free_user):
        token = fresh_free_user["token"]
        headers = _auth(token)

        chosen = uncached_articles[:4]
        assert len({a["id"] for a in chosen}) == 4

        for i, art in enumerate(chosen[:3]):
            r = http.post(f"{API}/articles/{art['id']}/summarize", headers=headers, timeout=120)
            assert r.status_code == 200, f"summary {i+1} failed: {r.status_code} {r.text[:400]}"
            assert isinstance(r.json().get("ai_summary"), str) and len(r.json()["ai_summary"]) > 0

        r4 = http.post(f"{API}/articles/{chosen[3]['id']}/summarize", headers=headers, timeout=120)
        assert r4.status_code == 402, f"expected 402 on 4th, got {r4.status_code} {r4.text[:400]}"

        # Grant one reward. bonus_summaries becomes 1, remaining = (3+1)-3 = 1
        rr = http.post(f"{API}/summary/reward", headers=headers)
        assert rr.status_code == 200, rr.text
        drr = rr.json()
        assert drr.get("ok") is True and drr.get("remaining") == 1, drr
        assert drr.get("ads_remaining") == DAILY_CAP - 1, drr

        # Now the 4th article should succeed
        r4b = http.post(f"{API}/articles/{chosen[3]['id']}/summarize", headers=headers, timeout=120)
        assert r4b.status_code == 200, f"expected 200 after reward, got {r4b.status_code} {r4b.text[:400]}"
        assert isinstance(r4b.json().get("ai_summary"), str)


# ---------------------------------------------------------------------------
# Regression
# ---------------------------------------------------------------------------

class TestRegression:
    def test_premium_login_ok(self, http):
        r = http.post(f"{API}/auth/login", json={"email": "review@aipulse.app", "password": "Review2026!"})
        assert r.status_code == 200, r.text
        assert r.json()["user"]["is_premium"] is True

    def test_list_articles_public(self, http):
        r = http.get(f"{API}/articles?limit=5")
        assert r.status_code == 200, r.text
        assert len(r.json()["articles"]) > 0

    def test_premium_can_summarize(self, http, uncached_articles, premium_token):
        # Cached-or-not, premium should always get 200
        art_id = uncached_articles[0]["id"]
        r = http.post(f"{API}/articles/{art_id}/summarize", headers=_auth(premium_token), timeout=120)
        assert r.status_code == 200, r.text
        assert isinstance(r.json().get("ai_summary"), str)
