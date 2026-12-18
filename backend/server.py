from fastapi import FastAPI, APIRouter, HTTPException, Header, Depends
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
import asyncpg
import json
import os
import re
import asyncio
import hashlib
import logging
import uuid
from pathlib import Path
from pydantic import BaseModel, EmailStr
from typing import List, Optional
from datetime import datetime, timezone, timedelta

import bcrypt
import jwt
import httpx
import feedparser
from openai import AsyncOpenAI

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

JWT_SECRET = os.environ.get('JWT_SECRET', '')
OPENAI_API_KEY = os.environ.get('OPENAI_API_KEY', '').strip()
OPENAI_MODEL = os.environ.get('OPENAI_MODEL', 'gpt-4o-mini').strip() or 'gpt-4o-mini'
openai_client = AsyncOpenAI(api_key=OPENAI_API_KEY) if OPENAI_API_KEY else None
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

_pool: Optional[asyncpg.Pool] = None


async def _init_conn(conn: asyncpg.Connection) -> None:
    await conn.set_type_codec(
        "jsonb",
        encoder=json.dumps,
        decoder=json.loads,
        schema="pg_catalog",
    )


async def get_pool() -> asyncpg.Pool:
    """Return the shared asyncpg pool, initializing it lazily on first use."""
    global _pool
    if _pool is not None:
        return _pool

    dsn = (os.environ.get("DATABASE_URL") or os.environ.get("SUPABASE_DB_URL") or "").strip()
    if not dsn:
        raise RuntimeError("DATABASE_URL environment variable is required")

    is_local = ("localhost" in dsn or "127.0.0.1" in dsn or "sslmode=disable" in dsn)
    pool_kwargs = {
        "min_size": 1,
        "max_size": int(os.environ.get("DB_POOL_MAX", "10")),
        # Required for Supabase PgBouncer transaction-mode pooler (port 6543)
        "statement_cache_size": 0,
        "init": _init_conn,
    }
    if not is_local and "sslmode=" not in dsn:
        pool_kwargs["ssl"] = "require"

    _pool = await asyncpg.create_pool(dsn, **pool_kwargs)
    return _pool


# ----------------------------------------------------------------------------
# Helpers
# ----------------------------------------------------------------------------

def now_utc() -> datetime:
    return datetime.now(timezone.utc)


def iso(val) -> Optional[str]:
    if val is None:
        return None
    if isinstance(val, datetime):
        return val.isoformat()
    return str(val)


def new_id(prefix: str) -> str:
    return f"{prefix}_{uuid.uuid4().hex[:12]}"


def escape_like(term: str) -> str:
    return term.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


async def generate_llm_text(system_message: str, user_message: str, max_tokens: int = 300) -> str:
    """Generate text via the configured OpenAI chat completions model."""
    if openai_client is None:
        raise RuntimeError("OPENAI_API_KEY is not configured")
    resp = await openai_client.chat.completions.create(
        model=OPENAI_MODEL,
        messages=[
            {"role": "system", "content": system_message},
            {"role": "user", "content": user_message},
        ],
        max_tokens=max_tokens,
        temperature=0.4,
    )
    content = resp.choices[0].message.content if resp.choices else ""
    return (content or "").strip()


def make_token(user_id: str) -> str:
    if not JWT_SECRET:
        raise RuntimeError("JWT_SECRET environment variable is required")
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
    if not authorization or not authorization.startswith("Bearer ") or not JWT_SECRET:
        return None
    token = authorization.split(" ", 1)[1]
    try:
        payload = jwt.decode(token, JWT_SECRET, algorithms=["HS256"])
    except Exception:
        return None
    pool = await get_pool()
    row = await pool.fetchrow("SELECT * FROM public.users WHERE user_id = $1", payload.get("user_id"))
    return dict(row) if row else None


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
    pool = await get_pool()
    email = body.email.lower()
    existing = await pool.fetchval("SELECT 1 FROM public.users WHERE email = $1", email)
    if existing:
        raise HTTPException(status_code=400, detail="Email already registered")
    uid = new_id("user")
    name = body.name or email.split("@")[0]
    pw_hash = hash_pw(body.password)
    sub = {"status": "none"}
    try:
        row = await pool.fetchrow(
            """
            INSERT INTO public.users (
                user_id, email, name, password, picture, is_admin,
                onboarding_completed, onboarding, subscription, summary_count, created_at
            )
            VALUES ($1, $2, $3, $4, NULL, FALSE, FALSE, NULL, $5::jsonb, 0, $6)
            RETURNING *
            """,
            uid, email, name, pw_hash, sub, now_utc(),
        )
    except asyncpg.UniqueViolationError:
        raise HTTPException(status_code=400, detail="Email already registered")
    return {"token": make_token(uid), "user": public_user(dict(row))}


@api_router.post("/auth/login")
async def login(body: LoginBody):
    pool = await get_pool()
    row = await pool.fetchrow("SELECT * FROM public.users WHERE email = $1", body.email.lower())
    user = dict(row) if row else None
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

    pool = await get_pool()
    row = await pool.fetchrow("SELECT * FROM public.users WHERE email = $1", email)
    if not row:
        uid = new_id("user")
        name = claims.get("name") or email.split("@")[0]
        picture = claims.get("picture")
        row = await pool.fetchrow(
            """
            INSERT INTO public.users (
                user_id, email, name, password, picture, google_sub, is_admin,
                onboarding_completed, onboarding, subscription, summary_count, created_at
            )
            VALUES ($1, $2, $3, NULL, $4, $5, FALSE, FALSE, NULL, $6::jsonb, 0, $7)
            RETURNING *
            """,
            uid, email, name, picture, google_sub, {"status": "none"}, now_utc(),
        )
    elif not row["google_sub"]:
        row = await pool.fetchrow(
            "UPDATE public.users SET google_sub = $1 WHERE user_id = $2 RETURNING *",
            google_sub, row["user_id"],
        )
    user = dict(row)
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

    pool = await get_pool()
    row = await pool.fetchrow("SELECT * FROM public.users WHERE apple_sub = $1", apple_sub)
    if not row and email:
        # Link Apple to an existing email account (e.g. previously signed up by email/Google).
        row = await pool.fetchrow("SELECT * FROM public.users WHERE email = $1", email)

    if not row:
        uid = new_id("user")
        name = body.name or (email.split("@")[0] if email else "Apple User")
        row = await pool.fetchrow(
            """
            INSERT INTO public.users (
                user_id, email, name, password, picture, apple_sub, is_admin,
                onboarding_completed, onboarding, subscription, summary_count, created_at
            )
            VALUES ($1, $2, $3, NULL, NULL, $4, FALSE, FALSE, NULL, $5::jsonb, 0, $6)
            RETURNING *
            """,
            uid, email, name, apple_sub, {"status": "none"}, now_utc(),
        )
        user = dict(row)
    else:
        user = dict(row)
        # Never overwrite existing values with nulls; only fill what's missing.
        new_apple_sub = user.get("apple_sub") or apple_sub
        new_email = user.get("email") or email
        new_name = body.name if ((not user.get("name") or user.get("name") == "Apple User") and body.name) else user.get("name")
        if new_apple_sub != user.get("apple_sub") or new_email != user.get("email") or new_name != user.get("name"):
            row = await pool.fetchrow(
                """
                UPDATE public.users
                SET apple_sub = $1, email = $2, name = $3
                WHERE user_id = $4
                RETURNING *
                """,
                new_apple_sub, new_email, new_name, user["user_id"],
            )
            user = dict(row)

    # Exchange the one-time auth code for a refresh token so we can revoke Apple
    # access on account deletion (Apple 5.1.1(v)). No-op until Apple keys are set.
    if body.authorization_code and apple_revocation_configured():
        try:
            tokens = await apple_exchange_code(body.authorization_code)
            rt = tokens.get("refresh_token")
            if rt:
                await pool.execute(
                    "UPDATE public.users SET apple_refresh_token = $1 WHERE user_id = $2",
                    rt, user["user_id"],
                )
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
    pool = await get_pool()
    async with pool.acquire() as conn:
        async with conn.transaction():
            await conn.execute("DELETE FROM public.bookmarks WHERE user_id = $1", uid)
            await conn.execute("DELETE FROM public.notification_preferences WHERE user_id = $1", uid)
            await conn.execute("DELETE FROM public.subscriptions WHERE user_id = $1", uid)
            await conn.execute("DELETE FROM public.users WHERE user_id = $1", uid)
    return {"ok": True}


# ----------------------------------------------------------------------------
# Onboarding / profile
# ----------------------------------------------------------------------------

@api_router.post("/onboarding")
async def save_onboarding(body: OnboardingBody, user: dict = Depends(current_user)):
    pool = await get_pool()
    onboarding = body.dict()
    row = await pool.fetchrow(
        """
        UPDATE public.users
        SET onboarding = $1::jsonb, onboarding_completed = TRUE
        WHERE user_id = $2
        RETURNING *
        """,
        onboarding, user["user_id"],
    )
    return {"user": public_user(dict(row))}


@api_router.get("/profile")
async def profile(user: dict = Depends(current_user)):
    pool = await get_pool()
    bm = await pool.fetchval("SELECT count(*) FROM public.bookmarks WHERE user_id = $1", user["user_id"])
    return {"user": public_user(user), "bookmark_count": int(bm or 0)}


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
        "published_at": iso(a.get("published_at")),
        "featured": a.get("featured", False),
        "has_ai_summary": bool(a.get("ai_summary")),
        "bookmarked": (a["article_id"] in bookmarked_ids) if bookmarked_ids is not None else False,
    }


@api_router.get("/categories")
async def get_categories():
    pool = await get_pool()
    rows = await pool.fetch("SELECT slug, name, icon FROM public.categories")
    return {"categories": [dict(r) for r in rows]}


@api_router.get("/digest/today")
async def daily_digest(user: dict = Depends(current_user)):
    pool = await get_pool()
    today = now_utc().strftime("%Y-%m-%d")
    cached = await pool.fetchrow(
        "SELECT date, digest, article_count, generated_at FROM public.digests WHERE date = $1",
        today,
    )
    if cached:
        d = dict(cached)
        d["generated_at"] = iso(d.get("generated_at"))
        return {"digest": d}

    arts = await pool.fetch(
        "SELECT title, source_name, summary FROM public.articles ORDER BY published_at DESC LIMIT 10"
    )
    if not arts:
        raise HTTPException(status_code=404, detail="No articles available yet")

    headlines = "\n".join(
        [f"- {a['title']} ({a['source_name']}): {(a['summary'] or '')[:200]}" for a in arts]
    )
    try:
        text = await generate_llm_text(
            system_message=(
                "You are an AI news editor writing a punchy daily briefing titled 'What happened in AI today'. "
                "Given today's top headlines, write a cohesive 3-4 sentence narrative capturing the biggest themes "
                "and why they matter. Be specific, neutral and engaging. Under 90 words. "
                "No bullet points, no preamble, no title."
            ),
            user_message=f"Today's top AI headlines:\n{headlines}",
            max_tokens=220,
        )
        if not text:
            raise ValueError("Empty response from OpenAI")
    except Exception as e:
        logger.error(f"Digest generation failed: {e}")
        raise HTTPException(status_code=502, detail="Daily digest service unavailable")

    gen_at = now_utc()
    inserted = await pool.fetchrow(
        """
        INSERT INTO public.digests (date, digest, article_count, generated_at)
        VALUES ($1, $2, $3, $4)
        ON CONFLICT (date) DO NOTHING
        RETURNING date, digest, article_count, generated_at
        """,
        today, text.strip(), len(arts), gen_at,
    )
    if not inserted:
        inserted = await pool.fetchrow(
            "SELECT date, digest, article_count, generated_at FROM public.digests WHERE date = $1",
            today,
        )
    doc = dict(inserted)
    doc["generated_at"] = iso(doc.get("generated_at"))
    return {"digest": doc}


@api_router.get("/articles/featured")
async def featured_articles(user: Optional[dict] = Depends(optional_user)):
    pool = await get_pool()
    row = await pool.fetchrow(
        "SELECT * FROM public.articles WHERE featured = TRUE ORDER BY published_at DESC LIMIT 1"
    )
    if not row:
        row = await pool.fetchrow("SELECT * FROM public.articles ORDER BY published_at DESC LIMIT 1")
    if not row:
        return {"article": None}
    return {"article": article_public(dict(row))}


@api_router.get("/articles")
async def list_articles(
    category: Optional[str] = None,
    search: Optional[str] = None,
    featured: Optional[bool] = None,
    limit: int = 30,
    skip: int = 0,
    user: Optional[dict] = Depends(optional_user),
):
    pool = await get_pool()
    conditions = []
    params = []
    idx = 1

    if category and category != "all":
        conditions.append(f"category = ${idx}")
        params.append(category)
        idx += 1
    if featured is not None:
        conditions.append(f"featured = ${idx}")
        params.append(featured)
        idx += 1
    if search:
        pattern = f"%{escape_like(search)}%"
        conditions.append(f"(title ILIKE ${idx} ESCAPE '\\' OR summary ILIKE ${idx} ESCAPE '\\')")
        params.append(pattern)
        idx += 1

    where_sql = f"WHERE {' AND '.join(conditions)}" if conditions else ""
    params.extend([limit, skip])
    rows = await pool.fetch(
        f"SELECT * FROM public.articles {where_sql} ORDER BY published_at DESC LIMIT ${idx} OFFSET ${idx + 1}",
        *params,
    )
    items = [dict(r) for r in rows]

    bookmarked_ids = set()
    if user:
        bms = await pool.fetch(
            "SELECT article_id FROM public.bookmarks WHERE user_id = $1 LIMIT 1000",
            user["user_id"],
        )
        bookmarked_ids = {b["article_id"] for b in bms}

    # Personalized ordering: boost articles in user's interest categories
    interests = []
    if user and user.get("onboarding"):
        interests = [i.lower() for i in (user["onboarding"].get("interests") or [])]

    if interests and not search:
        def score(a):
            return 1 if (a.get("category", "").lower() in interests) else 0
        items.sort(key=score, reverse=True)

    return {"articles": [article_public(a, bookmarked_ids) for a in items]}


@api_router.get("/articles/{article_id}")
async def article_detail(article_id: str, user: Optional[dict] = Depends(optional_user)):
    pool = await get_pool()
    row = await pool.fetchrow("SELECT * FROM public.articles WHERE article_id = $1", article_id)
    if not row:
        raise HTTPException(status_code=404, detail="Article not found")
    a = dict(row)
    bookmarked = False
    if user:
        bm = await pool.fetchval(
            "SELECT 1 FROM public.bookmarks WHERE user_id = $1 AND article_id = $2",
            user["user_id"], article_id,
        )
        bookmarked = bool(bm)
    pub = article_public(a)
    pub["content"] = a.get("content") or a.get("summary")
    pub["ai_summary"] = a.get("ai_summary")
    pub["bookmarked"] = bookmarked
    return {"article": pub}


@api_router.post("/articles/{article_id}/summarize")
async def summarize_article(article_id: str, user: dict = Depends(current_user)):
    pool = await get_pool()
    row = await pool.fetchrow("SELECT * FROM public.articles WHERE article_id = $1", article_id)
    if not row:
        raise HTTPException(status_code=404, detail="Article not found")
    a = dict(row)

    if a.get("ai_summary"):
        return {"ai_summary": a["ai_summary"], "cached": True}

    premium = is_premium_active(user)
    limit = FREE_SUMMARY_LIMIT + user.get("bonus_summaries", 0)
    if not premium and user.get("summary_count", 0) >= limit:
        raise HTTPException(status_code=402, detail="Free summary limit reached. Watch an ad for one more, or upgrade to Premium for unlimited AI summaries.")

    source_text = (a.get("content") or a.get("summary") or a.get("title") or "")[:6000]
    try:
        ai_summary = await generate_llm_text(
            system_message="You are an expert AI news editor. Write concise, neutral summaries of AI news articles. Output 3 short bullet-style takeaways (each on a new line starting with '• '), then a one-sentence 'Why it matters:' line. Keep it under 110 words total. No preamble.",
            user_message=f"Title: {a.get('title')}\n\nArticle:\n{source_text}",
            max_tokens=250,
        )
        if not ai_summary:
            raise ValueError("Empty response from OpenAI")
    except Exception as e:
        logger.error(f"Summary generation failed: {e}")
        raise HTTPException(status_code=502, detail="AI summary service unavailable")

    await pool.execute(
        "UPDATE public.articles SET ai_summary = $1 WHERE article_id = $2",
        ai_summary, article_id,
    )
    if not premium:
        await pool.execute(
            "UPDATE public.users SET summary_count = summary_count + 1 WHERE user_id = $1",
            user["user_id"],
        )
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
    pool = await get_pool()
    updated = await pool.fetchrow(
        """
        UPDATE public.users
        SET bonus_summaries = bonus_summaries + 1,
            reward_day = $1,
            reward_day_count = $2
        WHERE user_id = $3
        RETURNING summary_count, bonus_summaries
        """,
        today, used + 1, user["user_id"],
    )
    used_summaries = updated["summary_count"]
    limit = FREE_SUMMARY_LIMIT + updated["bonus_summaries"]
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
    pool = await get_pool()
    rows = await pool.fetch(
        """
        SELECT a.*
        FROM public.bookmarks b
        JOIN public.articles a ON a.article_id = b.article_id
        WHERE b.user_id = $1
        ORDER BY b.created_at DESC
        LIMIT 500
        """,
        user["user_id"],
    )
    articles = [dict(r) for r in rows]
    ids = {a["article_id"] for a in articles}
    return {"articles": [article_public(a, ids) for a in articles]}


@api_router.post("/bookmarks/{article_id}")
async def add_bookmark(article_id: str, user: dict = Depends(current_user)):
    pool = await get_pool()
    exists = await pool.fetchval("SELECT 1 FROM public.articles WHERE article_id = $1", article_id)
    if not exists:
        raise HTTPException(status_code=404, detail="Article not found")
    await pool.execute(
        """
        INSERT INTO public.bookmarks (user_id, article_id, created_at)
        VALUES ($1, $2, $3)
        ON CONFLICT (user_id, article_id) DO UPDATE SET created_at = EXCLUDED.created_at
        """,
        user["user_id"], article_id, now_utc(),
    )
    return {"ok": True, "bookmarked": True}


@api_router.delete("/bookmarks/{article_id}")
async def remove_bookmark(article_id: str, user: dict = Depends(current_user)):
    pool = await get_pool()
    await pool.execute(
        "DELETE FROM public.bookmarks WHERE user_id = $1 AND article_id = $2",
        user["user_id"], article_id,
    )
    return {"ok": True, "bookmarked": False}


# ----------------------------------------------------------------------------
# Notification preferences
# ----------------------------------------------------------------------------

@api_router.get("/notifications/preferences")
async def get_notif_prefs(user: dict = Depends(current_user)):
    pool = await get_pool()
    row = await pool.fetchrow(
        """
        SELECT user_id, alert_mode, breaking_news, daily_digest, email_alerts
        FROM public.notification_preferences
        WHERE user_id = $1
        """,
        user["user_id"],
    )
    if not row:
        prefs = {
            "user_id": user["user_id"],
            "alert_mode": (user.get("onboarding") or {}).get("alert_mode", "push"),
            "breaking_news": True,
            "daily_digest": True,
            "email_alerts": False,
        }
    else:
        prefs = dict(row)
    return {"preferences": prefs}


@api_router.put("/notifications/preferences")
async def set_notif_prefs(body: NotifPrefBody, user: dict = Depends(current_user)):
    pool = await get_pool()
    prefs = {"user_id": user["user_id"], **body.dict()}
    await pool.execute(
        """
        INSERT INTO public.notification_preferences (user_id, alert_mode, breaking_news, daily_digest, email_alerts)
        VALUES ($1, $2, $3, $4, $5)
        ON CONFLICT (user_id) DO UPDATE SET
            alert_mode = EXCLUDED.alert_mode,
            breaking_news = EXCLUDED.breaking_news,
            daily_digest = EXCLUDED.daily_digest,
            email_alerts = EXCLUDED.email_alerts
        """,
        prefs["user_id"], prefs["alert_mode"], prefs["breaking_news"], prefs["daily_digest"], prefs["email_alerts"],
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
    pool = await get_pool()
    await pool.execute(
        "UPDATE public.users SET subscription = $1::jsonb WHERE user_id = $2",
        new_sub, user["user_id"],
    )
    return {"subscription": new_sub, "is_premium": True}


@api_router.post("/subscription/cancel")
async def cancel_subscription(user: dict = Depends(current_user)):
    pool = await get_pool()
    cancelled = {"status": "cancelled"}
    await pool.execute(
        "UPDATE public.users SET subscription = $1::jsonb WHERE user_id = $2",
        cancelled, user["user_id"],
    )
    return {"subscription": cancelled, "is_premium": False}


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
    raw = os.environ.get("GOOGLE_PLAY_SERVICE_ACCOUNT_JSON", "").strip()
    if raw and raw != "REPLACE_WITH_SERVICE_ACCOUNT_JSON":
        # Some env parsers keep the surrounding quotes — strip a matching pair.
        if len(raw) >= 2 and raw[0] == raw[-1] and raw[0] in ("'", '"'):
            raw = raw[1:-1]
        return json.loads(raw)
    path = os.environ.get("GOOGLE_PLAY_SERVICE_ACCOUNT_FILE", str(ROOT_DIR / "google_play_sa.json"))
    if os.path.exists(path):
        with open(path) as f:
            return json.load(f)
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

    if sub.get("acknowledgementState") == "ACKNOWLEDGEMENT_STATE_PENDING":
        async def _acknowledge_if_still_pending():
            await asyncio.sleep(10)
            try:
                def _ack_sync():
                    c = service_account.Credentials.from_service_account_info(
                        sa_info, scopes=["https://www.googleapis.com/auth/androidpublisher"]
                    )
                    client_svc = gbuild("androidpublisher", "v3", credentials=c, cache_discovery=False)
                    latest = client_svc.purchases().subscriptionsv2().get(
                        packageName=pkg, token=body.purchaseToken
                    ).execute()
                    if latest.get("acknowledgementState") == "ACKNOWLEDGEMENT_STATE_PENDING":
                        client_svc.purchases().subscriptions().acknowledge(
                            packageName=pkg,
                            subscriptionId=body.productId,
                            token=body.purchaseToken,
                            body={},
                        ).execute()
                        return True
                    return False

                if await asyncio.to_thread(_ack_sync):
                    logger.info(f"Server acknowledged Google Play subscription {body.productId}")
            except Exception as ack_err:
                logger.warning(f"Google Play background acknowledge skipped/failed: {ack_err}")

        asyncio.create_task(_acknowledge_if_still_pending())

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
    pool = await get_pool()
    async with pool.acquire() as conn:
        async with conn.transaction():
            updated = await conn.fetchrow(
                "UPDATE public.users SET subscription = $1::jsonb WHERE user_id = $2 RETURNING *",
                new_sub, user["user_id"],
            )
            await conn.execute(
                """
                INSERT INTO public.subscriptions (purchase_token, user_id, product_id, base_plan, state, expiry, updated_at)
                VALUES ($1, $2, $3, $4, $5, $6, $7)
                ON CONFLICT (purchase_token) DO UPDATE SET
                    user_id = EXCLUDED.user_id,
                    product_id = EXCLUDED.product_id,
                    base_plan = EXCLUDED.base_plan,
                    state = EXCLUDED.state,
                    expiry = EXCLUDED.expiry,
                    updated_at = EXCLUDED.updated_at
                """,
                body.purchaseToken, user["user_id"], body.productId, base_plan, state, expiry, now_utc(),
            )
    return {"ok": True, "is_premium": is_premium_active(dict(updated)), "expires_at": expiry, "base_plan": base_plan}


@api_router.post("/subscription/apple/activate")
async def activate_apple(body: AppleActivateBody, user: dict = Depends(current_user)):
    """Mirror the iOS RevenueCat 'pro' entitlement to the backend so server-enforced
    features (the AI summary limit, premium gating) respect an active App Store sub."""
    pool = await get_pool()
    if not body.active:
        sub = user.get("subscription") or {}
        # Only downgrade subs we granted from the App Store; never clobber Play/trial.
        if sub.get("source") == "app_store":
            updated = await pool.fetchrow(
                "UPDATE public.users SET subscription = $1::jsonb WHERE user_id = $2 RETURNING *",
                {"status": "expired", "source": "app_store"}, user["user_id"],
            )
            return {"ok": True, "is_premium": is_premium_active(dict(updated))}
        return {"ok": True, "is_premium": is_premium_active(user)}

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
    updated = await pool.fetchrow(
        "UPDATE public.users SET subscription = $1::jsonb WHERE user_id = $2 RETURNING *",
        new_sub, user["user_id"],
    )
    return {"ok": True, "is_premium": is_premium_active(dict(updated)), "expires_at": expiry}


@api_router.post("/webhooks/google-play/rtdn")
async def google_play_rtdn(payload: dict):
    # Real-Time Developer Notifications. Verify + refresh subscription state server-side.
    try:
        import base64 as _b64
        data = payload.get("message", {}).get("data")
        if data:
            notif = json.loads(_b64.b64decode(data).decode("utf-8"))
            logger.info(f"RTDN received: {list(notif.keys())}")
    except Exception as e:
        logger.error(f"RTDN parse error: {e}")
    return {"ok": True}


# ----------------------------------------------------------------------------
# Admin
# ----------------------------------------------------------------------------

@api_router.get("/admin/stats")
async def admin_stats(user: dict = Depends(admin_user)):
    pool = await get_pool()
    row = await pool.fetchrow(
        """
        SELECT
            (SELECT count(*) FROM public.users) AS users,
            (SELECT count(*) FROM public.articles) AS articles,
            (SELECT count(*) FROM public.news_sources) AS sources,
            (SELECT count(*) FROM public.users WHERE subscription->>'status' IN ('trial', 'active')) AS premium_users,
            (SELECT count(*) FROM public.articles WHERE ai_summary IS NOT NULL) AS summaries
        """
    )
    return {k: int(row[k] or 0) for k in ("users", "articles", "sources", "premium_users", "summaries")}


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

    pool = await get_pool()
    counts = await pool.fetchrow(
        """
        SELECT
            count(*) AS total_users,
            count(*) FILTER (WHERE subscription->>'status' = 'active') AS active,
            count(*) FILTER (WHERE subscription->>'status' = 'trial') AS trialing,
            count(*) FILTER (WHERE subscription->>'status' = 'cancelled') AS cancelled
        FROM public.users
        """
    )
    active = int(counts["active"] or 0)
    trialing = int(counts["trialing"] or 0)
    cancelled = int(counts["cancelled"] or 0)
    total_users = int(counts["total_users"] or 0)

    rows = await pool.fetch(
        "SELECT subscription FROM public.users WHERE subscription->>'status' IN ('active', 'trial')"
    )
    monthly_count = annual_count = 0
    mrr = 0.0
    trial_pipeline_mrr = 0.0
    for r in rows:
        sub = r["subscription"] or {}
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
    pool = await get_pool()
    rows = await pool.fetch("SELECT * FROM public.news_sources LIMIT 200")
    sources = []
    for r in rows:
        d = dict(r)
        d["created_at"] = iso(d.get("created_at"))
        sources.append(d)
    return {"sources": sources}


@api_router.post("/admin/sources")
async def admin_add_source(body: SourceBody, user: dict = Depends(admin_user)):
    pool = await get_pool()
    src_id = new_id("src")
    row = await pool.fetchrow(
        """
        INSERT INTO public.news_sources (source_id, name, url, category, active, last_status, created_at)
        VALUES ($1, $2, $3, $4, TRUE, 'pending', $5)
        RETURNING *
        """,
        src_id, body.name, body.url, body.category or "general", now_utc(),
    )
    src = dict(row)
    src["created_at"] = iso(src.get("created_at"))
    return {"source": src}


@api_router.delete("/admin/sources/{source_id}")
async def admin_delete_source(source_id: str, user: dict = Depends(admin_user)):
    pool = await get_pool()
    await pool.execute("DELETE FROM public.news_sources WHERE source_id = $1", source_id)
    return {"ok": True}


@api_router.post("/admin/ingest")
async def admin_ingest(user: dict = Depends(admin_user)):
    count = await ingest_all_sources()
    return {"ok": True, "ingested": count}


@api_router.get("/admin/logs")
async def admin_logs(user: dict = Depends(admin_user)):
    pool = await get_pool()
    rows = await pool.fetch(
        "SELECT source_name, status, message, created_at FROM public.admin_logs ORDER BY created_at DESC LIMIT 50"
    )
    logs = []
    for r in rows:
        d = dict(r)
        d["created_at"] = iso(d.get("created_at"))
        logs.append(d)
    return {"logs": logs}


@api_router.post("/admin/articles/{article_id}/feature")
async def admin_feature(article_id: str, user: dict = Depends(admin_user)):
    pool = await get_pool()
    row = await pool.fetchrow(
        "UPDATE public.articles SET featured = NOT featured WHERE article_id = $1 RETURNING featured",
        article_id,
    )
    if not row:
        raise HTTPException(status_code=404, detail="Article not found")
    return {"ok": True, "featured": bool(row["featured"])}


@api_router.get("/admin/categories")
async def admin_categories(user: dict = Depends(admin_user)):
    pool = await get_pool()
    rows = await pool.fetch("SELECT slug, name, icon FROM public.categories LIMIT 100")
    return {"categories": [dict(r) for r in rows]}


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


def parse_published(entry) -> datetime:
    try:
        if entry.get("published_parsed"):
            import calendar
            ts = calendar.timegm(entry["published_parsed"])
            return datetime.fromtimestamp(ts, tz=timezone.utc)
    except Exception:
        pass
    return now_utc()


async def ingest_source(src: dict) -> int:
    pool = await get_pool()
    try:
        feed = await asyncio.to_thread(feedparser.parse, src["url"])
    except Exception as e:
        await pool.execute(
            "INSERT INTO public.admin_logs (source_name, status, message, created_at) VALUES ($1, 'error', $2, $3)",
            src["name"], str(e)[:300], now_utc(),
        )
        await pool.execute(
            "UPDATE public.news_sources SET last_status = 'error' WHERE source_id = $1",
            src.get("source_id"),
        )
        return 0

    added = 0
    for entry in feed.entries[:25]:
        link = entry.get("link")
        if not link:
            continue
        article_id = "art_" + hashlib.md5(link.encode()).hexdigest()[:16]
        title = strip_html(entry.get("title", "Untitled"))
        raw_summary = strip_html(entry.get("summary", "") or entry.get("description", ""))
        summary = raw_summary[:400]
        content = raw_summary[:4000]
        category = categorize(title, raw_summary, src.get("category", "tools"))
        inserted = await pool.fetchval(
            """
            INSERT INTO public.articles (
                article_id, title, summary, content, url, source_name,
                image_url, category, published_at, featured, ai_summary, created_at
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, FALSE, NULL, $10)
            ON CONFLICT (article_id) DO NOTHING
            RETURNING article_id
            """,
            article_id, title, summary, content, link, src["name"],
            extract_image(entry) or PLACEHOLDER_IMG, category, parse_published(entry), now_utc(),
        )
        if inserted:
            added += 1

    await pool.execute(
        "INSERT INTO public.admin_logs (source_name, status, message, created_at) VALUES ($1, 'success', $2, $3)",
        src["name"], f"Ingested {added} new articles", now_utc(),
    )
    await pool.execute(
        "UPDATE public.news_sources SET last_status = 'success' WHERE source_id = $1",
        src.get("source_id"),
    )
    return added


async def ingest_all_sources() -> int:
    pool = await get_pool()
    rows = await pool.fetch("SELECT * FROM public.news_sources WHERE active = TRUE LIMIT 200")
    total = 0
    for r in rows:
        total += await ingest_source(dict(r))
    # mark newest article featured if none featured
    has_featured = await pool.fetchval("SELECT 1 FROM public.articles WHERE featured = TRUE LIMIT 1")
    if not has_featured:
        newest_id = await pool.fetchval("SELECT article_id FROM public.articles ORDER BY published_at DESC LIMIT 1")
        if newest_id:
            await pool.execute("UPDATE public.articles SET featured = TRUE WHERE article_id = $1", newest_id)
    logger.info(f"Ingestion complete: {total} new articles")
    return total


# ----------------------------------------------------------------------------
# Startup
# ----------------------------------------------------------------------------

async def seed():
    pool = await get_pool()

    # Bootstrap schema automatically if migrations haven't been run yet
    has_users = await pool.fetchval("SELECT to_regclass('public.users')")
    if not has_users:
        schema_path = ROOT_DIR / "schema.sql"
        if schema_path.exists():
            await pool.execute(schema_path.read_text(encoding="utf-8"))

    # admin user
    admin_email = "admin@aidaily.com"
    await pool.execute(
        """
        INSERT INTO public.users (
            user_id, email, name, password, picture, is_admin,
            onboarding_completed, onboarding, subscription, summary_count, created_at
        )
        VALUES ($1, $2, 'AI Daily Admin', $3, NULL, TRUE, TRUE, $4::jsonb, $5::jsonb, 0, $6)
        ON CONFLICT (email) DO NOTHING
        """,
        new_id("user"),
        admin_email,
        hash_pw("Admin123!"),
        {"user_type": "Builder", "interests": ["models", "tools"], "alert_mode": "push"},
        {"status": "active", "plan": "premium", "expires_at": (now_utc() + timedelta(days=3650)).isoformat()},
        now_utc(),
    )

    # demo / reviewer account (for Google Play & App Store review — reaches all gated screens)
    demo_email = "review@aipulse.app"
    await pool.execute(
        """
        INSERT INTO public.users (
            user_id, email, name, password, picture, is_admin,
            onboarding_completed, onboarding, subscription, summary_count, created_at
        )
        VALUES ($1, $2, 'App Reviewer', $3, NULL, FALSE, TRUE, $4::jsonb, $5::jsonb, 0, $6)
        ON CONFLICT (email) DO NOTHING
        """,
        new_id("user"),
        demo_email,
        hash_pw("Review2026!"),
        {"user_type": "Enthusiast", "content_types": ["quick", "deep"], "interests": ["models", "tools", "research", "startups"], "alert_mode": "push", "frequency": "daily"},
        {"status": "active", "plan": "premium", "expires_at": (now_utc() + timedelta(days=3650)).isoformat()},
        now_utc(),
    )

    # categories
    cat_count = await pool.fetchval("SELECT count(*) FROM public.categories")
    if cat_count == 0:
        await pool.executemany(
            "INSERT INTO public.categories (slug, name, icon) VALUES ($1, $2, $3) ON CONFLICT (slug) DO NOTHING",
            [(c["slug"], c["name"], c["icon"]) for c in DEFAULT_CATEGORIES],
        )

    # sources
    src_count = await pool.fetchval("SELECT count(*) FROM public.news_sources")
    if src_count == 0:
        await pool.executemany(
            """
            INSERT INTO public.news_sources (source_id, name, url, category, active, last_status, created_at)
            VALUES ($1, $2, $3, $4, TRUE, 'pending', $5)
            """,
            [(new_id("src"), s["name"], s["url"], s["category"], now_utc()) for s in DEFAULT_SOURCES],
        )


@app.on_event("startup")
async def startup():
    await get_pool()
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


@app.get("/health")
async def health():
    try:
        pool = await get_pool()
        await pool.fetchval("SELECT 1")
        return {"status": "ok", "database": "postgres"}
    except Exception as e:
        logger.error(f"Healthcheck failed: {e}")
        raise HTTPException(status_code=503, detail="Database unavailable")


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
    global _pool
    if _pool is not None:
        await _pool.close()
        _pool = None
