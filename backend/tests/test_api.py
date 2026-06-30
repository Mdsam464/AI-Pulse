"""Comprehensive backend API tests for AI Daily."""
import uuid
import pytest


# ---------- Health ----------
def test_health(api, base_url):
    r = api.get(f"{base_url}/")
    assert r.status_code == 200
    assert r.json().get("status") == "ok"


# ---------- Auth ----------
class TestAuth:
    def test_register_and_me(self, api, base_url):
        email = f"TEST_{uuid.uuid4().hex[:8]}@example.com"
        r = api.post(f"{base_url}/auth/register", json={"email": email, "password": "Passw0rd!", "name": "T"})
        assert r.status_code == 200
        data = r.json()
        assert "token" in data and "user" in data
        assert data["user"]["email"] == email.lower()
        assert data["user"]["onboarding_completed"] is False
        token = data["token"]
        me = api.get(f"{base_url}/auth/me", headers={"Authorization": f"Bearer {token}"})
        assert me.status_code == 200
        assert me.json()["user"]["email"] == email.lower()

    def test_register_duplicate(self, api, base_url):
        email = f"TEST_dup_{uuid.uuid4().hex[:6]}@example.com"
        api.post(f"{base_url}/auth/register", json={"email": email, "password": "Passw0rd!"})
        r2 = api.post(f"{base_url}/auth/register", json={"email": email, "password": "Passw0rd!"})
        assert r2.status_code == 400

    def test_login_valid(self, api, base_url):
        r = api.post(f"{base_url}/auth/login", json={"email": "admin@aidaily.com", "password": "Admin123!"})
        assert r.status_code == 200
        assert r.json()["user"]["is_admin"] is True

    def test_login_invalid(self, api, base_url):
        r = api.post(f"{base_url}/auth/login", json={"email": "admin@aidaily.com", "password": "WRONG"})
        assert r.status_code == 401

    def test_me_no_token(self, api, base_url):
        r = api.get(f"{base_url}/auth/me")
        assert r.status_code == 401

    def test_logout(self, api, base_url, test_user_token):
        r = api.post(f"{base_url}/auth/logout", headers={"Authorization": f"Bearer {test_user_token}"})
        assert r.status_code == 200


# ---------- Onboarding ----------
class TestOnboarding:
    def test_save_onboarding(self, api, base_url, fresh_user):
        payload = {
            "user_type": "Builder",
            "content_types": ["news", "research"],
            "interests": ["models", "tools"],
            "alert_mode": "push",
            "frequency": "daily",
        }
        r = api.post(f"{base_url}/onboarding", json=payload,
                     headers={"Authorization": f"Bearer {fresh_user['token']}"})
        assert r.status_code == 200
        u = r.json()["user"]
        assert u["onboarding_completed"] is True
        assert u["onboarding"]["user_type"] == "Builder"
        assert "models" in u["onboarding"]["interests"]


# ---------- Categories ----------
def test_categories(api, base_url):
    r = api.get(f"{base_url}/categories")
    assert r.status_code == 200
    cats = r.json()["categories"]
    slugs = {c["slug"] for c in cats}
    assert {"models", "tools", "research", "startups"}.issubset(slugs)


# ---------- Articles ----------
class TestArticles:
    def test_list_articles(self, api, base_url):
        r = api.get(f"{base_url}/articles?limit=10")
        assert r.status_code == 200
        arts = r.json()["articles"]
        assert isinstance(arts, list)
        assert len(arts) > 0
        a = arts[0]
        for k in ("id", "title", "category", "published_at"):
            assert k in a

    def test_list_articles_category(self, api, base_url):
        r = api.get(f"{base_url}/articles?category=tools&limit=5")
        assert r.status_code == 200
        for a in r.json()["articles"]:
            assert a["category"] == "tools"

    def test_search_articles(self, api, base_url):
        r = api.get(f"{base_url}/articles?search=ai&limit=5")
        assert r.status_code == 200

    def test_featured(self, api, base_url):
        r = api.get(f"{base_url}/articles/featured")
        assert r.status_code == 200
        a = r.json()["article"]
        assert a is not None
        assert "id" in a

    def test_article_detail(self, api, base_url):
        listing = api.get(f"{base_url}/articles?limit=1").json()["articles"]
        aid = listing[0]["id"]
        r = api.get(f"{base_url}/articles/{aid}")
        assert r.status_code == 200
        d = r.json()["article"]
        assert d["id"] == aid
        assert "content" in d

    def test_article_not_found(self, api, base_url):
        r = api.get(f"{base_url}/articles/art_doesnotexist")
        assert r.status_code == 404


# ---------- Bookmarks ----------
class TestBookmarks:
    def test_bookmark_flow(self, api, base_url, test_user_token):
        h = {"Authorization": f"Bearer {test_user_token}"}
        aid = api.get(f"{base_url}/articles?limit=1").json()["articles"][0]["id"]
        # Add
        r = api.post(f"{base_url}/bookmarks/{aid}", headers=h)
        assert r.status_code == 200
        assert r.json()["bookmarked"] is True
        # Get
        lst = api.get(f"{base_url}/bookmarks", headers=h)
        assert lst.status_code == 200
        ids = [a["id"] for a in lst.json()["articles"]]
        assert aid in ids
        # Remove
        d = api.delete(f"{base_url}/bookmarks/{aid}", headers=h)
        assert d.status_code == 200
        # Verify
        lst2 = api.get(f"{base_url}/bookmarks", headers=h)
        ids2 = [a["id"] for a in lst2.json()["articles"]]
        assert aid not in ids2


# ---------- Notifications ----------
class TestNotifPrefs:
    def test_get_default(self, api, base_url, test_user_token):
        r = api.get(f"{base_url}/notifications/preferences",
                    headers={"Authorization": f"Bearer {test_user_token}"})
        assert r.status_code == 200
        assert "preferences" in r.json()

    def test_set_prefs(self, api, base_url, test_user_token):
        h = {"Authorization": f"Bearer {test_user_token}"}
        payload = {"alert_mode": "email", "breaking_news": False, "daily_digest": True, "email_alerts": True}
        r = api.put(f"{base_url}/notifications/preferences", json=payload, headers=h)
        assert r.status_code == 200
        assert r.json()["preferences"]["alert_mode"] == "email"
        # Verify persistence
        g = api.get(f"{base_url}/notifications/preferences", headers=h).json()["preferences"]
        assert g["alert_mode"] == "email"
        assert g["email_alerts"] is True


# ---------- Subscription ----------
class TestSubscription:
    def test_start_trial_and_cancel(self, api, base_url, fresh_user):
        h = {"Authorization": f"Bearer {fresh_user['token']}"}
        r = api.post(f"{base_url}/subscription/start-trial", headers=h)
        assert r.status_code == 200
        assert r.json()["is_premium"] is True
        # double start should fail
        r2 = api.post(f"{base_url}/subscription/start-trial", headers=h)
        assert r2.status_code == 400
        # me should reflect
        me = api.get(f"{base_url}/auth/me", headers=h).json()["user"]
        assert me["is_premium"] is True
        # cancel
        c = api.post(f"{base_url}/subscription/cancel", headers=h)
        assert c.status_code == 200
        assert c.json()["is_premium"] is False


# ---------- AI Summary + free-tier paywall ----------
class TestSummary:
    def test_summary_paywall_for_free_user(self, api, base_url):
        """Fresh free user: generate 3 summaries (each on un-cached articles), 4th must 402.
        Skips gracefully if not enough un-cached articles are available."""
        email = f"TEST_sum_{uuid.uuid4().hex[:8]}@example.com"
        reg = api.post(f"{base_url}/auth/register",
                       json={"email": email, "password": "Pass123!", "name": "S"})
        assert reg.status_code == 200
        token = reg.json()["token"]
        h = {"Authorization": f"Bearer {token}"}

        # Find un-cached articles
        arts = api.get(f"{base_url}/articles?limit=30").json()["articles"]
        uncached = [a for a in arts if not a.get("has_ai_summary")]
        if len(uncached) < 4:
            pytest.skip(f"Need 4 uncached articles, found {len(uncached)}")

        for i, art in enumerate(uncached[:3]):
            r = api.post(f"{base_url}/articles/{art['id']}/summarize", headers=h, timeout=60)
            assert r.status_code == 200, f"Summary {i+1} failed: {r.status_code} {r.text}"
            body = r.json()
            assert "ai_summary" in body and body["ai_summary"]

        # 4th must be paywalled
        r4 = api.post(f"{base_url}/articles/{uncached[3]['id']}/summarize", headers=h, timeout=60)
        assert r4.status_code == 402, f"Expected 402, got {r4.status_code}: {r4.text}"

    def test_summary_cached_returns_quickly(self, api, base_url, admin_token):
        """Admin (premium) — also tests cached path."""
        arts = api.get(f"{base_url}/articles?limit=30").json()["articles"]
        cached = [a for a in arts if a.get("has_ai_summary")]
        if not cached:
            pytest.skip("No cached summaries available")
        h = {"Authorization": f"Bearer {admin_token}"}
        r = api.post(f"{base_url}/articles/{cached[0]['id']}/summarize", headers=h, timeout=30)
        assert r.status_code == 200
        assert r.json().get("cached") is True


# ---------- Admin ----------
class TestAdmin:
    def test_stats(self, api, base_url, admin_token):
        r = api.get(f"{base_url}/admin/stats", headers={"Authorization": f"Bearer {admin_token}"})
        assert r.status_code == 200
        d = r.json()
        for k in ("users", "articles", "sources", "premium_users", "summaries"):
            assert k in d

    def test_non_admin_forbidden(self, api, base_url, test_user_token):
        r = api.get(f"{base_url}/admin/stats", headers={"Authorization": f"Bearer {test_user_token}"})
        assert r.status_code == 403

    def test_sources_crud(self, api, base_url, admin_token):
        h = {"Authorization": f"Bearer {admin_token}"}
        r = api.get(f"{base_url}/admin/sources", headers=h)
        assert r.status_code == 200
        # Add
        payload = {"name": "TEST_Source", "url": "https://example.com/feed", "category": "tools"}
        c = api.post(f"{base_url}/admin/sources", json=payload, headers=h)
        assert c.status_code == 200
        sid = c.json()["source"]["source_id"]
        # Verify in list
        lst = api.get(f"{base_url}/admin/sources", headers=h).json()["sources"]
        assert any(s["source_id"] == sid for s in lst)
        # Delete
        d = api.delete(f"{base_url}/admin/sources/{sid}", headers=h)
        assert d.status_code == 200
        lst2 = api.get(f"{base_url}/admin/sources", headers=h).json()["sources"]
        assert not any(s["source_id"] == sid for s in lst2)

    def test_logs(self, api, base_url, admin_token):
        r = api.get(f"{base_url}/admin/logs", headers={"Authorization": f"Bearer {admin_token}"})
        assert r.status_code == 200
        assert "logs" in r.json()
