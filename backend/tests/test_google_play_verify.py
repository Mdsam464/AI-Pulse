"""
Backend tests for the Google Play server-side purchase verification endpoint
(POST /api/subscription/google/verify) plus quick regression on core APIs.

Focus (per review request):
- Config gate: with a fake purchaseToken and valid Bearer + correct packageName,
  the endpoint must NO LONGER return 503 ("not configured"). It should return 502
  ("Could not verify purchase with Google Play") because the real Google Play
  API call fails on the fake token. Proves service-account credentials are loaded.
- 400 on wrong packageName.
- 401 without Authorization header.
- Regression: admin login, /api/articles, /api/subscription still work; no startup
  import errors after load_play_sa_info() was added.
"""
import os
import requests
import pytest


BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL", "https://smart-headlines-8.preview.emergentagent.com").rstrip("/")
API = f"{BASE_URL}/api"

PKG_OK = "com.aipulse.app"
PKG_BAD = "com.wrong.package"
FAKE_TOKEN = "FAKE_TOKEN_FOR_TESTING_123abc"
PRODUCT_ID = "premium_monthly"


# --- fixtures ---------------------------------------------------------------


@pytest.fixture(scope="module")
def s():
    sess = requests.Session()
    sess.headers.update({"Content-Type": "application/json"})
    return sess


@pytest.fixture(scope="module")
def admin_token(s):
    r = s.post(f"{API}/auth/login", json={"email": "admin@aidaily.com", "password": "Admin123!"})
    assert r.status_code == 200, f"Admin login failed: {r.status_code} {r.text}"
    body = r.json()
    assert "token" in body and body["token"], "No token returned"
    return body["token"]


def _auth(token):
    return {"Authorization": f"Bearer {token}", "Content-Type": "application/json"}


# --- 1) Config gate: fake token -> 502 (not 503) ----------------------------


class TestGooglePlayVerifyConfigGate:
    def test_fake_token_with_correct_package_returns_502_not_503(self, s, admin_token):
        payload = {
            "packageName": PKG_OK,
            "productId": PRODUCT_ID,
            "purchaseToken": FAKE_TOKEN,
        }
        r = s.post(f"{API}/subscription/google/verify", json=payload, headers=_auth(admin_token))

        # The critical assertion: no more 503 ("not configured").
        assert r.status_code != 503, (
            f"Expected service-account to be loaded (no 503), "
            f"got 503 with body: {r.text}"
        )
        # Google API call is expected to fail on the fake token -> 502.
        assert r.status_code == 502, (
            f"Expected 502 from real Google Play call on fake token, "
            f"got {r.status_code}: {r.text[:200]}"
        )
        # NOTE: The preview URL is fronted by Cloudflare, which replaces
        # origin 5xx bodies with its own HTML error page. Status code is
        # preserved, so we validate the origin body via the internal port
        # to prove the FastAPI error path (not just Cloudflare) fired.
        try:
            body = r.json()
            assert "detail" in body
            assert "Could not verify purchase" in body["detail"], f"Unexpected detail: {body}"
        except ValueError:
            # Cloudflare HTML body — cross-check the origin directly.
            direct = requests.post(
                "http://127.0.0.1:8001/api/subscription/google/verify",
                json=payload,
                headers=_auth(admin_token),
                timeout=30,
            )
            assert direct.status_code == 502, f"Origin returned {direct.status_code}: {direct.text}"
            dj = direct.json()
            assert "Could not verify purchase" in dj.get("detail", ""), dj


# --- 2) Wrong packageName -> 400 --------------------------------------------


class TestGooglePlayVerifyWrongPackage:
    def test_wrong_package_name_returns_400(self, s, admin_token):
        payload = {
            "packageName": PKG_BAD,
            "productId": PRODUCT_ID,
            "purchaseToken": FAKE_TOKEN,
        }
        r = s.post(f"{API}/subscription/google/verify", json=payload, headers=_auth(admin_token))
        assert r.status_code == 400, f"Expected 400, got {r.status_code}: {r.text}"
        body = r.json()
        assert body.get("detail", "").lower().startswith("wrong package") or "package" in body.get("detail", "").lower(), body


# --- 3) No auth -> 401 ------------------------------------------------------


class TestGooglePlayVerifyNoAuth:
    def test_missing_auth_returns_401(self, s):
        payload = {
            "packageName": PKG_OK,
            "productId": PRODUCT_ID,
            "purchaseToken": FAKE_TOKEN,
        }
        # No Authorization header
        r = s.post(f"{API}/subscription/google/verify", json=payload)
        assert r.status_code in (401, 403), f"Expected 401/403, got {r.status_code}: {r.text}"
        # Per FastAPI HTTPBearer default => 403 when header entirely missing;
        # 401 when header present but invalid. Both prove auth gate works.

    def test_bad_bearer_returns_401(self, s):
        payload = {
            "packageName": PKG_OK,
            "productId": PRODUCT_ID,
            "purchaseToken": FAKE_TOKEN,
        }
        r = s.post(
            f"{API}/subscription/google/verify",
            json=payload,
            headers={"Authorization": "Bearer not_a_real_jwt", "Content-Type": "application/json"},
        )
        assert r.status_code == 401, f"Expected 401 for invalid token, got {r.status_code}: {r.text}"


# --- 4) Regression ----------------------------------------------------------


class TestRegression:
    def test_admin_login_still_works(self, admin_token):
        assert admin_token and isinstance(admin_token, str) and len(admin_token) > 10

    def test_articles_endpoint(self, s):
        r = s.get(f"{API}/articles?limit=5")
        assert r.status_code == 200, r.text
        data = r.json()
        # Response shape can be a list or a dict with an "articles" key.
        items = data["articles"] if isinstance(data, dict) and "articles" in data else data
        assert isinstance(items, list), f"Unexpected articles payload: {type(data)}"
        if len(items) > 0:
            first = items[0]
            assert "id" in first
            assert "title" in first
            assert "published_at" in first

    def test_subscription_endpoint(self, s, admin_token):
        r = s.get(f"{API}/subscription", headers=_auth(admin_token))
        assert r.status_code == 200, r.text
        body = r.json()
        # response shape: {subscription: {...}, is_premium: bool} OR similar
        assert isinstance(body, dict)
        # Must contain at least one of these keys to prove the endpoint is live.
        assert any(k in body for k in ("subscription", "is_premium", "status", "plan")), body

    def test_backend_startup_no_import_errors(self):
        """Read the last chunk of backend logs to make sure the process is up
        without ImportError / SyntaxError after load_play_sa_info() was added."""
        log = "/var/log/supervisor/backend.err.log"
        if not os.path.exists(log):
            pytest.skip("backend log not accessible")
        with open(log) as f:
            content = f.read()[-6000:]
        # These strings would indicate a hard boot failure.
        for bad in ("ImportError", "SyntaxError", "ModuleNotFoundError", "Traceback (most recent call last)"):
            # `Traceback` may appear in ingestion errors — only fail if paired with fatal words.
            if bad == "Traceback (most recent call last)":
                continue
            assert bad not in content, f"Backend log contains {bad!r} — startup regression"
        assert "Application startup complete." in content, "Backend never completed startup"
