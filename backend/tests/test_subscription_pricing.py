"""Tests for GET /api/subscription/pricing + regression on subscription/auth/articles/google-verify."""
import requests


# ---------- Pricing endpoint (public, no auth) ----------
class TestSubscriptionPricing:
    def test_pricing_public_no_auth(self, api, base_url):
        r = api.get(f"{base_url}/subscription/pricing")
        assert r.status_code == 200, f"Expected 200, got {r.status_code} {r.text}"
        body = r.json()
        assert "pricing" in body
        pricing = body["pricing"]
        assert "monthly" in pricing and "annual" in pricing

    def test_pricing_monthly_shape_and_values(self, api, base_url):
        r = api.get(f"{base_url}/subscription/pricing")
        assert r.status_code == 200
        m = r.json()["pricing"]["monthly"]
        for k in ("product_id", "base_plan_id", "price", "period"):
            assert k in m, f"Missing key '{k}' in monthly pricing: {m}"
        assert m["product_id"] == "aipulse_monthly"
        assert m["price"] == "$7.99"
        assert m["period"] == "mo"

    def test_pricing_annual_shape_and_values(self, api, base_url):
        r = api.get(f"{base_url}/subscription/pricing")
        assert r.status_code == 200
        a = r.json()["pricing"]["annual"]
        for k in ("product_id", "base_plan_id", "price", "period"):
            assert k in a, f"Missing key '{k}' in annual pricing: {a}"
        assert a["product_id"] == "aipulse_annual"
        assert a["price"] == "$70.99"
        assert a["period"] == "yr"

    def test_pricing_no_auth_header_still_works(self, base_url):
        # Fresh session with no cookies/headers
        s = requests.Session()
        r = s.get(f"{base_url}/subscription/pricing")
        assert r.status_code == 200
        assert "pricing" in r.json()


# ---------- Regression ----------
class TestRegression:
    def test_admin_login(self, api, base_url):
        r = api.post(f"{base_url}/auth/login",
                     json={"email": "admin@aidaily.com", "password": "Admin123!"})
        assert r.status_code == 200
        assert "token" in r.json()

    def test_articles_list(self, api, base_url):
        r = api.get(f"{base_url}/articles?limit=5")
        assert r.status_code == 200
        assert isinstance(r.json().get("articles"), list)

    def test_subscription_get_authed(self, api, base_url, admin_token):
        r = api.get(f"{base_url}/subscription",
                    headers={"Authorization": f"Bearer {admin_token}"})
        assert r.status_code == 200
        body = r.json()
        assert "is_premium" in body
        assert "subscription" in body

    def test_google_verify_fake_token_returns_502(self, api, base_url, admin_token):
        """With a fake purchaseToken, endpoint should reach Google (not 503 unconfigured) and return 502.
        We hit the internal origin (127.0.0.1:8001) to bypass Cloudflare's 5xx HTML substitution and
        confirm the FastAPI JSON body."""
        internal_url = "http://127.0.0.1:8001/api/subscription/google/verify"
        h = {"Authorization": f"Bearer {admin_token}",
             "Content-Type": "application/json"}
        payload = {
            "packageName": "com.aipulse.app",
            "productId": "aipulse_monthly",
            "purchaseToken": "FAKE_TOKEN_FOR_REGRESSION_TEST_ONLY",
        }
        r = requests.post(internal_url, json=payload, headers=h, timeout=30)
        # Must NOT be 503 (would indicate service account not configured)
        assert r.status_code != 503, (
            f"Got 503 — service account not loaded. Body: {r.text}"
        )
        assert r.status_code == 502, (
            f"Expected 502, got {r.status_code}. Body: {r.text}"
        )
