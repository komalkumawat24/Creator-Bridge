"""CreatorBridge Flask API."""

import hashlib
import hmac
import html
import json
import os
import re
import secrets
import smtplib
import ssl
import urllib.error
import urllib.request
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal, InvalidOperation
from email.message import EmailMessage
from pathlib import Path
from urllib.parse import parse_qsl, urlencode, urlparse

import psycopg
from dotenv import load_dotenv
from flask import Flask, jsonify, request, session
from werkzeug.security import check_password_hash, generate_password_hash

PROJECT_ROOT = Path(__file__).resolve().parent.parent
load_dotenv(PROJECT_ROOT / ".env")

try:
    from api.database import (
        check_db_connection,
        execute_returning_one,
        fetch_all,
        fetch_one,
        get_connection,
    )
except ImportError:
    from database import (
        check_db_connection,
        execute_returning_one,
        fetch_all,
        fetch_one,
        get_connection,
    )

ALLOWED_PLATFORMS = {"instagram", "youtube", "tiktok", "blog", "other"}
ALLOWED_CAMPAIGN_STATUSES = {"draft", "open", "closed"}
ALLOWED_COLLAB_TYPES = {"paid", "barter", "hybrid"}
ALLOWED_CREATOR_TIERS = {"nano", "micro", "mid", "macro"}
CAMPAIGN_SORT_MAP = {
    "newest": "c.created_at DESC, c.id DESC",
    "budget_high": "c.budget_cents DESC, c.id DESC",
    "budget_low": "c.budget_cents ASC, c.id DESC",
    "deadline": "c.deadline ASC NULLS LAST, c.id DESC",
}
ALLOWED_ROLES = {"brand", "creator"}
ALLOWED_APPLICATION_STATUSES = {
    "pending",
    "shortlisted",
    "accepted",
    "rejected",
    "withdrawn",
}

BRAND_ALLOWED_TRANSITIONS = {
    "pending": {"shortlisted", "accepted", "rejected"},
    "shortlisted": {"accepted", "rejected"},
    "accepted": set(),
    "rejected": set(),
    "withdrawn": set(),
}
CREATOR_ALLOWED_TRANSITIONS = {
    "pending": {"withdrawn"},
    "shortlisted": {"withdrawn"},
    "accepted": set(),
    "rejected": set(),
    "withdrawn": set(),
}

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
HANDLE_RE = re.compile(r"^@[a-zA-Z0-9._-]{2,58}$")
INSTAGRAM_USERNAME_RE = re.compile(r"^[a-zA-Z0-9._]{1,30}$")
OTP_RE = re.compile(r"^\d{6}$")
OTP_EXPIRY_MINUTES = 15
OTP_MAX_ATTEMPTS = 5
OTP_RESEND_COOLDOWN_SECONDS = 60

PUBLIC_DIR = PROJECT_ROOT / "public"
app = Flask(__name__, static_folder=str(PUBLIC_DIR), static_url_path="")


class VercelRewritePathMiddleware:
    """Restore original `/api/...` PATH_INFO when Vercel rewrites to `/api/index`."""

    def __init__(self, wsgi_app):
        self.wsgi_app = wsgi_app

    def __call__(self, environ, start_response):
        raw_qs = environ.get("QUERY_STRING", "")
        if "__vercel_path=" in raw_qs:
            pairs = parse_qsl(raw_qs, keep_blank_values=True)
            rewritten_path = None
            filtered_pairs = []
            for key, value in pairs:
                if key == "__vercel_path" and rewritten_path is None:
                    rewritten_path = value
                else:
                    filtered_pairs.append((key, value))

            environ["QUERY_STRING"] = urlencode(filtered_pairs)
            current_path = environ.get("PATH_INFO", "")
            if rewritten_path is not None and current_path in {"/api/index", "/api/index.py"}:
                environ["PATH_INFO"] = "/api/" + rewritten_path.lstrip("/")

        return self.wsgi_app(environ, start_response)


app.wsgi_app = VercelRewritePathMiddleware(app.wsgi_app)

_env_secret = os.getenv("SESSION_SECRET_KEY", "").strip()
if os.getenv("VERCEL") and not _env_secret:
    raise RuntimeError("SESSION_SECRET_KEY environment variable must be set on Vercel.")
app.secret_key = _env_secret if _env_secret else secrets.token_hex(32)
app.config["SESSION_COOKIE_HTTPONLY"] = True
app.config["SESSION_COOKIE_SAMESITE"] = "Lax"
app.config["SESSION_COOKIE_SECURE"] = (
    os.getenv("COOKIE_SECURE", "true" if os.getenv("VERCEL") else "false").lower() == "true"
)


@app.after_request
def add_security_headers(response):
    """Attach baseline HTTP security headers to every response."""
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    return response


# Helpers


def serialize_campaign(row: dict) -> dict:
    """Convert date/datetime values to clean ISO strings for JSON responses."""
    campaign = dict(row)
    if campaign.get("deadline") is not None:
        campaign["deadline"] = campaign["deadline"].isoformat()
    for field in ("created_at", "updated_at"):
        if campaign.get(field) is not None:
            campaign[field] = campaign[field].isoformat()
    return campaign


def get_creator_tier(follower_count: int) -> str:
    """Classify a creator into standard influencer tiers (nano/micro/mid/macro)."""
    count = int(follower_count or 0)
    if count < 10_000:
        return "nano"
    if count < 100_000:
        return "micro"
    if count < 500_000:
        return "mid"
    return "macro"


def serialize_creator(row: dict) -> dict:
    """Normalize Decimal and datetime values for clean JSON responses."""
    creator = dict(row)
    if creator.get("engagement_rate") is not None:
        creator["engagement_rate"] = float(creator["engagement_rate"])
    creator["tier"] = get_creator_tier(creator.get("follower_count", 0))
    for field in ("created_at", "updated_at"):
        if creator.get(field) is not None:
            creator[field] = creator[field].isoformat()
    return creator


def serialize_application(row: dict) -> dict:
    """Normalize Decimal and datetime fields on joined application rows."""
    application = dict(row)
    if application.get("engagement_rate") is not None:
        application["engagement_rate"] = float(application["engagement_rate"])
    for field in ("created_at", "updated_at"):
        if application.get(field) is not None:
            application[field] = application[field].isoformat()
    return application


def is_valid_http_url(raw_url: str) -> bool:
    """Allow only absolute http:// or https:// URLs."""
    try:
        parsed = urlparse(raw_url)
        return parsed.scheme in {"http", "https"} and bool(parsed.netloc)
    except ValueError:
        return False


DATA_IMAGE_RE = re.compile(r"^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$")
MAX_IMAGE_DATA_URL_LEN = 700_000  # ~500 KB decoded image


def is_valid_image_url(raw_url: str) -> bool:
    """Allow http(s) URLs, /assets/ paths, or base64 raster data URLs (no SVG)."""
    if raw_url.startswith("/assets/") and ".." not in raw_url:
        return True
    if raw_url.startswith("data:image/"):
        return len(raw_url) <= MAX_IMAGE_DATA_URL_LEN and bool(DATA_IMAGE_RE.match(raw_url))
    return is_valid_http_url(raw_url)


def parse_positive_int(raw_value) -> int | None:
    """Parse a strictly positive integer while rejecting booleans."""
    if isinstance(raw_value, bool) or raw_value in (None, ""):
        return None
    try:
        value = int(raw_value)
        return value if value > 0 else None
    except (TypeError, ValueError):
        return None


def parse_inr_to_paise(raw_amount) -> int | None:
    """Convert a positive INR amount to integer paise."""
    if isinstance(raw_amount, bool) or raw_amount in (None, ""):
        return None
    try:
        amount = Decimal(str(raw_amount).strip())
    except InvalidOperation:
        return None
    if not amount.is_finite() or amount <= 0:
        return None
    if amount.as_tuple().exponent < -2:
        return None
    paise = int(amount * 100)
    return paise if paise > 0 else None


def load_public_user_by_id(user_id: int) -> dict | None:
    """Load safe user identity + linked profile ID (never includes password_hash)."""
    row = fetch_one(
        """
        SELECT
            u.id,
            u.email,
            u.display_name,
            u.role,
            u.email_verified,
            bp.id AS brand_profile_id,
            bp.company_name,
            cp.id AS creator_profile_id,
            cp.handle,
            cp.avatar_url
        FROM users u
        LEFT JOIN brand_profiles bp ON bp.user_id = u.id
        LEFT JOIN creator_profiles cp ON cp.user_id = u.id
        WHERE u.id = %s
        """,
        (user_id,),
    )
    return row


def get_current_user() -> dict | None:
    """Return the authenticated user from the signed session cookie, or None."""
    user_id = session.get("user_id")
    if not isinstance(user_id, int):
        return None
    user = load_public_user_by_id(user_id)
    if user is None:
        session.clear()
        return None
    return user


# Health


@app.get("/")
def serve_home():
    """Serve the static home page during local development."""
    return app.send_static_file("index.html")


@app.get("/api/health")
def health_check():
    """Verify that Flask is running and report PostgreSQL connectivity."""
    db_ok, db_state = check_db_connection()
    status_code = 200 if db_ok else 503
    return (
        jsonify(
            {
                "status": "ok" if db_ok else "degraded",
                "service": "creator-bridge-api",
                "database": db_state,
            }
        ),
        status_code,
    )


# Auth


@app.get("/api/auth/me")
def auth_me():
    """Return the currently logged-in user (or null if logged out)."""
    try:
        return jsonify({"user": get_current_user()}), 200
    except (psycopg.Error, RuntimeError):
        return jsonify({"error": "Database unavailable."}), 503


@app.get("/api/auth/check-handle")
def check_handle_availability():
    """Validate handle format and check case-insensitive availability in PostgreSQL."""
    raw_handle = request.args.get("handle", "")
    platform = request.args.get("platform", "instagram").strip().lower()
    if platform not in ALLOWED_PLATFORMS:
        platform = "other"

    normalized, error_msg = validate_handle(raw_handle, platform)
    if error_msg:
        return (
            jsonify(
                {
                    "handle": raw_handle.strip(),
                    "valid": False,
                    "available": False,
                    "reason": error_msg,
                }
            ),
            200,
        )

    try:
        existing = fetch_one(
            "SELECT 1 AS found FROM creator_profiles WHERE LOWER(handle) = LOWER(%s) LIMIT 1",
            (normalized,),
        )
        available = existing is None
        return (
            jsonify(
                {
                    "handle": normalized,
                    "valid": True,
                    "available": available,
                    "reason": (
                        "Available on CreatorBridge"
                        if available
                        else "That handle is already taken on CreatorBridge."
                    ),
                }
            ),
            200,
        )
    except (psycopg.Error, RuntimeError):
        return jsonify({"error": "Could not check handle availability right now."}), 503


def validate_handle(raw_handle: str, platform: str) -> tuple[str | None, str | None]:
    """Validate handle format (with official Instagram rules when platform='instagram')."""
    handle = str(raw_handle or "").strip()
    if handle and not handle.startswith("@"):
        handle = f"@{handle}"

    if not handle or handle == "@":
        return None, "Handle is required."

    username = handle[1:]
    if platform == "instagram":
        if not INSTAGRAM_USERNAME_RE.match(username):
            return (
                None,
                "Instagram usernames use 1–30 letters, numbers, dots (.), or underscores (_).",
            )
        if ".." in username:
            return None, "Instagram usernames cannot contain consecutive dots (..)."
        if username.endswith("."):
            return None, "Instagram usernames cannot end with a dot (.)."
        return handle, None

    if not HANDLE_RE.match(handle):
        return (
            None,
            "Handle must be 2–58 letters, numbers, dots, underscores, or hyphens.",
        )
    return handle, None


def validate_signup(payload: dict) -> tuple[dict, dict]:
    """Validate POST /api/auth/signup payload and return (cleaned, errors)."""
    cleaned = {}
    errors = {}

    display_name = str(payload.get("display_name") or "").strip()
    if len(display_name) < 2:
        errors["display_name"] = "Name must be at least 2 characters."
    elif len(display_name) > 120:
        errors["display_name"] = "Name must be 120 characters or fewer."
    else:
        cleaned["display_name"] = display_name

    email = str(payload.get("email") or "").strip().lower()
    if not email or len(email) > 255 or not EMAIL_RE.match(email):
        errors["email"] = "Enter a valid email address."
    else:
        cleaned["email"] = email

    password = str(payload.get("password") or "")
    if len(password) < 8:
        errors["password"] = "Password must be at least 8 characters."
    elif len(password) > 128:
        errors["password"] = "Password must be 128 characters or fewer."
    else:
        cleaned["password"] = password

    role = str(payload.get("role") or "").strip().lower()
    if role not in ALLOWED_ROLES:
        errors["role"] = "Choose either 'brand' or 'creator'."
    else:
        cleaned["role"] = role

    if role == "brand":
        company_name = str(payload.get("company_name") or "").strip()
        if len(company_name) < 2:
            errors["company_name"] = "Company name must be at least 2 characters."
        elif len(company_name) > 120:
            errors["company_name"] = "Company name must be 120 characters or fewer."
        else:
            cleaned["company_name"] = company_name

        industry = str(payload.get("industry") or "").strip()
        if not industry:
            errors["industry"] = "Industry is required."
        elif len(industry) > 80:
            errors["industry"] = "Industry must be 80 characters or fewer."
        else:
            cleaned["industry"] = industry

    elif role == "creator":
        platform = str(payload.get("platform") or "").strip().lower()
        if platform not in ALLOWED_PLATFORMS:
            errors["platform"] = "Choose a valid platform."
        else:
            cleaned["platform"] = platform

        normalized_handle, handle_error = validate_handle(
            payload.get("handle") or "", platform if platform in ALLOWED_PLATFORMS else "other"
        )
        if handle_error:
            errors["handle"] = handle_error
        else:
            cleaned["handle"] = normalized_handle

        niche = str(payload.get("niche") or "").strip()
        if not niche:
            errors["niche"] = "Niche is required."
        elif len(niche) > 60:
            errors["niche"] = "Niche must be 60 characters or fewer."
        else:
            cleaned["niche"] = niche

    return cleaned, errors


@app.post("/api/auth/signup")
def signup():
    """Create a new user + role profile atomically in one DB transaction."""
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return jsonify({"error": "Request body must be valid JSON."}), 400

    cleaned, errors = validate_signup(payload)
    if errors:
        return jsonify({"error": "Please fix the highlighted fields.", "details": errors}), 400

    password_hash = generate_password_hash(cleaned["password"])

    try:
        # Create user and profile atomically.
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO users (email, display_name, role, password_hash)
                    VALUES (%s, %s, %s, %s)
                    RETURNING id
                    """,
                    (
                        cleaned["email"],
                        cleaned["display_name"],
                        cleaned["role"],
                        password_hash,
                    ),
                )
                user_row = cur.fetchone()
                user_id = user_row["id"]

                if cleaned["role"] == "brand":
                    cur.execute(
                        """
                        INSERT INTO brand_profiles (user_id, company_name, industry)
                        VALUES (%s, %s, %s)
                        """,
                        (user_id, cleaned["company_name"], cleaned["industry"]),
                    )
                else:
                    cur.execute(
                        """
                        INSERT INTO creator_profiles (user_id, handle, platform, niche)
                        VALUES (%s, %s, %s, %s)
                        """,
                        (user_id, cleaned["handle"], cleaned["platform"], cleaned["niche"]),
                    )
            conn.commit()

        session.clear()
        session["user_id"] = user_id
        delivery = "failed"
        try:
            delivery = issue_verification_code(user_id, cleaned["email"], cleaned["display_name"])
        except Exception:
            delivery = "failed"

        user = load_public_user_by_id(user_id)
        return jsonify({"user": user, "verification_delivery": delivery}), 201
    except psycopg.errors.UniqueViolation as exc:
        constraint = getattr(exc.diag, "constraint_name", "") or ""
        if "handle" in constraint:
            return (
                jsonify(
                    {
                        "error": "That creator handle is already taken.",
                        "details": {"handle": "Choose a different handle."},
                    }
                ),
                409,
            )
        return (
            jsonify(
                {
                    "error": "An account with that email already exists.",
                    "details": {"email": "Email is already registered."},
                }
            ),
            409,
        )
    except (psycopg.Error, RuntimeError):
        return jsonify({"error": "Could not create account right now."}), 503


@app.post("/api/auth/login")
def login():
    """Authenticate an existing user with email + password."""
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return jsonify({"error": "Request body must be valid JSON."}), 400

    email = str(payload.get("email") or "").strip().lower()
    password = str(payload.get("password") or "")
    if not email or not password:
        return jsonify({"error": "Email and password are required."}), 400

    try:
        user_row = fetch_one(
            """
            SELECT id, password_hash
            FROM users
            WHERE LOWER(email) = LOWER(%s)
            """,
            (email,),
        )
        if (
            user_row is None
            or not user_row.get("password_hash")
            or not check_password_hash(user_row["password_hash"], password)
        ):
            return jsonify({"error": "Invalid email or password."}), 401

        session.clear()
        session["user_id"] = user_row["id"]
        user = load_public_user_by_id(user_row["id"])
        return jsonify({"user": user}), 200
    except (psycopg.Error, RuntimeError):
        return jsonify({"error": "Could not log in right now."}), 503


@app.post("/api/auth/logout")
def logout():
    """Clear the current user's session cookie."""
    session.clear()
    return jsonify({"ok": True}), 200


# Email verification


def hash_otp(user_id: int, code: str) -> str:
    """Hash a 6-digit OTP using HMAC-SHA256 so plaintext codes never hit the DB."""
    key = str(app.secret_key).encode("utf-8")
    message = f"{user_id}:{code}".encode("utf-8")
    return hmac.new(key, message, hashlib.sha256).hexdigest()


def require_verified_email(user: dict):
    """Return a 403 JSON response if the user has not verified their email."""
    if not user.get("email_verified"):
        return (
            jsonify(
                {
                    "error": "Please verify your email address before continuing.",
                    "details": {"verification_required": True},
                }
            ),
            403,
        )
    return None


def send_verification_email(to_email: str, display_name: str, code: str) -> str:
    """Send a 6-digit verification email."""
    safe_name = html.escape(display_name)
    subject = f"{code} is your CreatorBridge verification code"
    text_body = (
        f"Hi {display_name},\n\n"
        f"Your CreatorBridge verification code is: {code}\n\n"
        f"This code expires in {OTP_EXPIRY_MINUTES} minutes. "
        f"If you didn't request this, you can ignore this email.\n"
    )
    html_body = (
        f"<div style='font-family:system-ui,sans-serif;max-width:480px;margin:0 auto;padding:24px;'>"
        f"<h2 style='margin:0 0 12px;color:#111827;'>Verify your CreatorBridge email</h2>"
        f"<p style='color:#4b5563;'>Hi {safe_name}, enter this 6-digit code to verify your account:</p>"
        f"<div style='font-size:32px;font-weight:700;letter-spacing:8px;padding:16px 20px;"
        f"background:#f3f4f6;border-radius:10px;text-align:center;color:#111827;margin:20px 0;'>"
        f"{code}</div>"
        f"<p style='color:#6b7280;font-size:13px;'>This code expires in {OTP_EXPIRY_MINUTES} minutes. "
        f"If you didn't request this, you can safely ignore this email.</p></div>"
    )

    # Brevo API
    brevo_key = os.getenv("BREVO_API_KEY", "").strip()
    brevo_sender = os.getenv("BREVO_SENDER_EMAIL", "").strip()
    if (
        brevo_key
        and brevo_sender
        and brevo_key != "xkeysib-your-brevo-api-key"
        and brevo_sender != "your.verified.sender@gmail.com"
    ):
        sender_name = os.getenv("BREVO_SENDER_NAME", "CreatorBridge").strip() or "CreatorBridge"
        body = json.dumps(
            {
                "sender": {"name": sender_name, "email": brevo_sender},
                "to": [{"email": to_email, "name": display_name}],
                "subject": subject,
                "htmlContent": html_body,
                "textContent": text_body,
            }
        ).encode("utf-8")

        req = urllib.request.Request(
            "https://api.brevo.com/v3/smtp/email",
            data=body,
            method="POST",
            headers={
                "api-key": brevo_key,
                "Content-Type": "application/json",
                "Accept": "application/json",
                "User-Agent": "CreatorBridge/1.0",
            },
        )
        try:
            with urllib.request.urlopen(req, timeout=12) as resp:
                if 200 <= resp.status < 300:
                    return "email_sent"
                raise RuntimeError(f"Email provider returned HTTP {resp.status}.")
        except urllib.error.HTTPError as exc:
            detail = f"HTTP {exc.code}"
            try:
                err_payload = json.loads(exc.read().decode("utf-8"))
                if isinstance(err_payload, dict) and err_payload.get("message"):
                    detail = str(err_payload["message"])
            except Exception:
                pass
            raise RuntimeError(f"Email provider error: {detail}") from exc

    # SMTP fallback
    smtp_user = os.getenv("SMTP_USER", "").strip()
    smtp_password = os.getenv("SMTP_APP_PASSWORD", "").replace(" ", "").strip()
    if (
        smtp_user
        and smtp_password
        and smtp_user != "your.email@gmail.com"
        and smtp_password != "your-16-char-google-app-password"
    ):
        smtp_host = os.getenv("SMTP_HOST", "smtp.gmail.com").strip() or "smtp.gmail.com"
        smtp_port = int(os.getenv("SMTP_PORT", "465").strip() or "465")

        msg = EmailMessage()
        msg["Subject"] = subject
        msg["From"] = f"CreatorBridge <{smtp_user}>"
        msg["To"] = to_email
        msg.set_content(text_body)
        msg.add_alternative(html_body, subtype="html")

        try:
            context = ssl.create_default_context()
            if smtp_port == 465:
                with smtplib.SMTP_SSL(smtp_host, smtp_port, context=context, timeout=15) as server:
                    server.login(smtp_user, smtp_password)
                    server.send_message(msg)
            else:
                with smtplib.SMTP(smtp_host, smtp_port, timeout=15) as server:
                    server.starttls(context=context)
                    server.login(smtp_user, smtp_password)
                    server.send_message(msg)
            return "email_sent"
        except smtplib.SMTPAuthenticationError as exc:
            raise RuntimeError("Email provider rejected SMTP login. Check SMTP_USER and App Password.") from exc
        except (smtplib.SMTPException, OSError) as exc:
            raise RuntimeError(f"Email provider SMTP error: {type(exc).__name__}.") from exc

    # Resend fallback
    api_key = os.getenv("RESEND_API_KEY", "").strip()
    if api_key and api_key != "re_your_api_key_here":
        email_from = os.getenv("EMAIL_FROM", "CreatorBridge <onboarding@resend.dev>").strip()
        body = json.dumps(
            {
                "from": email_from,
                "to": [to_email],
                "subject": subject,
                "html": html_body,
            }
        ).encode("utf-8")

        req = urllib.request.Request(
            "https://api.resend.com/emails",
            data=body,
            method="POST",
            headers={
                "Authorization": f"Bearer {api_key}",
                "Content-Type": "application/json",
                "User-Agent": "CreatorBridge/1.0",
            },
        )
        try:
            with urllib.request.urlopen(req, timeout=10) as resp:
                if 200 <= resp.status < 300:
                    return "email_sent"
                raise RuntimeError(f"Email provider returned HTTP {resp.status}.")
        except urllib.error.HTTPError as exc:
            detail = f"HTTP {exc.code}"
            try:
                err_payload = json.loads(exc.read().decode("utf-8"))
                if isinstance(err_payload, dict) and err_payload.get("message"):
                    detail = str(err_payload["message"])
            except Exception:
                pass
            raise RuntimeError(f"Email provider error: {detail}") from exc

    if os.getenv("VERCEL"):
        raise RuntimeError("Email provider credentials are not configured.")

    print(f"\n[DEV EMAIL] Verification code for {to_email}: {code} (expires in {OTP_EXPIRY_MINUTES}m)\n")
    return "console_dev"


def issue_verification_code(user_id: int, email: str, display_name: str) -> str:
    """Generate, hash, store (upsert), and send a fresh 6-digit verification OTP."""
    code = f"{secrets.randbelow(1_000_000):06d}"
    code_hash = hash_otp(user_id, code)
    expires_at = datetime.now(timezone.utc) + timedelta(minutes=OTP_EXPIRY_MINUTES)

    execute_returning_one(
        """
        INSERT INTO email_verification_codes (user_id, code_hash, expires_at, attempts, last_sent_at)
        VALUES (%s, %s, %s, 0, NOW())
        ON CONFLICT (user_id) DO UPDATE SET
            code_hash = EXCLUDED.code_hash,
            expires_at = EXCLUDED.expires_at,
            attempts = 0,
            last_sent_at = NOW()
        RETURNING id
        """,
        (user_id, code_hash, expires_at),
    )
    return send_verification_email(email, display_name, code)


@app.post("/api/auth/verify-email")
def verify_email():
    """Verify the logged-in user's email using their 6-digit OTP code."""
    try:
        current_user = get_current_user()
    except (psycopg.Error, RuntimeError):
        return jsonify({"error": "Database unavailable."}), 503

    if current_user is None:
        return jsonify({"error": "Please log in first."}), 401
    if current_user.get("email_verified"):
        return jsonify({"user": current_user, "message": "Email already verified."}), 200

    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return jsonify({"error": "Request body must be valid JSON."}), 400

    code = str(payload.get("code") or "").strip()
    if not OTP_RE.match(code):
        return jsonify({"error": "Enter the 6-digit numeric verification code."}), 400

    try:
        record = fetch_one(
            """
            SELECT id, code_hash, expires_at, attempts
            FROM email_verification_codes
            WHERE user_id = %s
            """,
            (current_user["id"],),
        )
        if record is None:
            return jsonify({"error": "No active verification code found. Click Resend Code."}), 400

        if record["attempts"] >= OTP_MAX_ATTEMPTS:
            return (
                jsonify({"error": "Too many incorrect attempts. Click Resend Code for a new OTP."}),
                429,
            )

        if datetime.now(timezone.utc) > record["expires_at"]:
            return jsonify({"error": "That code has expired. Click Resend Code for a new one."}), 400

        expected_hash = hash_otp(current_user["id"], code)
        if not hmac.compare_digest(record["code_hash"], expected_hash):
            execute_returning_one(
                """
                UPDATE email_verification_codes
                SET attempts = attempts + 1
                WHERE user_id = %s
                RETURNING attempts
                """,
                (current_user["id"],),
            )
            remaining = max(0, OTP_MAX_ATTEMPTS - (record["attempts"] + 1))
            return (
                jsonify({"error": f"Incorrect code. {remaining} attempt(s) remaining."}),
                400,
            )

        # Mark verified and consume the OTP atomically so it can never be reused.
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    "UPDATE users SET email_verified = TRUE, updated_at = NOW() WHERE id = %s",
                    (current_user["id"],),
                )
                cur.execute(
                    "DELETE FROM email_verification_codes WHERE user_id = %s",
                    (current_user["id"],),
                )
            conn.commit()

        updated_user = load_public_user_by_id(current_user["id"])
        return jsonify({"user": updated_user, "message": "Email verified successfully!"}), 200
    except (psycopg.Error, RuntimeError):
        return jsonify({"error": "Could not verify email right now."}), 503


@app.post("/api/auth/resend-verification")
def resend_verification():
    """Issue and email a fresh 6-digit OTP with a 60-second rate-limit cooldown."""
    try:
        current_user = get_current_user()
    except (psycopg.Error, RuntimeError):
        return jsonify({"error": "Database unavailable."}), 503

    if current_user is None:
        return jsonify({"error": "Please log in first."}), 401
    if current_user.get("email_verified"):
        return jsonify({"user": current_user, "message": "Email already verified."}), 200

    try:
        existing = fetch_one(
            "SELECT last_sent_at FROM email_verification_codes WHERE user_id = %s",
            (current_user["id"],),
        )
        if existing is not None:
            elapsed = (datetime.now(timezone.utc) - existing["last_sent_at"]).total_seconds()
            if elapsed < OTP_RESEND_COOLDOWN_SECONDS:
                wait_seconds = int(OTP_RESEND_COOLDOWN_SECONDS - elapsed) + 1
                return (
                    jsonify(
                        {
                            "error": f"Please wait {wait_seconds}s before requesting another code.",
                            "details": {"retry_after_seconds": wait_seconds},
                        }
                    ),
                    429,
                )

        delivery = issue_verification_code(
            current_user["id"], current_user["email"], current_user["display_name"]
        )
        msg = (
            "New code generated — check your Flask terminal (dev mode)."
            if delivery == "console_dev"
            else "A fresh 6-digit code has been sent to your email."
        )
        return jsonify({"ok": True, "delivery": delivery, "message": msg}), 200
    except (psycopg.Error, RuntimeError) as exc:
        err_msg = str(exc) if "Email provider" in str(exc) or "RESEND_API_KEY" in str(exc) else "Could not send verification code right now."
        return jsonify({"error": err_msg}), 503


# Campaigns


@app.get("/api/campaigns")
def list_campaigns():
    """List campaigns with optional safe filters, search, and sorting."""
    platform = request.args.get("platform", "").strip().lower()
    niche = request.args.get("niche", "").strip()
    status = request.args.get("status", "open").strip().lower()
    collab_type = request.args.get("collab_type", "").strip().lower()
    search_q = request.args.get("q", "").strip()
    sort_key = request.args.get("sort", "newest").strip().lower()
    raw_brand_id = request.args.get("brand_profile_id", "").strip()

    if platform and platform not in ALLOWED_PLATFORMS:
        return (
            jsonify(
                {
                    "error": "Invalid platform filter.",
                    "details": {"allowed_platforms": sorted(ALLOWED_PLATFORMS)},
                }
            ),
            400,
        )

    if collab_type and collab_type not in ALLOWED_COLLAB_TYPES:
        return (
            jsonify(
                {
                    "error": "Invalid collab_type filter.",
                    "details": {"allowed_collab_types": sorted(ALLOWED_COLLAB_TYPES)},
                }
            ),
            400,
        )

    if status and status != "all" and status not in ALLOWED_CAMPAIGN_STATUSES:
        return (
            jsonify(
                {
                    "error": "Invalid status filter.",
                    "details": {"allowed_statuses": sorted(ALLOWED_CAMPAIGN_STATUSES) + ["all"]},
                }
            ),
            400,
        )

    if sort_key not in CAMPAIGN_SORT_MAP:
        return (
            jsonify(
                {
                    "error": "Invalid sort option.",
                    "details": {"allowed_sorts": sorted(CAMPAIGN_SORT_MAP.keys())},
                }
            ),
            400,
        )

    brand_profile_id = None
    if raw_brand_id:
        if not raw_brand_id.isdigit() or int(raw_brand_id) <= 0:
            return jsonify({"error": "Invalid brand_profile_id filter."}), 400
        brand_profile_id = int(raw_brand_id)

    conditions = []
    params = []

    if status and status != "all":
        conditions.append("c.status = %s")
        params.append(status)

    if platform:
        conditions.append("c.platform = %s")
        params.append(platform)

    if collab_type:
        conditions.append("c.collab_type = %s")
        params.append(collab_type)

    if niche:
        conditions.append("LOWER(c.niche) = LOWER(%s)")
        params.append(niche)

    if search_q:
        like_pattern = f"%{search_q}%"
        conditions.append(
            "(c.title ILIKE %s OR c.description ILIKE %s OR c.niche ILIKE %s OR bp.company_name ILIKE %s)"
        )
        params.extend([like_pattern, like_pattern, like_pattern, like_pattern])

    if brand_profile_id is not None:
        conditions.append("c.brand_profile_id = %s")
        params.append(brand_profile_id)

    where_sql = f"WHERE {' AND '.join(conditions)}" if conditions else ""
    order_sql = CAMPAIGN_SORT_MAP[sort_key]

    query = f"""
        SELECT
            c.id,
            c.brand_profile_id,
            bp.company_name,
            bp.industry,
            u.email_verified AS brand_email_verified,
            (RIGHT(LOWER(u.email), 5) = '.demo') AS is_demo,
            c.title,
            c.description,
            c.platform,
            c.niche,
            c.budget_cents,
            c.currency,
            c.collab_type,
            c.deliverables,
            c.image_url,
            c.deadline,
            c.status,
            c.created_at,
            c.updated_at,
            COUNT(a.id)::INTEGER AS application_count
        FROM campaigns c
        JOIN brand_profiles bp ON bp.id = c.brand_profile_id
        JOIN users u ON u.id = bp.user_id
        LEFT JOIN applications a ON a.campaign_id = c.id
        {where_sql}
        GROUP BY c.id, bp.id, u.id
        ORDER BY {order_sql}
    """

    try:
        rows = fetch_all(query, tuple(params) if params else None)
        campaigns = [serialize_campaign(row) for row in rows]
        return (
            jsonify(
                {
                    "campaigns": campaigns,
                    "count": len(campaigns),
                    "filters": {
                        "status": status or "all",
                        "platform": platform or None,
                        "collab_type": collab_type or None,
                        "niche": niche or None,
                        "q": search_q or None,
                        "sort": sort_key,
                    },
                }
            ),
            200,
        )
    except (psycopg.Error, RuntimeError):
        return jsonify({"error": "Could not load campaigns right now."}), 503


@app.get("/api/campaigns/<int:campaign_id>")
def get_campaign(campaign_id: int):
    """Return full details for a single campaign, or 404 if not found."""
    query = """
        SELECT
            c.id,
            c.brand_profile_id,
            bp.company_name,
            bp.industry,
            bp.website_url,
            bp.description AS brand_description,
            u.email_verified AS brand_email_verified,
            (RIGHT(LOWER(u.email), 5) = '.demo') AS is_demo,
            c.title,
            c.description,
            c.platform,
            c.niche,
            c.budget_cents,
            c.currency,
            c.collab_type,
            c.deliverables,
            c.image_url,
            c.deadline,
            c.status,
            c.created_at,
            c.updated_at,
            COUNT(a.id)::INTEGER AS application_count
        FROM campaigns c
        JOIN brand_profiles bp ON bp.id = c.brand_profile_id
        JOIN users u ON u.id = bp.user_id
        LEFT JOIN applications a ON a.campaign_id = c.id
        WHERE c.id = %s
        GROUP BY c.id, bp.id, u.id
    """

    try:
        row = fetch_one(query, (campaign_id,))
        if row is None:
            return jsonify({"error": "Campaign not found."}), 404
        return jsonify({"campaign": serialize_campaign(row)}), 200
    except (psycopg.Error, RuntimeError):
        return jsonify({"error": "Could not load campaign details right now."}), 503


def validate_new_campaign(payload: dict) -> tuple[dict, dict]:
    """Validate POST /api/campaigns payload and return (cleaned, errors)."""
    cleaned = {}
    errors = {}

    title = str(payload.get("title") or "").strip()
    if len(title) < 5:
        errors["title"] = "Title must be at least 5 characters."
    elif len(title) > 150:
        errors["title"] = "Title must be 150 characters or fewer."
    else:
        cleaned["title"] = title

    description = str(payload.get("description") or "").strip()
    if len(description) < 15:
        errors["description"] = "Description must be at least 15 characters."
    elif len(description) > 2000:
        errors["description"] = "Description must be 2000 characters or fewer."
    else:
        cleaned["description"] = description

    platform = str(payload.get("platform") or "").strip().lower()
    if platform not in ALLOWED_PLATFORMS:
        errors["platform"] = "Choose a valid platform."
    else:
        cleaned["platform"] = platform

    niche = str(payload.get("niche") or "").strip()
    if not niche:
        errors["niche"] = "Niche is required."
    elif len(niche) > 60:
        errors["niche"] = "Niche must be 60 characters or fewer."
    else:
        cleaned["niche"] = niche

    raw_budget = payload.get("budget_inr", payload.get("budget_usd"))
    budget_cents = parse_inr_to_paise(raw_budget)
    if budget_cents is None:
        errors["budget_inr"] = "Enter a positive budget in INR (max 2 decimal places)."
    else:
        cleaned["budget_cents"] = budget_cents

    deliverables = str(payload.get("deliverables") or "").strip()
    if len(deliverables) < 3:
        errors["deliverables"] = "Describe deliverables (at least 3 characters)."
    elif len(deliverables) > 500:
        errors["deliverables"] = "Deliverables must be 500 characters or fewer."
    else:
        cleaned["deliverables"] = deliverables

    raw_image_url = str(payload.get("image_url") or "").strip()
    if raw_image_url and not is_valid_image_url(raw_image_url):
        errors["image_url"] = "Use a valid http:// or https:// image URL (or /assets/... path)."
    else:
        cleaned["image_url"] = raw_image_url or None

    raw_deadline = str(payload.get("deadline") or "").strip()
    if not raw_deadline:
        cleaned["deadline"] = None
    else:
        try:
            cleaned["deadline"] = date.fromisoformat(raw_deadline)
        except ValueError:
            errors["deadline"] = "Use a valid date (YYYY-MM-DD)."

    collab_type = str(payload.get("collab_type") or "paid").strip().lower()
    if collab_type not in ALLOWED_COLLAB_TYPES:
        errors["collab_type"] = "Choose paid, barter, or hybrid."
    else:
        cleaned["collab_type"] = collab_type

    status = str(payload.get("status") or "open").strip().lower()
    if status not in {"open", "draft"}:
        errors["status"] = "New campaigns must be 'open' or 'draft'."
    else:
        cleaned["status"] = status

    return cleaned, errors


@app.post("/api/campaigns")
def create_campaign():
    """Create a campaign owned by the logged-in brand account."""
    try:
        current_user = get_current_user()
    except (psycopg.Error, RuntimeError):
        return jsonify({"error": "Database unavailable."}), 503

    if current_user is None:
        return jsonify({"error": "Please log in to create a campaign."}), 401
    if current_user["role"] != "brand" or not current_user.get("brand_profile_id"):
        return jsonify({"error": "Only brand accounts can create campaigns."}), 403
    unverified = require_verified_email(current_user)
    if unverified is not None:
        return unverified

    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return jsonify({"error": "Request body must be valid JSON."}), 400

    cleaned, errors = validate_new_campaign(payload)
    if errors:
        return jsonify({"error": "Please fix the highlighted fields.", "details": errors}), 400

    try:
        created = execute_returning_one(
            """
            INSERT INTO campaigns (
                brand_profile_id, title, description, platform, niche,
                budget_cents, currency, collab_type, deliverables, image_url, deadline, status
            )
            VALUES (%s, %s, %s, %s, %s, %s, 'INR', %s, %s, %s, %s, %s)
            RETURNING id
            """,
            (
                current_user["brand_profile_id"],
                cleaned["title"],
                cleaned["description"],
                cleaned["platform"],
                cleaned["niche"],
                cleaned["budget_cents"],
                cleaned["collab_type"],
                cleaned["deliverables"],
                cleaned["image_url"],
                cleaned["deadline"],
                cleaned["status"],
            ),
        )
        response, _status = get_campaign(created["id"])
        return response, 201
    except (psycopg.Error, RuntimeError):
        return jsonify({"error": "Could not create campaign right now."}), 503


@app.patch("/api/campaigns/<int:campaign_id>")
def update_campaign(campaign_id: int):
    """Update status or details for a campaign owned by the logged-in brand."""
    try:
        current_user = get_current_user()
    except (psycopg.Error, RuntimeError):
        return jsonify({"error": "Database unavailable."}), 503

    if current_user is None:
        return jsonify({"error": "Please log in to update campaigns."}), 401
    if current_user["role"] != "brand" or not current_user.get("brand_profile_id"):
        return jsonify({"error": "Only brand accounts can update campaigns."}), 403
    unverified = require_verified_email(current_user)
    if unverified is not None:
        return unverified

    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return jsonify({"error": "Request body must be valid JSON."}), 400

    cleaned = {}
    errors = {}

    if "status" in payload:
        status = str(payload.get("status") or "").strip().lower()
        if status not in ALLOWED_CAMPAIGN_STATUSES:
            errors["status"] = "Status must be 'draft', 'open', or 'closed'."
        else:
            cleaned["status"] = status

    if "collab_type" in payload:
        collab_type = str(payload.get("collab_type") or "").strip().lower()
        if collab_type not in ALLOWED_COLLAB_TYPES:
            errors["collab_type"] = "Choose paid, barter, or hybrid."
        else:
            cleaned["collab_type"] = collab_type

    if "title" in payload:
        title = str(payload.get("title") or "").strip()
        if len(title) < 5 or len(title) > 150:
            errors["title"] = "Title must be between 5 and 150 characters."
        else:
            cleaned["title"] = title

    if "budget_inr" in payload:
        budget_cents = parse_inr_to_paise(payload.get("budget_inr"))
        if budget_cents is None:
            errors["budget_inr"] = "Enter a positive budget in INR (max 2 decimal places)."
        else:
            cleaned["budget_cents"] = budget_cents

    if errors:
        return jsonify({"error": "Please fix the highlighted fields.", "details": errors}), 400
    if not cleaned:
        return jsonify({"error": "No editable fields provided."}), 400

    try:
        existing = fetch_one(
            "SELECT id, brand_profile_id FROM campaigns WHERE id = %s",
            (campaign_id,),
        )
        if existing is None:
            return jsonify({"error": "Campaign not found."}), 404
        if existing["brand_profile_id"] != current_user["brand_profile_id"]:
            return jsonify({"error": "You can only update your own campaigns."}), 403

        set_clauses = [f"{col} = %s" for col in cleaned] + ["updated_at = NOW()"]
        params = list(cleaned.values()) + [campaign_id]
        execute_returning_one(
            f"UPDATE campaigns SET {', '.join(set_clauses)} WHERE id = %s RETURNING id",
            tuple(params),
        )
        return get_campaign(campaign_id)
    except (psycopg.Error, RuntimeError):
        return jsonify({"error": "Could not update campaign right now."}), 503


@app.delete("/api/campaigns/<int:campaign_id>")
def delete_campaign(campaign_id: int):
    """Delete a campaign owned by the logged-in brand."""
    try:
        current_user = get_current_user()
    except (psycopg.Error, RuntimeError):
        return jsonify({"error": "Database unavailable."}), 503

    if current_user is None:
        return jsonify({"error": "Please log in to delete campaigns."}), 401
    if current_user["role"] != "brand" or not current_user.get("brand_profile_id"):
        return jsonify({"error": "Only brand accounts can delete campaigns."}), 403
    unverified = require_verified_email(current_user)
    if unverified is not None:
        return unverified

    try:
        existing = fetch_one(
            "SELECT id, brand_profile_id FROM campaigns WHERE id = %s",
            (campaign_id,),
        )
        if existing is None:
            return jsonify({"error": "Campaign not found."}), 404
        if existing["brand_profile_id"] != current_user["brand_profile_id"]:
            return jsonify({"error": "You can only delete your own campaigns."}), 403

        execute_returning_one(
            "DELETE FROM campaigns WHERE id = %s RETURNING id",
            (campaign_id,),
        )
        return jsonify({"ok": True, "deleted_id": campaign_id}), 200
    except (psycopg.Error, RuntimeError):
        return jsonify({"error": "Could not delete campaign right now."}), 503


# Creators


@app.get("/api/creators")
def list_creators():
    """List creator profiles with optional platform, niche, tier, and search filters."""
    platform = request.args.get("platform", "").strip().lower()
    niche = request.args.get("niche", "").strip()
    tier = request.args.get("tier", "").strip().lower()
    search_q = request.args.get("q", "").strip()

    if platform and platform not in ALLOWED_PLATFORMS:
        return (
            jsonify(
                {
                    "error": "Invalid platform filter.",
                    "details": {"allowed_platforms": sorted(ALLOWED_PLATFORMS)},
                }
            ),
            400,
        )

    if tier and tier not in ALLOWED_CREATOR_TIERS:
        return (
            jsonify(
                {
                    "error": "Invalid tier filter.",
                    "details": {"allowed_tiers": sorted(ALLOWED_CREATOR_TIERS)},
                }
            ),
            400,
        )

    include_incomplete = request.args.get("include_incomplete", "").strip() == "1"
    conditions = []
    params = []

    if not include_incomplete:
        conditions.append("cp.follower_count > 0 AND COALESCE(TRIM(cp.bio), '') <> ''")

    if platform:
        conditions.append("cp.platform = %s")
        params.append(platform)

    if niche:
        conditions.append("LOWER(cp.niche) = LOWER(%s)")
        params.append(niche)

    if tier == "nano":
        conditions.append("cp.follower_count < 10000")
    elif tier == "micro":
        conditions.append("cp.follower_count >= 10000 AND cp.follower_count < 100000")
    elif tier == "mid":
        conditions.append("cp.follower_count >= 100000 AND cp.follower_count < 500000")
    elif tier == "macro":
        conditions.append("cp.follower_count >= 500000")

    if search_q:
        like_pattern = f"%{search_q}%"
        conditions.append(
            "(u.display_name ILIKE %s OR cp.handle ILIKE %s OR cp.niche ILIKE %s OR COALESCE(cp.bio, '') ILIKE %s)"
        )
        params.extend([like_pattern, like_pattern, like_pattern, like_pattern])

    where_sql = f"WHERE {' AND '.join(conditions)}" if conditions else ""

    query = f"""
        SELECT
            cp.id,
            cp.user_id,
            u.display_name,
            u.email_verified,
            (RIGHT(LOWER(u.email), 5) = '.demo') AS is_demo,
            cp.handle,
            cp.platform,
            cp.niche,
            cp.follower_count,
            cp.engagement_rate,
            cp.bio,
            cp.portfolio_url,
            cp.avatar_url,
            cp.location,
            cp.created_at,
            cp.updated_at,
            COUNT(a.id)::INTEGER AS application_count,
            COUNT(a.id) FILTER (WHERE a.status = 'accepted')::INTEGER AS accepted_count
        FROM creator_profiles cp
        JOIN users u ON u.id = cp.user_id
        LEFT JOIN applications a ON a.creator_profile_id = cp.id
        {where_sql}
        GROUP BY cp.id, u.id
        ORDER BY cp.follower_count DESC, cp.id ASC
    """

    try:
        rows = fetch_all(query, tuple(params) if params else None)
        creators = [serialize_creator(row) for row in rows]
        return jsonify({"creators": creators, "count": len(creators)}), 200
    except (psycopg.Error, RuntimeError):
        return jsonify({"error": "Could not load creator profiles right now."}), 503


@app.get("/api/creators/<int:creator_id>")
def get_creator(creator_id: int):
    """Return a single creator profile with summary application counts."""
    query = """
        SELECT
            cp.id,
            cp.user_id,
            u.display_name,
            u.email_verified,
            (RIGHT(LOWER(u.email), 5) = '.demo') AS is_demo,
            cp.handle,
            cp.platform,
            cp.niche,
            cp.follower_count,
            cp.engagement_rate,
            cp.bio,
            cp.portfolio_url,
            cp.avatar_url,
            cp.location,
            cp.created_at,
            cp.updated_at,
            COUNT(a.id)::INTEGER AS application_count,
            COUNT(a.id) FILTER (WHERE a.status = 'accepted')::INTEGER AS accepted_count
        FROM creator_profiles cp
        JOIN users u ON u.id = cp.user_id
        LEFT JOIN applications a ON a.creator_profile_id = cp.id
        WHERE cp.id = %s
        GROUP BY cp.id, u.id
    """

    try:
        row = fetch_one(query, (creator_id,))
        if row is None:
            return jsonify({"error": "Creator profile not found."}), 404
        return jsonify({"creator": serialize_creator(row)}), 200
    except (psycopg.Error, RuntimeError):
        return jsonify({"error": "Could not load creator profile right now."}), 503


def validate_creator_update(payload: dict) -> tuple[dict, dict]:
    """Validate editable creator profile fields and return (cleaned, errors)."""
    cleaned = {}
    errors = {}

    if "platform" in payload:
        platform = str(payload.get("platform") or "").strip().lower()
        if platform not in ALLOWED_PLATFORMS:
            errors["platform"] = "Choose a valid platform."
        else:
            cleaned["platform"] = platform

    if "niche" in payload:
        niche = str(payload.get("niche") or "").strip()
        if not niche:
            errors["niche"] = "Niche is required."
        elif len(niche) > 60:
            errors["niche"] = "Niche must be 60 characters or fewer."
        else:
            cleaned["niche"] = niche

    if "follower_count" in payload:
        raw_followers = payload.get("follower_count")
        try:
            if isinstance(raw_followers, bool):
                raise ValueError("bool not allowed")
            followers = int(raw_followers)
            if followers < 0:
                errors["follower_count"] = "Follower count cannot be negative."
            else:
                cleaned["follower_count"] = followers
        except (TypeError, ValueError):
            errors["follower_count"] = "Follower count must be a whole number."

    if "engagement_rate" in payload:
        raw_rate = payload.get("engagement_rate")
        if raw_rate in (None, ""):
            cleaned["engagement_rate"] = None
        else:
            try:
                if isinstance(raw_rate, bool):
                    raise ValueError("bool not allowed")
                rate = float(raw_rate)
                if not (0 <= rate <= 30):
                    errors["engagement_rate"] = "Engagement rate must be between 0 and 30% (e.g. 4.5 for 4.5%)."
                else:
                    cleaned["engagement_rate"] = round(rate, 2)
            except (TypeError, ValueError):
                errors["engagement_rate"] = "Engagement rate must be a number."

    if "bio" in payload:
        bio = str(payload.get("bio") or "").strip()
        if len(bio) > 1000:
            errors["bio"] = "Bio must be 1000 characters or fewer."
        else:
            cleaned["bio"] = bio or None

    if "portfolio_url" in payload:
        portfolio_url = str(payload.get("portfolio_url") or "").strip()
        if portfolio_url and not is_valid_http_url(portfolio_url):
            errors["portfolio_url"] = "Portfolio URL must start with http:// or https://."
        else:
            cleaned["portfolio_url"] = portfolio_url or None

    if "avatar_url" in payload:
        avatar_url = str(payload.get("avatar_url") or "").strip()
        if avatar_url and not is_valid_image_url(avatar_url):
            errors["avatar_url"] = "Upload a valid JPG, PNG, or WebP photo (max ~500 KB after resize)."
        else:
            cleaned["avatar_url"] = avatar_url or None

    if "location" in payload:
        location = str(payload.get("location") or "").strip()
        if len(location) > 100:
            errors["location"] = "Location must be 100 characters or fewer."
        else:
            cleaned["location"] = location or None

    return cleaned, errors


@app.patch("/api/creators/<int:creator_id>")
def update_creator(creator_id: int):
    """Update editable fields on the logged-in creator's own profile."""
    try:
        current_user = get_current_user()
    except (psycopg.Error, RuntimeError):
        return jsonify({"error": "Database unavailable."}), 503

    if current_user is None:
        return jsonify({"error": "Please log in to edit your profile."}), 401
    if (
        current_user["role"] != "creator"
        or current_user.get("creator_profile_id") != creator_id
    ):
        return jsonify({"error": "You can only edit your own creator profile."}), 403
    unverified = require_verified_email(current_user)
    if unverified is not None:
        return unverified

    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return jsonify({"error": "Request body must be valid JSON."}), 400

    cleaned, errors = validate_creator_update(payload)
    if errors:
        return jsonify({"error": "Please fix the highlighted fields.", "details": errors}), 400

    if not cleaned:
        return jsonify({"error": "No editable fields provided."}), 400

    set_clauses = [f"{col} = %s" for col in cleaned]
    set_clauses.append("updated_at = NOW()")
    params = list(cleaned.values()) + [creator_id]

    update_sql = f"""
        UPDATE creator_profiles
        SET {', '.join(set_clauses)}
        WHERE id = %s
        RETURNING id
    """

    try:
        updated = execute_returning_one(update_sql, tuple(params))
        if updated is None:
            return jsonify({"error": "Creator profile not found."}), 404
        return get_creator(creator_id)
    except (psycopg.Error, RuntimeError):
        return jsonify({"error": "Could not update creator profile right now."}), 503


# Applications


APPLICATION_SELECT_SQL = """
    SELECT
        a.id,
        a.campaign_id,
        a.creator_profile_id,
        a.pitch,
        a.proposed_rate_cents,
        a.status,
        a.brand_notes,
        a.created_at,
        a.updated_at,
        c.title AS campaign_title,
        c.platform AS campaign_platform,
        c.budget_cents AS campaign_budget_cents,
        c.currency AS campaign_currency,
        c.status AS campaign_status,
        c.brand_profile_id,
        bp.company_name,
        cp.handle AS creator_handle,
        cp.platform AS creator_platform,
        cp.follower_count,
        cp.engagement_rate,
        u.display_name AS creator_display_name
    FROM applications a
    JOIN campaigns c ON c.id = a.campaign_id
    JOIN brand_profiles bp ON bp.id = c.brand_profile_id
    JOIN creator_profiles cp ON cp.id = a.creator_profile_id
    JOIN users u ON u.id = cp.user_id
"""


@app.get("/api/applications")
def list_applications():
    """List applications scoped strictly to the logged-in brand or creator."""
    try:
        current_user = get_current_user()
    except (psycopg.Error, RuntimeError):
        return jsonify({"error": "Database unavailable."}), 503

    if current_user is None:
        return jsonify({"error": "Please log in to view applications."}), 401

    raw_campaign_id = request.args.get("campaign_id", "").strip()
    status = request.args.get("status", "").strip().lower()

    conditions = []
    params = []

    if current_user["role"] == "brand":
        conditions.append("c.brand_profile_id = %s")
        params.append(current_user["brand_profile_id"])
    else:
        conditions.append("a.creator_profile_id = %s")
        params.append(current_user["creator_profile_id"])

    if raw_campaign_id:
        campaign_id = parse_positive_int(raw_campaign_id)
        if campaign_id is None or not raw_campaign_id.isdigit():
            return jsonify({"error": "Invalid campaign_id filter."}), 400
        conditions.append("a.campaign_id = %s")
        params.append(campaign_id)

    if status and status != "all":
        if status not in ALLOWED_APPLICATION_STATUSES:
            return (
                jsonify(
                    {
                        "error": "Invalid status filter.",
                        "details": {
                            "allowed_statuses": sorted(ALLOWED_APPLICATION_STATUSES) + ["all"]
                        },
                    }
                ),
                400,
            )
        conditions.append("a.status = %s")
        params.append(status)

    where_sql = f"WHERE {' AND '.join(conditions)}"
    query = f"""
        {APPLICATION_SELECT_SQL}
        {where_sql}
        ORDER BY a.created_at DESC, a.id DESC
    """

    try:
        rows = fetch_all(query, tuple(params))
        applications = [serialize_application(row) for row in rows]
        return jsonify({"applications": applications, "count": len(applications)}), 200
    except (psycopg.Error, RuntimeError):
        return jsonify({"error": "Could not load applications right now."}), 503


def validate_new_application(payload: dict) -> tuple[dict, dict]:
    """Validate POST /api/applications payload and return (cleaned, errors)."""
    cleaned = {}
    errors = {}

    campaign_id = parse_positive_int(payload.get("campaign_id"))
    if campaign_id is None:
        errors["campaign_id"] = "Valid campaign ID is required."
    else:
        cleaned["campaign_id"] = campaign_id

    pitch = str(payload.get("pitch") or "").strip()
    if len(pitch) < 15:
        errors["pitch"] = "Pitch must be at least 15 characters."
    elif len(pitch) > 1500:
        errors["pitch"] = "Pitch must be 1500 characters or fewer."
    else:
        cleaned["pitch"] = pitch

    raw_rate = payload.get("proposed_rate_inr", payload.get("proposed_rate_usd"))
    rate_cents = parse_inr_to_paise(raw_rate)
    if rate_cents is None:
        errors["proposed_rate_inr"] = "Enter a positive rate in INR (max 2 decimal places)."
    else:
        cleaned["proposed_rate_cents"] = rate_cents

    return cleaned, errors


@app.post("/api/applications")
def create_application():
    """Submit an application as the logged-in creator."""
    try:
        current_user = get_current_user()
    except (psycopg.Error, RuntimeError):
        return jsonify({"error": "Database unavailable."}), 503

    if current_user is None:
        return jsonify({"error": "Please log in to apply to campaigns."}), 401
    if current_user["role"] != "creator" or not current_user.get("creator_profile_id"):
        return jsonify({"error": "Only creator accounts can apply to campaigns."}), 403
    unverified = require_verified_email(current_user)
    if unverified is not None:
        return unverified

    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return jsonify({"error": "Request body must be valid JSON."}), 400

    cleaned, errors = validate_new_application(payload)
    if errors:
        return jsonify({"error": "Please fix the highlighted fields.", "details": errors}), 400

    try:
        campaign = fetch_one(
            "SELECT id, status FROM campaigns WHERE id = %s",
            (cleaned["campaign_id"],),
        )
        if campaign is None:
            return jsonify({"error": "Campaign not found."}), 404
        if campaign["status"] != "open":
            return (
                jsonify({"error": "This campaign is not open for applications."}),
                409,
            )

        inserted = execute_returning_one(
            """
            INSERT INTO applications (
                campaign_id, creator_profile_id, pitch, proposed_rate_cents, status
            )
            VALUES (%s, %s, %s, %s, 'pending')
            RETURNING id
            """,
            (
                cleaned["campaign_id"],
                current_user["creator_profile_id"],
                cleaned["pitch"],
                cleaned["proposed_rate_cents"],
            ),
        )
        row = fetch_one(
            f"{APPLICATION_SELECT_SQL} WHERE a.id = %s",
            (inserted["id"],),
        )
        return jsonify({"application": serialize_application(row)}), 201
    except psycopg.errors.UniqueViolation:
        return jsonify({"error": "You have already applied to this campaign."}), 409
    except (psycopg.Error, RuntimeError):
        return jsonify({"error": "Could not submit application right now."}), 503


@app.patch("/api/applications/<int:application_id>/status")
def update_application_status(application_id: int):
    """Transition application status using authenticated role, ownership & state machine."""
    try:
        current_user = get_current_user()
    except (psycopg.Error, RuntimeError):
        return jsonify({"error": "Database unavailable."}), 503

    if current_user is None:
        return jsonify({"error": "Please log in to update applications."}), 401

    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return jsonify({"error": "Request body must be valid JSON."}), 400

    next_status = str(payload.get("status") or "").strip().lower()
    brand_notes = payload.get("brand_notes")

    errors = {}
    if next_status not in ALLOWED_APPLICATION_STATUSES:
        errors["status"] = "Choose a valid application status."

    cleaned_notes = None
    if brand_notes is not None:
        notes_str = str(brand_notes).strip()
        if len(notes_str) > 1000:
            errors["brand_notes"] = "Brand notes must be 1000 characters or fewer."
        else:
            cleaned_notes = notes_str or None

    if errors:
        return jsonify({"error": "Invalid status update request.", "details": errors}), 400

    try:
        existing = fetch_one(
            """
            SELECT a.id, a.status, a.creator_profile_id, c.brand_profile_id
            FROM applications a
            JOIN campaigns c ON c.id = a.campaign_id
            WHERE a.id = %s
            """,
            (application_id,),
        )
        if existing is None:
            return jsonify({"error": "Application not found."}), 404

        if current_user["role"] == "brand":
            if existing["brand_profile_id"] != current_user.get("brand_profile_id"):
                return jsonify({"error": "You can only review applications for your own brand."}), 403
            allowed_next = BRAND_ALLOWED_TRANSITIONS.get(existing["status"], set())
        else:
            if existing["creator_profile_id"] != current_user.get("creator_profile_id"):
                return jsonify({"error": "You can only update your own applications."}), 403
            allowed_next = CREATOR_ALLOWED_TRANSITIONS.get(existing["status"], set())

        if next_status not in allowed_next:
            return (
                jsonify(
                    {
                        "error": f"Cannot change status from '{existing['status']}' to '{next_status}'.",
                        "details": {"allowed_next": sorted(allowed_next)},
                    }
                ),
                409,
            )

        if current_user["role"] == "brand" and brand_notes is not None:
            execute_returning_one(
                """
                UPDATE applications
                SET status = %s, brand_notes = %s, updated_at = NOW()
                WHERE id = %s
                RETURNING id
                """,
                (next_status, cleaned_notes, application_id),
            )
        else:
            execute_returning_one(
                """
                UPDATE applications
                SET status = %s, updated_at = NOW()
                WHERE id = %s
                RETURNING id
                """,
                (next_status, application_id),
            )

        row = fetch_one(
            f"{APPLICATION_SELECT_SQL} WHERE a.id = %s",
            (application_id,),
        )
        return jsonify({"application": serialize_application(row)}), 200
    except (psycopg.Error, RuntimeError):
        return jsonify({"error": "Could not update application status right now."}), 503


# Error handlers


@app.errorhandler(404)
def handle_not_found(_error):
    """Return JSON for unknown API routes instead of Flask's default HTML page."""
    if request.path.startswith("/api/"):
        return jsonify({"error": "Endpoint not found"}), 404
    return _error


@app.errorhandler(405)
def handle_method_not_allowed(_error):
    """Return JSON for wrong HTTP methods on API routes."""
    if request.path.startswith("/api/"):
        return jsonify({"error": "Method not allowed"}), 405
    return _error


if __name__ == "__main__":
    debug_mode = os.getenv("FLASK_DEBUG", "false").lower() == "true"
    app.run(host="127.0.0.1", port=5000, debug=debug_mode)
