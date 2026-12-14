-- AI Pulse PostgreSQL Schema (Supabase-compatible)
-- All tables live in public with RLS enabled and no anon/authenticated policies,
-- because all client traffic goes through the FastAPI backend (postgres role).

create table if not exists public.users (
    user_id text primary key,
    email text unique,
    name text not null,
    password text,
    picture text,
    google_sub text,
    apple_sub text unique,
    apple_refresh_token text,
    is_admin boolean not null default false,
    onboarding_completed boolean not null default false,
    onboarding jsonb,
    subscription jsonb not null default '{"status": "none"}'::jsonb,
    summary_count integer not null default 0,
    bonus_summaries integer not null default 0,
    reward_day text,
    reward_day_count integer not null default 0,
    created_at timestamptz not null default now()
);

create index if not exists idx_users_sub_status
    on public.users ((subscription->>'status'));

create table if not exists public.categories (
    slug text primary key,
    name text not null,
    icon text not null
);

create table if not exists public.news_sources (
    source_id text primary key,
    name text not null,
    url text not null,
    category text not null default 'general',
    active boolean not null default true,
    last_status text not null default 'pending',
    created_at timestamptz not null default now()
);

create index if not exists idx_news_sources_active
    on public.news_sources (active)
    where active = true;

create table if not exists public.articles (
    article_id text primary key,
    title text not null,
    summary text,
    content text,
    url text not null,
    source_name text not null,
    image_url text,
    category text not null,
    published_at timestamptz not null,
    featured boolean not null default false,
    ai_summary text,
    created_at timestamptz not null default now()
);

create index if not exists idx_articles_published_at
    on public.articles (published_at desc);

create index if not exists idx_articles_category_published_at
    on public.articles (category, published_at desc);

create index if not exists idx_articles_featured_published_at
    on public.articles (published_at desc)
    where featured = true;

create table if not exists public.bookmarks (
    user_id text not null references public.users(user_id) on delete cascade,
    article_id text not null references public.articles(article_id) on delete cascade,
    created_at timestamptz not null default now(),
    primary key (user_id, article_id)
);

create index if not exists idx_bookmarks_user_created
    on public.bookmarks (user_id, created_at desc);

create index if not exists idx_bookmarks_article_id
    on public.bookmarks (article_id);

create table if not exists public.notification_preferences (
    user_id text primary key references public.users(user_id) on delete cascade,
    alert_mode text not null default 'push',
    breaking_news boolean not null default true,
    daily_digest boolean not null default true,
    email_alerts boolean not null default false
);

create table if not exists public.digests (
    date text primary key,
    digest text not null,
    article_count integer not null,
    generated_at timestamptz not null default now()
);

create table if not exists public.subscriptions (
    purchase_token text primary key,
    user_id text not null references public.users(user_id) on delete cascade,
    product_id text not null,
    base_plan text,
    state text,
    expiry text,
    updated_at timestamptz not null default now()
);

create index if not exists idx_subscriptions_user_id
    on public.subscriptions (user_id);

create table if not exists public.admin_logs (
    id bigint generated always as identity primary key,
    source_name text not null,
    status text not null,
    message text not null,
    created_at timestamptz not null default now()
);

create index if not exists idx_admin_logs_created_at
    on public.admin_logs (created_at desc);

-- Lock down all tables from Supabase public Data API (anon/authenticated)
alter table public.users enable row level security;
alter table public.categories enable row level security;
alter table public.news_sources enable row level security;
alter table public.articles enable row level security;
alter table public.bookmarks enable row level security;
alter table public.notification_preferences enable row level security;
alter table public.digests enable row level security;
alter table public.subscriptions enable row level security;
alter table public.admin_logs enable row level security;
