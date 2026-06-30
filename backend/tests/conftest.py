import os
import pytest
import requests

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL", "https://smart-headlines-8.preview.emergentagent.com").rstrip("/")
API = f"{BASE_URL}/api"


@pytest.fixture(scope="session")
def api():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    return s


@pytest.fixture(scope="session")
def base_url():
    return API


@pytest.fixture(scope="session")
def admin_token(api):
    r = api.post(f"{API}/auth/login", json={"email": "admin@aidaily.com", "password": "Admin123!"})
    assert r.status_code == 200, f"Admin login failed: {r.status_code} {r.text}"
    return r.json()["token"]


@pytest.fixture(scope="session")
def test_user_token(api):
    # try login; if fails, register
    r = api.post(f"{API}/auth/login", json={"email": "testuser@aidaily.com", "password": "Test123!"})
    if r.status_code != 200:
        r = api.post(f"{API}/auth/register", json={"email": "testuser@aidaily.com", "password": "Test123!", "name": "Tester"})
    assert r.status_code == 200, f"Test user auth failed: {r.text}"
    return r.json()["token"]


@pytest.fixture(scope="session")
def fresh_user(api):
    import uuid
    email = f"freshuser_{uuid.uuid4().hex[:8]}@aidaily.com"
    r = api.post(f"{API}/auth/register", json={"email": email, "password": "Fresh123!", "name": "Fresh"})
    assert r.status_code == 200, r.text
    return {"email": email, "token": r.json()["token"], "user": r.json()["user"]}
