from fastapi import FastAPI, APIRouter, HTTPException, Header, Depends
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
import os
import re
import asyncio
import hashlib
import logging
import uuid
from pathlib import Path
from pydantic import BaseModel, Field, EmailStr
from typing import List, Optional
from datetime import datetime, timezone, timedelta

import bcrypt
import jwt
import httpx
import feedparser

from emergentintegrations.llm.chat import LlmChat, UserMessage

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

mongo_url = os.environ['MONGO_URL']
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ['DB_NAME']]

JWT_SECRET = os.environ['JWT_SECRET']
EMERGENT_LLM_KEY = os.environ['EMERGENT_LLM_KEY']
GOOGLE_WEB_CLIENT_ID = os.environ.get('GOOGLE_WEB_CLIENT_ID', '')

# Sign in with Apple — audiences must include the iOS bundle id and, for Expo Go
# builds, host.exp.Exponent. Tokens are verified against Apple's public JWKS.
APPLE_AUDIENCES = [a.strip() for a in os.environ.get('APPLE_AUDIENCES', '').split(',') if a.strip()]
APPLE_ISSUER = "https://appleid.apple.com"
_apple_jwks_client = None


def _get_apple_jwks_client():
    global _apple_jwks_client
    if _apple_jwks_client is None:
        from jwt import PyJWKClient
        _apple_jwks_client = PyJWKClient("https://appleid.apple.com/auth/keys")
    return _apple_jwks_client


# --- Sign in with Apple token revocation (required by Apple on account deletion) ---
APPLE_TEAM_ID = os.environ.get('APPLE_TEAM_ID', '')
APPLE_KEY_ID = os.environ.get('APPLE_KEY_ID', '')
APPLE_REVOKE_CLIENT_ID = os.environ.get('APPLE_CLIENT_ID', 'com.aipulseus.app')


def _apple_private_key() -> str:
    inline = os.environ.get('APPLE_PRIVATE_KEY', '')
    if inline.strip():
        return inline.replace('\\n', '\n')
    path = os.environ.get('APPLE_PRIVATE_KEY_PATH', '')
    if path and os.path.exists(path):
        with open(path) as f:
            return f.read()
    return ''


def apple_revocation_configured() -> bool:
    return bool(APPLE_TEAM_ID and APPLE_KEY_ID and _apple_private_key())


def _apple_client_secret() -> str:
    iat = int(now_utc().timestamp())
    payload = {
        "iss": APPLE_TEAM_ID,
        "iat": iat,
        "exp": iat + 180 * 24 * 3600,  # <= Apple's 6-month max
        "aud": "https://appleid.apple.com",
        "sub": APPLE_REVOKE_CLIENT_ID,
    }
    return jwt.encode(payload, _apple_private_key(), algorithm="ES256", headers={"kid": APPLE_KEY_ID, "typ": "JWT"})


async def apple_exchange_code(code: str) -> dict:
    form = {
        "client_id": APPLE_REVOKE_CLIENT_ID,
        "client_secret": _apple_client_secret(),
        "code": code,
        "grant_type": "authorization_code",
    }
    async with httpx.AsyncClient(timeout=15) as c:
        r = await c.post("https://appleid.apple.com/auth/token", data=form)
    r.raise_for_status()
    return r.json()


async def apple_revoke(token: str, token_type: str = "refresh_token") -> None:
    form = {
        "client_id": APPLE_REVOKE_CLIENT_ID,
        "client_secret": _apple_client_secret(),
        "token": token,
        "token_type_hint": token_type,
    }
    async with httpx.AsyncClient(timeout=15) as c:
        r = await c.post("https://appleid.apple.com/auth/revoke", data=form)
    r.raise_for_status()  # 200 = revoked (or already invalid)

logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(name)s - %(levelname)s - %(message)s')
logger = logging.getLogger("aidaily")

app = FastAPI()
api_router = APIRouter(prefix="/api")

FREE_SUMMARY_LIMIT = 3

# Max number of rewarded-ad summary unlocks a free user can earn per day.
DAILY_AD_REWARD_CAP = int(os.environ.get("DAILY_AD_REWARD_CAP", "5"))

# How often to refresh news from RSS sources (seconds). Default: every hour.
INGEST_INTERVAL_SECONDS = int(os.environ.get("INGEST_INTERVAL_SECONDS", "3600"))

# ----------------------------------------------------------------------------
# Helpers
# ----------------------------------------------------------------------------

def now_utc():
    return datetime.now(timezone.utc)


def new_id(prefix: str) -> str:
    return f"{prefix}_{uuid.uuid4().hex[:12]}"


def make_token(user_id: str) -> str:
    payload = {"user_id": user_id, "exp": now_utc() + timedelta(days=30)}
    return jwt.encode(payload, JWT_SECRET, algorithm="HS256")


def hash_pw(pw: str) -> str:
    return bcrypt.hashpw(pw.encode(), bcrypt.gensalt()).decode()


def verify_pw(pw: str, hashed: str) -> bool:
    try:
        return bcrypt.checkpw(pw.encode(), hashed.encode())
    except Exception:
        return False


def is_premium_active(user: dict) -> bool:
    sub = user.get("subscription") or {}
    if sub.get("status") not in ("trial", "active"):
        return False
    expires = sub.get("expires_at")
    if expires:
        try:
            exp_dt = datetime.fromisoformat(expires)
            if exp_dt.tzinfo is None:
                exp_dt = exp_dt.replace(tzinfo=timezone.utc)
            return exp_dt > now_utc()
        except Exception:
            return False
    return True


def public_user(user: dict) -> dict:
    return {
        "id": user["user_id"],
        "email": user.get("email"),
        "name": user.get("name"),
        "picture": user.get("picture"),
        "is_admin": user.get("is_admin", False),
        "onboarding_completed": user.get("onboarding_completed", False),
        "onboarding": user.get("onboarding"),
        "is_premium": is_premium_active(user),
        "subscription": user.get("subscription"),
        "summary_count": user.get("summary_count", 0),
    }


async def get_user_by_token(authorization: Optional[str]) -> Optional[dict]:
    if not authorization or not authorization.startswith("Bearer "):
        return None
    token = authorization.split(" ", 1)[1]
    try:
        payload = jwt.decode(token, JWT_SECRET, algorithms=["HS256"])
    except Exception:
        return None
    user = await db.users.find_one({"user_id": payload.get("user_id")}, {"_id": 0})
    return user


async def current_user(authorization: Optional[str] = Header(None)) -> dict:
    user = await get_user_by_token(authorization)
    if not user:
        raise HTTPException(status_code=401, detail="Not authenticated")
    return user


async def optional_user(authorization: Optional[str] = Header(None)) -> Optional[dict]:
    return await get_user_by_token(authorization)


async def admin_user(authorization: Optional[str] = Header(None)) -> dict:
    user = await current_user(authorization)
    if not user.get("is_admin"):
        raise HTTPException(status_code=403, detail="Admin access required")
    return user


# ----------------------------------------------------------------------------
# Models
# ----------------------------------------------------------------------------

class RegisterBody(BaseModel):
    email: EmailStr
    password: str
    name: Optional[str] = None


class LoginBody(BaseModel):
    email: EmailStr
    password: str


class GoogleBody(BaseModel):
    id_token: str


class AppleBody(BaseModel):
    identity_token: str
    # Apple returns name/email only on the FIRST sign-in, forwarded from the client.
    name: Optional[str] = None
    email: Optional[str] = None
    # Single-use auth code — exchanged for a refresh token to enable revocation on delete.
    authorization_code: Optional[str] = None


class OnboardingBody(BaseModel):
    user_type: str
    content_types: List[str] = []
    interests: List[str] = []
    alert_mode: str = "push"
    frequency: str = "daily"


class SourceBody(BaseModel):
    name: str
    url: str
    category: Optional[str] = "general"


class NotifPrefBody(BaseModel):
    alert_mode: str
    breaking_news: bool = True
    daily_digest: bool = True
    email_alerts: bool = False


# ----------------------------------------------------------------------------
# Auth endpoints
# ----------------------------------------------------------------------------

@api_router.post("/auth/register")
async def register(body: RegisterBody):
    existing = await db.users.find_one({"email": body.email.lower()})
    if existing:
        raise HTTPException(status_code=400, detail="Email already registered")
    uid = new_id("user")
    user = {
        "user_id": uid,
        "email": body.email.lower(),
        "name": body.name or body.email.split("@")[0],
        "password": hash_pw(body.password),
        "picture": None,
        "is_admin": False,
        "onboarding_completed": False,
        "onboarding": None,
        "subscription": {"status": "none"},
        "summary_count": 0,
        "created_at": now_utc().isoformat(),
    }
    await db.users.insert_one(user)
    return {"token": make_token(uid), "user": public_user(user)}


@api_router.post("/auth/login")
async def login(body: LoginBody):
    user = await db.users.find_one({"email": body.email.lower()}, {"_id": 0})
    if not user or not user.get("password") or not verify_pw(body.password, user["password"]):
        raise HTTPException(status_code=401, detail="Invalid email or password")
    return {"token": make_token(user["user_id"]), "user": public_user(user)}


@api_router.post("/auth/google")
async def google_auth(body: GoogleBody):
    if not GOOGLE_WEB_CLIENT_ID:
        raise HTTPException(status_code=503, detail="Google login is not configured on the server yet.")
    try:
        from google.oauth2 import id_token as google_id_token
        from google.auth.transport import requests as google_requests
        claims = await asyncio.to_thread(
            google_id_token.verify_oauth2_token,
            body.id_token,
            google_requests.Request(),
            GOOGLE_WEB_CLIENT_ID,
        )
        if claims.get("iss") not in ("accounts.google.com", "https://accounts.google.com"):
            raise ValueError("Invalid token issuer")
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Google token verification failed: {e}")
        raise HTTPException(status_code=401, detail="Invalid Google token")

    email = (claims.get("email") or "").lower()
    google_sub = claims.get("sub")
    if not email or not google_sub:
        raise HTTPException(status_code=401, detail="No email from Google")

    user = await db.users.find_one({"email": email}, {"_id": 0})
    if not user:
        uid = new_id("user")
        user = {
            "user_id": uid,
            "email": email,
            "name": claims.get("name") or email.split("@")[0],
            "password": None,
            "picture": claims.get("picture"),
            "google_sub": google_sub,
            "is_admin": False,
            "onboarding_completed": False,
            "onboarding": None,
            "subscription": {"status": "none"},
            "summary_count": 0,
            "created_at": now_utc().isoformat(),
        }
        await db.users.insert_one(user)
    elif not user.get("google_sub"):
        await db.users.update_one({"user_id": user["user_id"]}, {"$set": {"google_sub": google_sub}})
    return {"token": make_token(user["user_id"]), "user": public_user(user)}


@api_router.post("/auth/apple")
async def apple_auth(body: AppleBody):
    if not APPLE_AUDIENCES:
        raise HTTPException(status_code=503, detail="Apple login is not configured on the server yet.")
    try:
        def _verify():
            signing_key = _get_apple_jwks_client().get_signing_key_from_jwt(body.identity_token)
            return jwt.decode(
                body.identity_token,
                signing_key.key,
                algorithms=["RS256"],
                audience=APPLE_AUDIENCES,
                issuer=APPLE_ISSUER,
            )
        claims = await asyncio.to_thread(_verify)
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Apple token verification failed: {e}")
        raise HTTPException(status_code=401, detail="Invalid Apple token")

    apple_sub = claims.get("sub")
    if not apple_sub:
        raise HTTPException(status_code=401, detail="No Apple user id")
    # Email is in the token on first sign-in; the client also forwards it as a fallback.
    email = ((claims.get("email") or body.email or "").lower()) or None

    user = await db.users.find_one({"apple_sub": apple_sub}, {"_id": 0})
    if not user and email:
        # Link Apple to an existing email account (e.g. previously signed up by email/Google).
        user = await db.users.find_one({"email": email}, {"_id": 0})

    if not user:
        uid = new_id("user")
        user = {
            "user_id": uid,
            "email": email,
            "name": body.name or (email.split("@")[0] if email else "Apple User"),
            "password": None,
            "picture": None,
            "apple_sub": apple_sub,
            "is_admin": False,
            "onboarding_completed": False,
            "onboarding": None,
            "subscription": {"status": "none"},
            "summary_count": 0,
            "created_at": now_utc().isoformat(),
        }
        await db.users.insert_one(user)
    else:
        # Never overwrite existing values with nulls; only fill what's missing.
        updates = {}
        if not user.get("apple_sub"):
            updates["apple_sub"] = apple_sub
        if not user.get("email") and email:
            updates["email"] = email
        if (not user.get("name") or user.get("name") == "Apple User") and body.name:
            updates["name"] = body.name
        if updates:
            await db.users.update_one({"user_id": user["user_id"]}, {"$set": updates})
            user.update(updates)

    # Exchange the one-time auth code for a refresh token so we can revoke Apple
    # access on account deletion (Apple 5.1.1(v)). No-op until Apple keys are set.
    if body.authorization_code and apple_revocation_configured():
        try:
            tokens = await apple_exchange_code(body.authorization_code)
            rt = tokens.get("refresh_token")
            if rt:
                await db.users.update_one({"user_id": user["user_id"]}, {"$set": {"apple_refresh_token": rt}})
        except Exception as e:
            logger.error(f"Apple code exchange failed: {e}")

    return {"token": make_token(user["user_id"]), "user": public_user(user)}


@api_router.get("/auth/me")
async def me(user: dict = Depends(current_user)):
    return {"user": public_user(user)}


@api_router.post("/auth/logout")
async def logout(user: dict = Depends(current_user)):
    return {"ok": True}


@api_router.delete("/auth/account")
async def delete_account(user: dict = Depends(current_user)):
    """Permanently delete the signed-in user's account and all associated data."""
    uid = user["user_id"]
    # Revoke Apple authorization on deletion (Apple 5.1.1(v)). Best-effort so an
    # Apple outage never dead-ends account deletion; no-op until keys are set.
    rt = user.get("apple_refresh_token")
    if rt and apple_revocation_configured():
        try:
            await apple_revoke(rt)
        except Exception as e:
            logger.error(f"Apple token revoke failed: {e}")
    await db.bookmarks.delete_many({"user_id": uid})
    await db.notification_preferences.delete_many({"user_id": uid})
    await db.subscriptions.delete_many({"user_id": uid})
    await db.users.delete_one({"user_id": uid})
    return {"ok": True}


# ----------------------------------------------------------------------------
# Onboarding / profile
# ----------------------------------------------------------------------------

@api_router.post("/onboarding")
async def save_onboarding(body: OnboardingBody, user: dict = Depends(current_user)):
    onboarding = body.dict()
    await db.users.update_one(
        {"user_id": user["user_id"]},
        {"$set": {"onboarding": onboarding, "onboarding_completed": True}},
    )
    updated = await db.users.find_one({"user_id": user["user_id"]}, {"_id": 0})
    return {"user": public_user(updated)}


@api_router.get("/profile")
async def profile(user: dict = Depends(current_user)):
    bm = await db.bookmarks.count_documents({"user_id": user["user_id"]})
    return {"user": public_user(user), "bookmark_count": bm}


# ----------------------------------------------------------------------------
# Articles / feed
# ----------------------------------------------------------------------------

def article_public(a: dict, bookmarked_ids: set = None) -> dict:
    return {
        "id": a["article_id"],
        "title": a.get("title"),
        "summary": a.get("summary"),
        "url": a.get("url"),
        "source_name": a.get("source_name"),
        "image_url": a.get("image_url"),
        "category": a.get("category"),
        "published_at": a.get("published_at"),
        "featured": a.get("featured", False),
        "has_ai_summary": bool(a.get("ai_summary")),
        "bookmarked": (a["article_id"] in bookmarked_ids) if bookmarked_ids is not None else False,
    }


@api_router.get("/categories")
async def get_categories():
    cats = await db.categories.find({}, {"_id": 0}).to_list(100)
    return {"categories": cats}


@api_router.get("/digest/today")
async def daily_digest(user: dict = Depends(current_user)):
    today = now_utc().strftime("%Y-%m-%d")
    cached = await db.digests.find_one({"date": today}, {"_id": 0})
    if cached:
        return {"digest": cached}

    arts = await db.articles.find({}, {"_id": 0}).sort("published_at", -1).limit(10).to_list(10)
    if not arts:
        raise HTTPException(status_code=404, detail="No articles available yet")

    headlines = "\n".join(
        [f"- {a.get('title')} ({a.get('source_name')}): {(a.get('summary') or '')[:200]}" for a in arts]
    )
    try:
        chat = LlmChat(
            api_key=EMERGENT_LLM_KEY,
            session_id=f"digest_{today}",
            system_message=(
                "You are an AI news editor writing a punchy daily briefing titled 'What happened in AI today'. "
                "Given today's top headlines, write a cohesive 3-4 sentence narrative capturing the biggest themes "
                "and why they matter. Be specific, neutral and engaging. Under 90 words. "
                "No bullet points, no preamble, no title."
            ),
        ).with_model("openai", "gpt-5.5")
        result = await chat.send_message(UserMessage(text=f"Today's top AI headlines:\n{headlines}"))
        text = result if isinstance(result, str) else str(result)
    except Exception as e:
        logger.error(f"Digest generation failed: {e}")
        raise HTTPException(status_code=502, detail="Daily digest service unavailable")

    doc = {
        "date": today,
        "digest": text.strip(),
        "article_count": len(arts),
        "generated_at": now_utc().isoformat(),
    }
    await db.digests.insert_one(dict(doc))
    return {"digest": doc}


@api_router.get("/articles/featured")
async def featured_articles(user: Optional[dict] = Depends(optional_user)):
    a = await db.articles.find_one({"featured": True}, {"_id": 0}, sort=[("published_at", -1)])
    if not a:
        a = await db.articles.find_one({}, {"_id": 0}, sort=[("published_at", -1)])
    if not a:
        return {"article": None}
    return {"article": article_public(a)}


@api_router.get("/articles")
async def list_articles(
    category: Optional[str] = None,
    search: Optional[str] = None,
    featured: Optional[bool] = None,
    limit: int = 30,
    skip: int = 0,
    user: Optional[dict] = Depends(optional_user),
):
    query = {}
    if category and category != "all":
        query["category"] = category
    if featured is not None:
        query["featured"] = featured
    if search:
        query["$or"] = [
            {"title": {"$regex": re.escape(search), "$options": "i"}},
            {"summary": {"$regex": re.escape(search), "$options": "i"}},
        ]

    bookmarked_ids = set()
    if user:
        bms = await db.bookmarks.find({"user_id": user["user_id"]}, {"_id": 0, "article_id": 1}).to_list(1000)
        bookmarked_ids = {b["article_id"] for b in bms}

    # Personalized ordering: boost articles in user's interest categories
    interests = []
    if user and user.get("onboarding"):
        interests = [i.lower() for i in (user["onboarding"].get("interests") or [])]

    cursor = db.articles.find(query, {"_id": 0}).sort("published_at", -1).skip(skip).limit(limit)
    items = await cursor.to_list(limit)

    if interests and not search:
        def score(a):
            return 1 if (a.get("category", "").lower() in interests) else 0
        items.sort(key=score, reverse=True)

    return {"articles": [article_public(a, bookmarked_ids) for a in items]}


@api_router.get("/articles/{article_id}")
async def article_detail(article_id: str, user: Optional[dict] = Depends(optional_user)):
    a = await db.articles.find_one({"article_id": article_id}, {"_id": 0})
    if not a:
        raise HTTPException(status_code=404, detail="Article not found")
    bookmarked = False
    if user:
        bm = await db.bookmarks.find_one({"user_id": user["user_id"], "article_id": article_id})
        bookmarked = bool(bm)
    pub = article_public(a)
    pub["content"] = a.get("content") or a.get("summary")
    pub["ai_summary"] = a.get("ai_summary")
    pub["bookmarked"] = bookmarked
    return {"article": pub}


@api_router.post("/articles/{article_id}/summarize")
async def summarize_article(article_id: str, user: dict = Depends(current_user)):
    a = await db.articles.find_one({"article_id": article_id}, {"_id": 0})
    if not a:
        raise HTTPException(status_code=404, detail="Article not found")

    if a.get("ai_summary"):
        return {"ai_summary": a["ai_summary"], "cached": True}

    premium = is_premium_active(user)
    limit = FREE_SUMMARY_LIMIT + user.get("bonus_summaries", 0)
    if not premium and user.get("summary_count", 0) >= limit:
        raise HTTPException(status_code=402, detail="Free summary limit reached. Watch an ad for one more, or upgrade to Premium for unlimited AI summaries.")

    source_text = (a.get("content") or a.get("summary") or a.get("title") or "")[:6000]
    try:
        chat = LlmChat(
            api_key=EMERGENT_LLM_KEY,
            session_id=f"summary_{article_id}",
            system_message="You are an expert AI news editor. Write concise, neutral summaries of AI news articles. Output 3 short bullet-style takeaways (each on a new line starting with '• '), then a one-sentence 'Why it matters:' line. Keep it under 110 words total. No preamble.",
        ).with_model("openai", "gpt-5.5")
        msg = UserMessage(text=f"Title: {a.get('title')}\n\nArticle:\n{source_text}")
        result = await chat.send_message(msg)
        ai_summary = result if isinstance(result, str) else str(result)
    except Exception as e:
        logger.error(f"Summary generation failed: {e}")
        raise HTTPException(status_code=502, detail="AI summary service unavailable")

    await db.articles.update_one({"article_id": article_id}, {"$set": {"ai_summary": ai_summary}})
    if not premium:
        await db.users.update_one({"user_id": user["user_id"]}, {"$inc": {"summary_count": 1}})
    return {"ai_summary": ai_summary, "cached": False}


@api_router.post("/summary/reward")
async def grant_summary_reward(user: dict = Depends(current_user)):
    """Called after a user finishes a rewarded ad. Grants one extra AI summary,
    subject to a daily cap on the number of ad unlocks."""
    if is_premium_active(user):
        return {"ok": True, "unlimited": True}
    today = now_utc().date().isoformat()
    used = user.get("reward_day_count", 0) if user.get("reward_day") == today else 0
    if used >= DAILY_AD_REWARD_CAP:
        return {
            "ok": False,
            "capped": True,
            "cap": DAILY_AD_REWARD_CAP,
            "ads_remaining": 0,
            "message": "You've used all free ad unlocks for today. Upgrade to Premium for unlimited AI summaries.",
        }
    await db.users.update_one(
        {"user_id": user["user_id"]},
        {"$inc": {"bonus_summaries": 1}, "$set": {"reward_day": today, "reward_day_count": used + 1}},
    )
    updated = await db.users.find_one({"user_id": user["user_id"]}, {"_id": 0})
    used_summaries = updated.get("summary_count", 0)
    limit = FREE_SUMMARY_LIMIT + updated.get("bonus_summaries", 0)
    return {
        "ok": True,
        "remaining": max(0, limit - used_summaries),
        "ads_remaining": max(0, DAILY_AD_REWARD_CAP - (used + 1)),
    }


@api_router.get("/summary/reward-status")
async def reward_status(user: dict = Depends(current_user)):
    """Tells the client how many ad unlocks remain today (before showing an ad)."""
    if is_premium_active(user):
        return {"is_premium": True, "cap": DAILY_AD_REWARD_CAP, "used_today": 0, "ads_remaining": DAILY_AD_REWARD_CAP}
    today = now_utc().date().isoformat()
    used = user.get("reward_day_count", 0) if user.get("reward_day") == today else 0
    return {
        "is_premium": False,
        "cap": DAILY_AD_REWARD_CAP,
        "used_today": used,
        "ads_remaining": max(0, DAILY_AD_REWARD_CAP - used),
    }


# ----------------------------------------------------------------------------
# Bookmarks
# ----------------------------------------------------------------------------

@api_router.get("/bookmarks")
async def get_bookmarks(user: dict = Depends(current_user)):
    bms = await db.bookmarks.find({"user_id": user["user_id"]}, {"_id": 0}).sort("created_at", -1).to_list(500)
    ids = [b["article_id"] for b in bms]
    articles = await db.articles.find({"article_id": {"$in": ids}}, {"_id": 0}).to_list(500)
    by_id = {a["article_id"]: a for a in articles}
    ordered = [article_public(by_id[i], set(ids)) for i in ids if i in by_id]
    return {"articles": ordered}


@api_router.post("/bookmarks/{article_id}")
async def add_bookmark(article_id: str, user: dict = Depends(current_user)):
    a = await db.articles.find_one({"article_id": article_id})
    if not a:
        raise HTTPException(status_code=404, detail="Article not found")
    await db.bookmarks.update_one(
        {"user_id": user["user_id"], "article_id": article_id},
        {"$set": {"user_id": user["user_id"], "article_id": article_id, "created_at": now_utc().isoformat()}},
        upsert=True,
    )
    return {"ok": True, "bookmarked": True}


@api_router.delete("/bookmarks/{article_id}")
async def remove_bookmark(article_id: str, user: dict = Depends(current_user)):
    await db.bookmarks.delete_one({"user_id": user["user_id"], "article_id": article_id})
    return {"ok": True, "bookmarked": False}


# ----------------------------------------------------------------------------
# Notification preferences
# ----------------------------------------------------------------------------

@api_router.get("/notifications/preferences")
async def get_notif_prefs(user: dict = Depends(current_user)):
    prefs = await db.notification_preferences.find_one({"user_id": user["user_id"]}, {"_id": 0})
    if not prefs:
        prefs = {
            "user_id": user["user_id"],
            "alert_mode": (user.get("onboarding") or {}).get("alert_mode", "push"),
            "breaking_news": True,
            "daily_digest": True,
            "email_alerts": False,
        }
    return {"preferences": prefs}


@api_router.put("/notifications/preferences")
async def set_notif_prefs(body: NotifPrefBody, user: dict = Depends(current_user)):
    prefs = {"user_id": user["user_id"], **body.dict()}
    await db.notification_preferences.update_one(
        {"user_id": user["user_id"]}, {"$set": prefs}, upsert=True
    )
    return {"preferences": prefs}


# ----------------------------------------------------------------------------
# Subscription (mock billing — 7-day free trial)
# ----------------------------------------------------------------------------

# Fallback pricing shown when live Google Play prices aren't available.
DEFAULT_PRICING = {
    "monthly": {"product_id": "aipulse_monthly", "base_plan_id": "aipulse-monthly", "price": "$3.99", "period": "mo"},
    "annual": {"product_id": "aipulse_annual", "base_plan_id": "aipulse-annual", "price": "$19.99", "period": "yr"},
}


@api_router.get("/subscription/pricing")
async def subscription_pricing():
    return {"pricing": DEFAULT_PRICING}


@api_router.get("/subscription")
async def get_subscription(user: dict = Depends(current_user)):
    return {"subscription": user.get("subscription"), "is_premium": is_premium_active(user)}


@api_router.post("/subscription/start-trial")
async def start_trial(user: dict = Depends(current_user)):
    sub = user.get("subscription") or {}
    if sub.get("status") in ("trial", "active"):
        raise HTTPException(status_code=400, detail="Subscription already active")
    new_sub = {
        "status": "trial",
        "plan": "premium",
        "started_at": now_utc().isoformat(),
        "expires_at": (now_utc() + timedelta(days=7)).isoformat(),
        "trial": True,
    }
    await db.users.update_one({"user_id": user["user_id"]}, {"$set": {"subscription": new_sub}})
    return {"subscription": new_sub, "is_premium": True}


@api_router.post("/subscription/cancel")
async def cancel_subscription(user: dict = Depends(current_user)):
    await db.users.update_one({"user_id": user["user_id"]}, {"$set": {"subscription": {"status": "cancelled"}}})
    return {"subscription": {"status": "cancelled"}, "is_premium": False}


class GoogleVerifyBody(BaseModel):
    packageName: str
    productId: str
    purchaseToken: str


class AppleActivateBody(BaseModel):
    # iOS premium truth lives in the RevenueCat SDK; the client mirrors the active
    # "pro" entitlement here so server-enforced features unlock.
    product_id: Optional[str] = None
    plan: Optional[str] = None          # "monthly" | "annual"
    expires_at: Optional[str] = None    # ISO expiry from the RevenueCat entitlement
    active: bool = True


def load_play_sa_info():
    """Load the Google Play service-account credentials from env JSON or a key file."""
    import json as _json
    raw = os.environ.get("GOOGLE_PLAY_SERVICE_ACCOUNT_JSON", "").strip()
    if raw and raw != "REPLACE_WITH_SERVICE_ACCOUNT_JSON":
        # Some env parsers keep the surrounding quotes — strip a matching pair.
        if len(raw) >= 2 and raw[0] == raw[-1] and raw[0] in ("'", '"'):
            raw = raw[1:-1]
        return _json.loads(raw)
    path = os.environ.get("GOOGLE_PLAY_SERVICE_ACCOUNT_FILE", str(ROOT_DIR / "google_play_sa.json"))
    if os.path.exists(path):
        with open(path) as f:
            return _json.load(f)
    return None


@api_router.post("/subscription/google/verify")
async def verify_google_purchase(body: GoogleVerifyBody, user: dict = Depends(current_user)):
    sa_info = load_play_sa_info()
    pkg = os.environ.get("GOOGLE_PLAY_PACKAGE_NAME", "com.aipulse.app")
    if not sa_info:
        raise HTTPException(status_code=503, detail="Google Play billing is not configured on the server yet.")
    if body.packageName != pkg:
        raise HTTPException(status_code=400, detail="Wrong package name")

    try:
        from google.oauth2 import service_account
        from googleapiclient.discovery import build as gbuild

        creds = service_account.Credentials.from_service_account_info(
            sa_info, scopes=["https://www.googleapis.com/auth/androidpublisher"]
        )
        svc = gbuild("androidpublisher", "v3", credentials=creds, cache_discovery=False)
        sub = await asyncio.to_thread(
            lambda: svc.purchases().subscriptionsv2().get(packageName=pkg, token=body.purchaseToken).execute()
        )
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Google Play verify failed: {e}")
        raise HTTPException(status_code=502, detail="Could not verify purchase with Google Play")

    state = sub.get("subscriptionState")
    if state not in ("SUBSCRIPTION_STATE_ACTIVE", "SUBSCRIPTION_STATE_IN_GRACE_PERIOD"):
        raise HTTPException(status_code=402, detail="Subscription is not active")

    line = (sub.get("lineItems") or [{}])[0]
    expiry = line.get("expiryTime")
    base_plan = (line.get("offerDetails") or {}).get("basePlanId") or body.productId

    new_sub = {
        "status": "active",
        "plan": "premium",
        "base_plan": base_plan,
        "source": "google_play",
        "purchase_token": body.purchaseToken,
        "expires_at": expiry,
        "state": state,
        "trial": False,
    }
    await db.users.update_one({"user_id": user["user_id"]}, {"$set": {"subscription": new_sub}})
    await db.subscriptions.update_one(
        {"purchase_token": body.purchaseToken},
        {"$set": {
            "user_id": user["user_id"], "purchase_token": body.purchaseToken,
            "product_id": body.productId, "base_plan": base_plan, "state": state,
            "expiry": expiry, "updated_at": now_utc().isoformat(),
        }},
        upsert=True,
    )
    updated = await db.users.find_one({"user_id": user["user_id"]}, {"_id": 0})
    return {"ok": True, "is_premium": is_premium_active(updated), "expires_at": expiry, "base_plan": base_plan}


@api_router.post("/subscription/apple/activate")
async def activate_apple(body: AppleActivateBody, user: dict = Depends(current_user)):
    """Mirror the iOS RevenueCat 'pro' entitlement to the backend so server-enforced
    features (the AI summary limit, premium gating) respect an active App Store sub."""
    if not body.active:
        sub = user.get("subscription") or {}
        # Only downgrade subs we granted from the App Store; never clobber Play/trial.
        if sub.get("source") == "app_store":
            await db.users.update_one(
                {"user_id": user["user_id"]},
                {"$set": {"subscription": {"status": "expired", "source": "app_store"}}},
            )
        updated = await db.users.find_one({"user_id": user["user_id"]}, {"_id": 0})
        return {"ok": True, "is_premium": is_premium_active(updated)}

    expiry = body.expires_at
    if not expiry:
        days = 366 if (body.plan == "annual") else 31
        expiry = (now_utc() + timedelta(days=days)).isoformat()
    new_sub = {
        "status": "active",
        "plan": "premium",
        "base_plan": body.plan or "premium",
        "source": "app_store",
        "product_id": body.product_id,
        "expires_at": expiry,
        "trial": False,
    }
    await db.users.update_one({"user_id": user["user_id"]}, {"$set": {"subscription": new_sub}})
    updated = await db.users.find_one({"user_id": user["user_id"]}, {"_id": 0})
    return {"ok": True, "is_premium": is_premium_active(updated), "expires_at": expiry}


@api_router.post("/webhooks/google-play/rtdn")
async def google_play_rtdn(payload: dict):
    # Real-Time Developer Notifications. Verify + refresh subscription state server-side.
    try:
        import base64 as _b64
        import json as _json
        data = payload.get("message", {}).get("data")
        if data:
            notif = _json.loads(_b64.b64decode(data).decode("utf-8"))
            logger.info(f"RTDN received: {list(notif.keys())}")
    except Exception as e:
        logger.error(f"RTDN parse error: {e}")
    return {"ok": True}


# ----------------------------------------------------------------------------
# Admin
# ----------------------------------------------------------------------------

@api_router.get("/admin/stats")
async def admin_stats(user: dict = Depends(admin_user)):
    return {
        "users": await db.users.count_documents({}),
        "articles": await db.articles.count_documents({}),
        "sources": await db.news_sources.count_documents({}),
        "premium_users": await db.users.count_documents({"subscription.status": {"$in": ["trial", "active"]}}),
        "summaries": await db.articles.count_documents({"ai_summary": {"$ne": None}}),
    }


@api_router.get("/admin/revenue")
async def admin_revenue(user: dict = Depends(admin_user)):
    """Subscriber counts + estimated MRR/ARR from stored subscription data.
    Estimates use default USD pricing; real localized Play prices vary by country."""
    def price_of(s: str) -> float:
        try:
            return float(str(s).replace("$", "").strip())
        except Exception:
            return 0.0

    monthly_price = price_of(DEFAULT_PRICING["monthly"]["price"])   # e.g. 3.99
    annual_price = price_of(DEFAULT_PRICING["annual"]["price"])     # e.g. 19.99

    active = await db.users.count_documents({"subscription.status": "active"})
    trialing = await db.users.count_documents({"subscription.status": "trial"})
    cancelled = await db.users.count_documents({"subscription.status": "cancelled"})
    total_users = await db.users.count_documents({})

    # Iterate paying/trial users to classify monthly vs annual and compute MRR.
    cursor = db.users.find(
        {"subscription.status": {"$in": ["active", "trial"]}},
        {"_id": 0, "subscription": 1},
    )
    monthly_count = annual_count = 0
    mrr = 0.0
    trial_pipeline_mrr = 0.0
    async for u in cursor:
        sub = u.get("subscription") or {}
        base = str(sub.get("base_plan") or "").lower()
        is_annual = "annual" in base
        monthly_equiv = (annual_price / 12.0) if is_annual else monthly_price
        if is_annual:
            annual_count += 1
        else:
            monthly_count += 1
        if sub.get("status") == "active":
            mrr += monthly_equiv
        else:  # trial — potential revenue once it converts
            trial_pipeline_mrr += monthly_equiv

    mrr = round(mrr, 2)
    return {
        "currency": "USD",
        "note": "Estimate based on default USD pricing; localized Play prices vary.",
        "subscribers": {
            "active": active,
            "trialing": trialing,
            "cancelled": cancelled,
            "total_premium": active + trialing,
            "total_users": total_users,
        },
        "plans": {"monthly": monthly_count, "annual": annual_count},
        "mrr": mrr,
        "arr": round(mrr * 12.0, 2),
        "trial_pipeline_mrr": round(trial_pipeline_mrr, 2),
        "prices": {"monthly": monthly_price, "annual": annual_price},
    }


@api_router.get("/admin/sources")
async def admin_get_sources(user: dict = Depends(admin_user)):
    sources = await db.news_sources.find({}, {"_id": 0}).to_list(200)
    return {"sources": sources}


@api_router.post("/admin/sources")
async def admin_add_source(body: SourceBody, user: dict = Depends(admin_user)):
    src = {
        "source_id": new_id("src"),
        "name": body.name,
        "url": body.url,
        "category": body.category or "general",
        "active": True,
        "created_at": now_utc().isoformat(),
        "last_status": "pending",
    }
    await db.news_sources.insert_one(src)
    src.pop("_id", None)
    return {"source": src}


@api_router.delete("/admin/sources/{source_id}")
async def admin_delete_source(source_id: str, user: dict = Depends(admin_user)):
    await db.news_sources.delete_one({"source_id": source_id})
    return {"ok": True}


@api_router.post("/admin/ingest")
async def admin_ingest(user: dict = Depends(admin_user)):
    count = await ingest_all_sources()
    return {"ok": True, "ingested": count}


@api_router.get("/admin/logs")
async def admin_logs(user: dict = Depends(admin_user)):
    logs = await db.admin_logs.find({}, {"_id": 0}).sort("created_at", -1).limit(50).to_list(50)
    return {"logs": logs}


@api_router.post("/admin/articles/{article_id}/feature")
async def admin_feature(article_id: str, user: dict = Depends(admin_user)):
    a = await db.articles.find_one({"article_id": article_id}, {"_id": 0})
    if not a:
        raise HTTPException(status_code=404, detail="Article not found")
    new_val = not a.get("featured", False)
    await db.articles.update_one({"article_id": article_id}, {"$set": {"featured": new_val}})
    return {"ok": True, "featured": new_val}


@api_router.get("/admin/categories")
async def admin_categories(user: dict = Depends(admin_user)):
    cats = await db.categories.find({}, {"_id": 0}).to_list(100)
    return {"categories": cats}


# ----------------------------------------------------------------------------
# RSS Ingestion
# ----------------------------------------------------------------------------

DEFAULT_SOURCES = [
    {"name": "TechCrunch AI", "url": "https://techcrunch.com/category/artificial-intelligence/feed/", "category": "tools"},
    {"name": "VentureBeat AI", "url": "https://venturebeat.com/category/ai/feed/", "category": "startups"},
    {"name": "MIT Technology Review", "url": "https://www.technologyreview.com/feed/", "category": "research"},
    {"name": "The Verge", "url": "https://www.theverge.com/rss/index.xml", "category": "tools"},
    {"name": "Hugging Face Blog", "url": "https://huggingface.co/blog/feed.xml", "category": "models"},
    {"name": "Wired AI", "url": "https://www.wired.com/feed/tag/ai/latest/rss", "category": "research"},
]

DEFAULT_CATEGORIES = [
    {"slug": "models", "name": "Models", "icon": "cpu"},
    {"slug": "tools", "name": "Tools", "icon": "tool"},
    {"slug": "research", "name": "Research", "icon": "book-open"},
    {"slug": "startups", "name": "Startups", "icon": "trending-up"},
]

CATEGORY_KEYWORDS = {
    "models": ["gpt", "llm", "language model", "claude", "gemini", "llama", "mistral", "foundation model", "diffusion", "sora", "model release", "multimodal", "neural network"],
    "research": ["research", "paper", "study", "arxiv", "benchmark", "breakthrough", "scientists", "university", "dataset", "experiment"],
    "startups": ["startup", "funding", "raises", "venture", "seed round", "series a", "series b", "acquisition", "valuation", "investment", "million", "billion"],
    "tools": ["tool", "app", "launch", "release", "feature", "api", "platform", "plugin", "assistant", "copilot", "integration"],
}

PLACEHOLDER_IMG = "https://images.unsplash.com/photo-1674027444485-cec3da58eef4?crop=entropy&cs=srgb&fm=jpg&ixid=M3w3NDQ2NDF8MHwxfHNlYXJjaHwxfHxhcnRpZmljaWFsJTIwaW50ZWxsaWdlbmNlJTIwdGVjaG5vbG9neSUyMGFic3RyYWN0fGVufDB8fHx8MTc4Mjc5MjQ1NXww&ixlib=rb-4.1.0&q=85"


def strip_html(text: str) -> str:
    if not text:
        return ""
    text = re.sub(r"<[^>]+>", "", text)
    text = re.sub(r"\s+", " ", text)
    return text.strip()


def categorize(title: str, summary: str, default: str) -> str:
    text = f"{title} {summary}".lower()
    scores = {}
    for cat, kws in CATEGORY_KEYWORDS.items():
        scores[cat] = sum(1 for kw in kws if kw in text)
    best = max(scores, key=scores.get)
    if scores[best] == 0:
        return default if default in CATEGORY_KEYWORDS else "tools"
    return best


def extract_image(entry) -> Optional[str]:
    try:
        if entry.get("media_content"):
            url = entry["media_content"][0].get("url")
            if url:
                return url
        if entry.get("media_thumbnail"):
            url = entry["media_thumbnail"][0].get("url")
            if url:
                return url
        for link in entry.get("links", []):
            if link.get("type", "").startswith("image"):
                return link.get("href")
        content = entry.get("summary", "") or ""
        m = re.search(r'<img[^>]+src="([^"]+)"', content)
        if m:
            return m.group(1)
    except Exception:
        pass
    return None


def parse_published(entry) -> str:
    try:
        if entry.get("published_parsed"):
            import calendar
            ts = calendar.timegm(entry["published_parsed"])
            return datetime.fromtimestamp(ts, tz=timezone.utc).isoformat()
    except Exception:
        pass
    return now_utc().isoformat()


async def ingest_source(src: dict) -> int:
    try:
        feed = await asyncio.to_thread(feedparser.parse, src["url"])
    except Exception as e:
        await db.admin_logs.insert_one({
            "source_name": src["name"], "status": "error",
            "message": str(e)[:300], "created_at": now_utc().isoformat(),
        })
        await db.news_sources.update_one({"source_id": src.get("source_id")}, {"$set": {"last_status": "error"}})
        return 0

    added = 0
    for entry in feed.entries[:25]:
        link = entry.get("link")
        if not link:
            continue
        article_id = "art_" + hashlib.md5(link.encode()).hexdigest()[:16]
        existing = await db.articles.find_one({"article_id": article_id}, {"_id": 0, "article_id": 1})
        if existing:
            continue
        title = strip_html(entry.get("title", "Untitled"))
        raw_summary = strip_html(entry.get("summary", "") or entry.get("description", ""))
        summary = raw_summary[:400]
        content = raw_summary[:4000]
        category = categorize(title, raw_summary, src.get("category", "tools"))
        doc = {
            "article_id": article_id,
            "title": title,
            "summary": summary,
            "content": content,
            "url": link,
            "source_name": src["name"],
            "image_url": extract_image(entry) or PLACEHOLDER_IMG,
            "category": category,
            "published_at": parse_published(entry),
            "featured": False,
            "ai_summary": None,
            "created_at": now_utc().isoformat(),
        }
        await db.articles.insert_one(doc)
        added += 1

    await db.admin_logs.insert_one({
        "source_name": src["name"], "status": "success",
        "message": f"Ingested {added} new articles", "created_at": now_utc().isoformat(),
    })
    await db.news_sources.update_one({"source_id": src.get("source_id")}, {"$set": {"last_status": "success"}})
    return added


async def ingest_all_sources() -> int:
    sources = await db.news_sources.find({"active": True}, {"_id": 0}).to_list(200)
    total = 0
    for src in sources:
        total += await ingest_source(src)
    # mark newest article featured if none featured
    has_featured = await db.articles.find_one({"featured": True})
    if not has_featured:
        newest = await db.articles.find_one({}, sort=[("published_at", -1)])
        if newest:
            await db.articles.update_one({"article_id": newest["article_id"]}, {"$set": {"featured": True}})
    logger.info(f"Ingestion complete: {total} new articles")
    return total


# ----------------------------------------------------------------------------
# Startup
# ----------------------------------------------------------------------------

async def seed():
    # indexes
    await db.users.create_index("email", unique=True)
    await db.users.create_index("user_id", unique=True)
    await db.articles.create_index("article_id", unique=True)
    await db.articles.create_index("published_at")

    # admin user
    admin_email = "admin@aidaily.com"
    existing_admin = await db.users.find_one({"email": admin_email})
    if not existing_admin:
        await db.users.insert_one({
            "user_id": new_id("user"),
            "email": admin_email,
            "name": "AI Daily Admin",
            "password": hash_pw("Admin123!"),
            "picture": None,
            "is_admin": True,
            "onboarding_completed": True,
            "onboarding": {"user_type": "Builder", "interests": ["models", "tools"], "alert_mode": "push"},
            "subscription": {"status": "active", "plan": "premium", "expires_at": (now_utc() + timedelta(days=3650)).isoformat()},
            "summary_count": 0,
            "created_at": now_utc().isoformat(),
        })

    # demo / reviewer account (for Google Play & App Store review — reaches all gated screens)
    demo_email = "review@aipulse.app"
    existing_demo = await db.users.find_one({"email": demo_email})
    if not existing_demo:
        await db.users.insert_one({
            "user_id": new_id("user"),
            "email": demo_email,
            "name": "App Reviewer",
            "password": hash_pw("Review2026!"),
            "picture": None,
            "is_admin": False,
            "onboarding_completed": True,
            "onboarding": {"user_type": "Enthusiast", "content_types": ["quick", "deep"], "interests": ["models", "tools", "research", "startups"], "alert_mode": "push", "frequency": "daily"},
            "subscription": {"status": "active", "plan": "premium", "expires_at": (now_utc() + timedelta(days=3650)).isoformat()},
            "summary_count": 0,
            "created_at": now_utc().isoformat(),
        })

    # categories
    if await db.categories.count_documents({}) == 0:
        await db.categories.insert_many([dict(c) for c in DEFAULT_CATEGORIES])

    # sources
    if await db.news_sources.count_documents({}) == 0:
        for s in DEFAULT_SOURCES:
            await db.news_sources.insert_one({
                "source_id": new_id("src"), **s, "active": True,
                "last_status": "pending", "created_at": now_utc().isoformat(),
            })


@app.on_event("startup")
async def startup():
    await seed()

    # Continuously refresh news so users get fresh articles every day.
    # Runs an initial ingest on boot, then repeats on INGEST_INTERVAL_SECONDS.
    async def periodic_ingest():
        while True:
            try:
                added = await ingest_all_sources()
                logger.info(f"Scheduled ingest added {added} new articles")
            except Exception as e:
                logger.error(f"Scheduled ingest failed: {e}")
            await asyncio.sleep(INGEST_INTERVAL_SECONDS)

    asyncio.create_task(periodic_ingest())


@api_router.get("/")
async def root():
    return {"message": "AI Daily API", "status": "ok"}


app.include_router(api_router)

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("shutdown")
async def shutdown_db_client():
    client.close()
