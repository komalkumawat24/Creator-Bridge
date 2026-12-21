-- Sample seed data

-- Users
INSERT INTO users (email, display_name, role)
VALUES
    ('elena@glowlab.demo', 'Elena Vance', 'brand'),
    ('marcus@pixelcraft.demo', 'Marcus Lee', 'brand'),
    ('maya@creators.demo', 'Maya Patel', 'creator'),
    ('arjun@creators.demo', 'Arjun Rao', 'creator'),
    ('nina@creators.demo', 'Nina Kim', 'creator')
ON CONFLICT (email) DO NOTHING;

-- Brand profiles
INSERT INTO brand_profiles (user_id, company_name, industry, website_url, description)
VALUES
    (
        (SELECT id FROM users WHERE email = 'elena@glowlab.demo'),
        'GlowLab Skincare',
        'Beauty & Skincare',
        'https://glowlab.example.com',
        'Demo brand focused on simple, dermatologist-tested everyday skincare.'
    ),
    (
        (SELECT id FROM users WHERE email = 'marcus@pixelcraft.demo'),
        'PixelCraft Audio',
        'Consumer Tech',
        'https://pixelcraft.example.com',
        'Demo audio hardware brand making studio-grade mics for home creators.'
    )
ON CONFLICT (user_id) DO NOTHING;

-- Creator profiles
INSERT INTO creator_profiles (
    user_id, handle, platform, niche, follower_count, engagement_rate, bio, portfolio_url, location
)
VALUES
    (
        (SELECT id FROM users WHERE email = 'maya@creators.demo'),
        '@maya.creates',
        'instagram',
        'fitness',
        48500,
        4.80,
        'Short morning workout routines, recovery habits, and honest product reviews.',
        'https://portfolio.example.com/maya',
        'Bengaluru, IN'
    ),
    (
        (SELECT id FROM users WHERE email = 'arjun@creators.demo'),
        '@devwitharjun',
        'youtube',
        'tech',
        112000,
        5.35,
        'Desk setups, coding gear tests, and beginner-friendly tech breakdowns.',
        'https://portfolio.example.com/arjun',
        'Austin, US'
    ),
    (
        (SELECT id FROM users WHERE email = 'nina@creators.demo'),
        '@nina.styles',
        'tiktok',
        'beauty',
        76200,
        6.10,
        'Quick skincare layering tips and affordable routine swaps.',
        'https://portfolio.example.com/nina',
        'Toronto, CA'
    )
ON CONFLICT (user_id) DO NOTHING;

-- Campaigns
INSERT INTO campaigns (
    brand_profile_id, title, description, platform, niche,
    budget_cents, currency, collab_type, deliverables, image_url, deadline, status
)
SELECT
    bp.id, c.title, c.description, c.platform, c.niche,
    c.budget_cents, c.currency, c.collab_type, c.deliverables, c.image_url, c.deadline::DATE, c.status
FROM (
    VALUES
        (
            'elena@glowlab.demo',
            'Summer SPF Morning Routine Launch',
            'Show how our lightweight SPF 50 fits into a realistic 60-second morning routine.',
            'instagram',
            'beauty',
            650000,
            'INR',
            'hybrid',
            '1 Instagram Reel + 2 Story frames with link sticker',
            '/assets/spf-serum.jpg',
            '2027-02-15',
            'open'
        ),
        (
            'elena@glowlab.demo',
            'Post-Workout Barrier Cream Check-In',
            'Highlight calming skincare after intense outdoor runs or gym sessions.',
            'instagram',
            'fitness',
            450000,
            'INR',
            'barter',
            '1 Carousel post (5 slides) + 1 Story mention',
            '/assets/barrier-cream.jpg',
            '2027-02-28',
            'open'
        ),
        (
            'marcus@pixelcraft.demo',
            'USB-C Podcast Mic Honest Review',
            'Test sound quality straight out of the box in an untreated bedroom or home office.',
            'youtube',
            'tech',
            1200000,
            'INR',
            'paid',
            '1 dedicated 6-8 minute YouTube integration',
            '/assets/podcast-mic.jpg',
            '2027-03-10',
            'open'
        ),
        (
            'marcus@pixelcraft.demo',
            'Desk Setup Audio Upgrade Challenge',
            'Record a before-and-after clip comparing laptop audio with our clip-on wireless mic.',
            'tiktok',
            'tech',
            380000,
            'INR',
            'paid',
            '2 short-form TikTok videos (30-45 seconds each)',
            '/assets/wireless-mic.jpg',
            '2027-03-01',
            'open'
        ),
        (
            'elena@glowlab.demo',
            'Winter Hydration Kit Recap',
            'Completed seasonal campaign featuring our overnight hydrating mask.',
            'tiktok',
            'beauty',
            290000,
            'INR',
            'paid',
            '1 TikTok review video',
            '/assets/hydration-mask.jpg',
            '2026-12-01',
            'closed'
        )
) AS c(brand_email, title, description, platform, niche, budget_cents, currency, collab_type, deliverables, image_url, deadline, status)
JOIN users u ON u.email = c.brand_email
JOIN brand_profiles bp ON bp.user_id = u.id
WHERE NOT EXISTS (
    SELECT 1
    FROM campaigns existing
    WHERE existing.brand_profile_id = bp.id AND existing.title = c.title
);

-- Applications
INSERT INTO applications (
    campaign_id, creator_profile_id, pitch, proposed_rate_cents, status, brand_notes
)
SELECT
    camp.id, cp.id, a.pitch, a.proposed_rate_cents, a.status, a.brand_notes
FROM (
    VALUES
        (
            'Summer SPF Morning Routine Launch',
            '@nina.styles',
            'My audience loves quick morning skincare swaps—happy to film natural-light Reel + Stories.',
            600000,
            'shortlisted',
            'Strong engagement rate and clean natural-light video style.'
        ),
        (
            'Post-Workout Barrier Cream Check-In',
            '@maya.creates',
            'I do outdoor running content 4x/week and regularly get questions about post-sweat skincare.',
            420000,
            'pending',
            NULL
        ),
        (
            'USB-C Podcast Mic Honest Review',
            '@devwitharjun',
            'I can run side-by-side raw audio tests in my normal untreated desk setup.',
            1100000,
            'accepted',
            'Great fit for technical audience. Moving forward with brief.'
        ),
        (
            'Desk Setup Audio Upgrade Challenge',
            '@nina.styles',
            'Would love to test the mic while filming voiceover beauty tutorials.',
            350000,
            'rejected',
            'Looking for desk-setup focused channels for this wave.'
        )
) AS a(campaign_title, creator_handle, pitch, proposed_rate_cents, status, brand_notes)
JOIN campaigns camp ON camp.title = a.campaign_title
JOIN creator_profiles cp ON cp.handle = a.creator_handle
ON CONFLICT (campaign_id, creator_profile_id) DO NOTHING;
