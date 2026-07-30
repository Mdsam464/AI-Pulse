"""Tests for standard Google OAuth ID token verification.

The endpoint /api/auth/google migrated from Emergent session_id flow to
google-auth ID-token verification. We can only verify failure paths since
we cannot mint a real Google ID token in tests.
"""
import uuid
import inspect
import pytest


# ---------- New Google ID token endpoint ----------
class TestGoogleAuthIdToken:
    def test_google_invalid_id_token_returns_401(self, api, base_url):
        """Sending a fake id_token must fail verification -> 401 Invalid Google token."""
        r = api.post(
            f"{base_url}/auth/google",
            json={"id_token": "this.is.not.a.real.google.id.token"},
        )
        # 401 is expected because GOOGLE_WEB_CLIENT_ID is configured but token is invalid.
        # If the server were misconfigured, we'd get 503 — flag that explicitly.
        assert r.status_code != 503, (
            f"Google login not configured on server (503): {r.text}. "
            "GOOGLE_WEB_CLIENT_ID env var appears missing."
        )
        assert r.status_code == 401, f"Expected 401, got {r.status_code}: {r.text}"
        detail = r.json().get("detail", "")
        assert "Invalid Google token" in detail, f"Unexpected detail: {detail}"

    def test_google_empty_id_token_string_returns_401(self, api, base_url):
        """Empty id_token string should also fail verification -> 401."""
        r = api.post(f"{base_url}/auth/google", json={"id_token": ""})
        assert r.status_code in (401, 422), f"Got {r.status_code}: {r.text}"
        if r.status_code == 401:
            assert "Invalid Google token" in r.json().get("detail", "")

    def test_google_missing_id_token_field_returns_422(self, api, base_url):
        """Body without id_token field -> Pydantic 422."""
        r = api.post(f"{base_url}/auth/google", json={})
        assert r.status_code == 422, f"Expected 422, got {r.status_code}: {r.text}"

    def test_google_rejects_legacy_session_id_body(self, api, base_url):
        """The old Emergent flow used session_id; new endpoint must NOT accept it."""
        r = api.post(f"{base_url}/auth/google", json={"session_id": "any-old-session"})
        # session_id is unknown; Pydantic rejects because id_token is required.
        assert r.status_code == 422, f"Expected 422 (id_token required), got {r.status_code}: {r.text}"

    def test_google_rejects_random_jwt_like_token(self, api, base_url):
        """A structurally-plausible but unsigned JWT must still be rejected."""
        fake_jwt = (
            "eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9."
            "eyJpc3MiOiJhY2NvdW50cy5nb29nbGUuY29tIiwic3ViIjoiMTIzIn0."
            "not-a-real-signature"
        )
        r = api.post(f"{base_url}/auth/google", json={"id_token": fake_jwt})
        assert r.status_code == 401
        assert "Invalid Google token" in r.json().get("detail", "")


# ---------- Server code sanity: legacy session_id path is gone ----------
def test_server_code_no_longer_references_session_id_flow():
    """Static check: the google_auth endpoint should not reference the old
    Emergent session_id flow or /auth/v1/env/oauth/session-data URL."""
    import backend.server as srv  # type: ignore
    src = inspect.getsource(srv.google_auth)
    assert "session_id" not in src, "Legacy session_id still present in google_auth()"
    assert "EMERGENT_SESSION_API" not in src, "Legacy Emergent session API still referenced"
    assert "id_token" in src, "New id_token flow not present"
    assert "verify_oauth2_token" in src, "google-auth verify not used"


# ---------- Regression: register / login / me ----------
class TestAuthRegression:
    def test_register_returns_token_and_user(self, api, base_url):
        email = f"TEST_reg_{uuid.uuid4().hex[:8]}@example.com"
        r = api.post(
            f"{base_url}/auth/register",
            json={"email": email, "password": "Passw0rd!", "name": "Reg"},
        )
        assert r.status_code == 200
        data = r.json()
        assert "token" in data and data["token"]
        assert data["user"]["email"] == email.lower()
        assert data["user"]["onboarding_completed"] is False
        # Verify persistence via /auth/me
        me = api.get(
            f"{base_url}/auth/me",
            headers={"Authorization": f"Bearer {data['token']}"},
        )
        assert me.status_code == 200
        assert me.json()["user"]["email"] == email.lower()

    def test_login_admin_success(self, api, base_url):
        r = api.post(
            f"{base_url}/auth/login",
            json={"email": "admin@aidaily.com", "password": "Admin123!"},
        )
        assert r.status_code == 200
        body = r.json()
        assert "token" in body
        assert body["user"]["is_admin"] is True
        assert body["user"]["email"] == "admin@aidaily.com"

    def test_login_wrong_password_401(self, api, base_url):
        r = api.post(
            f"{base_url}/auth/login",
            json={"email": "admin@aidaily.com", "password": "WRONG_PASS!"},
        )
        assert r.status_code == 401

    def test_me_with_bearer_token(self, api, base_url, admin_token):
        r = api.get(
            f"{base_url}/auth/me",
            headers={"Authorization": f"Bearer {admin_token}"},
        )
        assert r.status_code == 200
        u = r.json()["user"]
        assert u["email"] == "admin@aidaily.com"
        assert u["is_admin"] is True


# ---------- Regression: articles ----------
class TestArticlesRegression:
    def test_list_articles(self, api, base_url):
        r = api.get(f"{base_url}/articles?limit=5")
        assert r.status_code == 200
        arts = r.json()["articles"]
        assert isinstance(arts, list) and len(arts) > 0
        assert "id" in arts[0] and "title" in arts[0]

    def test_featured_article(self, api, base_url):
        r = api.get(f"{base_url}/articles/featured")
        assert r.status_code == 200
        a = r.json()["article"]
        assert a is not None and "id" in a


# ---------- Regression: digest ----------
class TestDigestRegression:
    def test_digest_requires_auth(self, api, base_url):
        r = api.get(f"{base_url}/digest/today")
        assert r.status_code == 401

    def test_digest_today_returns_digest(self, api, base_url, admin_token):
        r = api.get(
            f"{base_url}/digest/today",
            headers={"Authorization": f"Bearer {admin_token}"},
            timeout=60,
        )
        assert r.status_code == 200, r.text
        d = r.json()["digest"]
        assert d.get("digest") and isinstance(d["digest"], str)
        assert d.get("date")
        assert isinstance(d.get("article_count"), int) and d["article_count"] > 0


# ---------- Regression: subscription with a fresh registered user ----------
class TestSubscriptionRegression:
    def test_fresh_user_subscription_flow(self, api, base_url):
        email = f"TEST_sub_{uuid.uuid4().hex[:8]}@example.com"
        reg = api.post(
            f"{base_url}/auth/register",
            json={"email": email, "password": "Pass123!", "name": "Sub"},
        )
        assert reg.status_code == 200
        token = reg.json()["token"]
        h = {"Authorization": f"Bearer {token}"}

        # Initial state
        s0 = api.get(f"{base_url}/subscription", headers=h)
        assert s0.status_code == 200
        assert s0.json()["is_premium"] is False

        # Start trial
        t = api.post(f"{base_url}/subscription/start-trial", headers=h)
        assert t.status_code == 200
        body = t.json()
        assert body["is_premium"] is True
        assert body["subscription"]["status"] == "trial"
        assert body["subscription"]["expires_at"]

        # Verify persistence via GET
        s1 = api.get(f"{base_url}/subscription", headers=h)
        assert s1.status_code == 200
        assert s1.json()["is_premium"] is True
        assert s1.json()["subscription"]["status"] == "trial"

        # /auth/me reflects premium
        me = api.get(f"{base_url}/auth/me", headers=h).json()["user"]
        assert me["is_premium"] is True

        # Double start-trial -> 400
        t2 = api.post(f"{base_url}/subscription/start-trial", headers=h)
        assert t2.status_code == 400
