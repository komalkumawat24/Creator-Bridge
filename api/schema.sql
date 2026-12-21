-- CreatorBridge PostgreSQL schema

-- Users
CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    email VARCHAR(255) UNIQUE NOT NULL,
    display_name VARCHAR(120) NOT NULL,
    role VARCHAR(20) NOT NULL CHECK (role IN ('brand', 'creator')),
    password_hash TEXT,
    email_verified BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Email verification codes (HMAC-SHA256 hashed 6-digit OTPs)
CREATE TABLE IF NOT EXISTS email_verification_codes (
    id SERIAL PRIMARY KEY,
    user_id INTEGER UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    code_hash TEXT NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    last_sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Creator profiles
CREATE TABLE IF NOT EXISTS creator_profiles (
    id SERIAL PRIMARY KEY,
    user_id INTEGER UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    handle VARCHAR(60) UNIQUE NOT NULL,
    platform VARCHAR(30) NOT NULL CHECK (
        platform IN ('instagram', 'youtube', 'tiktok', 'blog', 'other')
    ),
    niche VARCHAR(60) NOT NULL,
    follower_count INTEGER NOT NULL DEFAULT 0 CHECK (follower_count >= 0),
    engagement_rate NUMERIC(5, 2) CHECK (
        engagement_rate >= 0 AND engagement_rate <= 100
    ),
    bio TEXT,
    portfolio_url TEXT,
    avatar_url TEXT,
    location VARCHAR(100),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Brand profiles
CREATE TABLE IF NOT EXISTS brand_profiles (
    id SERIAL PRIMARY KEY,
    user_id INTEGER UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    company_name VARCHAR(120) NOT NULL,
    industry VARCHAR(80) NOT NULL,
    website_url TEXT,
    description TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Campaigns (budget stored in paise)
CREATE TABLE IF NOT EXISTS campaigns (
    id SERIAL PRIMARY KEY,
    brand_profile_id INTEGER NOT NULL REFERENCES brand_profiles(id) ON DELETE CASCADE,
    title VARCHAR(150) NOT NULL,
    description TEXT NOT NULL,
    platform VARCHAR(30) NOT NULL CHECK (
        platform IN ('instagram', 'youtube', 'tiktok', 'blog', 'other')
    ),
    niche VARCHAR(60) NOT NULL,
    budget_cents INTEGER NOT NULL CHECK (budget_cents > 0),
    currency CHAR(3) NOT NULL DEFAULT 'INR',
    collab_type VARCHAR(20) NOT NULL DEFAULT 'paid' CHECK (
        collab_type IN ('paid', 'barter', 'hybrid')
    ),
    deliverables TEXT NOT NULL,
    image_url TEXT,
    deadline DATE,
    status VARCHAR(20) NOT NULL DEFAULT 'open' CHECK (
        status IN ('draft', 'open', 'closed')
    ),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Applications
CREATE TABLE IF NOT EXISTS applications (
    id SERIAL PRIMARY KEY,
    campaign_id INTEGER NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
    creator_profile_id INTEGER NOT NULL REFERENCES creator_profiles(id) ON DELETE CASCADE,
    pitch TEXT NOT NULL,
    proposed_rate_cents INTEGER NOT NULL CHECK (proposed_rate_cents > 0),
    status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (
        status IN ('pending', 'shortlisted', 'accepted', 'rejected', 'withdrawn')
    ),
    brand_notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (campaign_id, creator_profile_id)
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_campaigns_brand_profile_id
    ON campaigns(brand_profile_id);

CREATE INDEX IF NOT EXISTS idx_campaigns_filters
    ON campaigns(status, platform, niche);

CREATE INDEX IF NOT EXISTS idx_applications_campaign_id
    ON applications(campaign_id);

CREATE INDEX IF NOT EXISTS idx_applications_creator_profile_id
    ON applications(creator_profile_id);

CREATE INDEX IF NOT EXISTS idx_email_verification_expires_at
    ON email_verification_codes(expires_at);
