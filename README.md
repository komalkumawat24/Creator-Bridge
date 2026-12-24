# CreatorBridge

Two-sided influencer marketing marketplace connecting **brands** and **creators** directly. Built with HTML, CSS, vanilla JavaScript, Flask, and PostgreSQL (Neon), deployed on Vercel.

**Live Demo:** https://creator-bridge-omega.vercel.app

![CreatorBridge Home](.github/images/home-preview.png)

## Features

- **Marketplace & Discovery:** Separate landing page (`/`) and filterable campaigns board (`/pages/campaigns.html`) with search, platform, collaboration type (Paid / Barter / Hybrid), niche, status, and sorting.
- **INR Pricing:** Amounts formatted in `en-IN` (e.g. `₹12,000`) and stored as integer paise using `Decimal`.
- **Two-Sided Dashboards:**
  - **Creators** browse and apply to open campaigns, track or withdraw applications under **My Applications**, and edit their profile and avatar.
  - **Brands** browse creators by tier (Nano / Micro / Mid-Tier / Macro), publish campaigns with image uploads, manage campaign status (draft/open/closed/delete), and review incoming pitches with notes.
- **Auth & Email Verification:** Separate login and signup flows, live handle availability check (`/api/auth/check-handle`), `scrypt` password hashing, `HttpOnly` session cookies, and 6-digit email OTP verification via Brevo (HMAC-SHA256 hashed, 15-minute expiry, 5-attempt limit, 60-second resend cooldown).
- **Image Uploads:** Client-side `<canvas>` resize/compression to JPEG/PNG/WebP data URLs with server-side validation (SVG blocked).

## Architecture

![CreatorBridge System Architecture](.github/images/architecture.jpg)

## Stack

- **Frontend:** HTML, CSS, JavaScript (`public/`)
- **Backend:** Python, Flask (`api/index.py`, `api/database.py`)
- **Database:** PostgreSQL on Neon (`psycopg` v3)
- **Email:** Brevo API (optional SMTP / Resend fallbacks)
- **Hosting:** Vercel (`vercel.json` rewrites `/api/*` → `/api/index`)

## API Endpoints

| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Public | Health and DB check |
| `GET` | `/api/auth/me` | Public | Current session user |
| `GET` | `/api/auth/check-handle` | Public | Handle format & availability check |
| `POST` | `/api/auth/signup` | Public | Create brand/creator account & send OTP |
| `POST` | `/api/auth/login` | Public | Log in |
| `POST` | `/api/auth/logout` | Session | Clear session |
| `POST` | `/api/auth/verify-email` | Session | Verify 6-digit OTP |
| `POST` | `/api/auth/resend-verification` | Session | Resend OTP (60s cooldown) |
| `GET` | `/api/campaigns` | Public | Search, filter, and sort campaigns |
| `GET` | `/api/campaigns/<id>` | Public | Campaign details |
| `POST` | `/api/campaigns` | Verified Brand | Create campaign |
| `PATCH` | `/api/campaigns/<id>` | Verified Owner | Update campaign |
| `DELETE` | `/api/campaigns/<id>` | Verified Owner | Delete campaign |
| `GET` | `/api/creators` | Public | Search & filter creators |
| `GET` | `/api/creators/<id>` | Public | Creator profile |
| `PATCH` | `/api/creators/<id>` | Verified Owner | Update profile & avatar |
| `GET` | `/api/applications` | Session | List user's own applications |
| `POST` | `/api/applications` | Verified Creator | Apply to an open campaign |
| `PATCH` | `/api/applications/<id>/status` | Owner | Update application status / notes |

## Structure

```text
api/
  index.py          # Flask app, routes, auth & OTP
  database.py       # PostgreSQL connection & query helpers
  schema.sql        # Database schema
  seed.sql          # Optional sample data
public/
  index.html        # Home page
  pages/            # Marketplace, brand, creator & auth pages
  css/styles.css    # Theme & responsive layout
  js/               # API client & page scripts
  assets/           # Campaign product images
vercel.json         # API rewrite configuration
requirements.txt    # Python dependencies
.env.example        # Environment variable template
```

## Local Setup

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
Copy-Item .env.example .env
```

Fill in `.env` with your Neon `DATABASE_URL`, a random `SESSION_SECRET_KEY`, and Brevo credentials (`BREVO_API_KEY`, `BREVO_SENDER_EMAIL`). Run `api/schema.sql` (and optionally `api/seed.sql`) against your database, then start the server:

```powershell
python api/index.py
```

App runs at `http://127.0.0.1:5000/`.

## Deployment (Vercel)

Import the repo on Vercel (Framework Preset: **Other**) and set these environment variables:

- `DATABASE_URL` — Neon pooled connection URL (`?sslmode=require`)
- `SESSION_SECRET_KEY` — random 64-char hex string
- `COOKIE_SECURE` — `true`
- `BREVO_API_KEY`
- `BREVO_SENDER_EMAIL`
- `BREVO_SENDER_NAME`
