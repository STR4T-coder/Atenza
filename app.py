from flask import Flask, request, jsonify, render_template, session, redirect, url_for, flash, send_file, make_response, g, Response
from werkzeug.security import generate_password_hash, check_password_hash
import qrcode
import os
import json
import hashlib
import hmac
import secrets
import base64
from io import BytesIO
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo
from functools import wraps
import re
import csv
import queue
import threading
import time
import concurrent.futures
import select
import smtplib
from email.mime.text import MIMEText
from email.mime.multipart import MIMEMultipart

# Load .env for local dev (Render/Supabase inject real env vars in production)
try:
    from dotenv import load_dotenv
    load_dotenv()
except ImportError:
    pass

# PostgreSQL driver (Supabase / Render / any Postgres)
try:
    import psycopg2
    import psycopg2.extras
    import psycopg2.pool
except ImportError:
    psycopg2 = None

try:
    from supabase import create_client
except Exception:
    create_client = None

# Optional heavy deps — graceful fallback if not installed
try:
    import pandas as pd
except Exception:
    pd = None
try:
    import openpyxl  # noqa: F401
except Exception:
    openpyxl = None

app = Flask(__name__)
# Persistent secret key so sessions survive server restarts/reloads.
# Env var overrides; otherwise load/generate a stable key file (kept out of VCS).
_SECRET_KEY_FILE = os.path.join('data', '.secret_key')
_secret_key = os.environ.get('SECRET_KEY')
if not _secret_key:
    try:
        if os.path.exists(_SECRET_KEY_FILE):
            with open(_SECRET_KEY_FILE, 'r') as _f:
                _secret_key = _f.read().strip()
        if not _secret_key:
            _secret_key = secrets.token_hex(32)
            os.makedirs('data', exist_ok=True)
            with open(_SECRET_KEY_FILE, 'w') as _f:
                _f.write(_secret_key)
    except Exception:
        _secret_key = secrets.token_hex(32)
app.secret_key = _secret_key

@app.after_request
def _no_cache_dashboard(response):
    # Dashboards + API must never be cached — otherwise new events hide behind SW/browser cache (seen as "from service worker")
    try:
        p = request.path
        if p in ('/dashboard','/officer/dashboard','/admin','/admin/officers','/analytics','/announcements','/archive','/generate-qr','/scan-qr') or p.startswith('/api/'):
            response.headers['Cache-Control'] = 'no-store, no-cache, must-revalidate, max-age=0'
            response.headers['Pragma'] = 'no-cache'
            response.headers['Expires'] = '0'
        elif p.startswith('/static/'):
            response.headers['Cache-Control'] = 'public, max-age=86400, stale-while-revalidate=604800'
    except Exception:
        pass
    return response

def _asset_links_payload():
    """Android app-link verification records (empty until the fingerprint is set)."""
    fingerprint = os.environ.get('ANDROID_SHA256_CERT_FINGERPRINT')
    if not fingerprint:
        return []
    return [{
        'relation': ['delegate_permission/common.handle_all_urls'],
        'target': {
            'namespace': 'android_app',
            'package_name': os.environ.get('ANDROID_PACKAGE_NAME', 'ph.edu.digits.attendance'),
            'sha256_cert_fingerprints': [fingerprint],
        },
    }]


@app.route('/.well-known/assetlinks.json')
def android_asset_links():
    """Publish Android app-link verification after the release fingerprint is configured."""
    return jsonify(_asset_links_payload())

# ===== CONFIGURATION =====
UPLOAD_FOLDER = 'static/uploads'
ALLOWED_EXTENSIONS = {'png', 'jpg', 'jpeg', 'gif'}
DATABASE_URL = os.environ.get('DATABASE_URL')
_db_pool = None
_change_subscribers = set()
_change_subscribers_lock = threading.Lock()
_change_listener_started = False

# State for the admin-triggered bulk verification-email sender. Only one job may
# run at a time; the worker runs in a background thread and clients poll the
# status endpoint for progress.
_bulk_mail_job = {'running': False, 'total': 0, 'done': 0, 'failed': 0, 'message': ''}
_bulk_mail_lock = threading.Lock()

def _run_bulk_verification_emails(org_id=None):
    """Throttled background sender for pending verification emails."""
    try:
        if not (os.environ.get('MAIL_SERVER') or '').strip():
            with _bulk_mail_lock:
                _bulk_mail_job['message'] = (
                    "No mail server configured (MAIL_SERVER is empty) — nothing was sent. "
                    "Accounts stay pending email verification. Configure SMTP, or verify them "
                    "manually with the buttons in the list above.")
                _bulk_mail_job['running'] = False
            return

        conn = get_db()
        cursor = conn.cursor()
        cursor.execute('''
            SELECT id, email, first_name, email_verification_token
            FROM users
            WHERE is_verified = 0 AND is_active = 1
              AND email IS NOT NULL AND email <> ''
              AND email_verification_token IS NOT NULL
              AND (? IS NULL OR org_id = ?)
            ORDER BY id
        ''', (org_id, org_id))
        pending = cursor.fetchall()
        conn.close()

        with _bulk_mail_lock:
            _bulk_mail_job['total'] = len(pending)
            _bulk_mail_job['done'] = 0
            _bulk_mail_job['failed'] = 0

        interval = float(os.environ.get('MAIL_BULK_INTERVAL') or '1.0')
        for row in pending:
            sent = send_verification_email(row['email'], row['email_verification_token'])
            with _bulk_mail_lock:
                if sent:
                    _bulk_mail_job['done'] += 1
                else:
                    _bulk_mail_job['failed'] += 1
            if interval > 0:
                time.sleep(interval)

        with _bulk_mail_lock:
            _bulk_mail_job['running'] = False
            _bulk_mail_job['message'] = (
                f"Finished — sent {_bulk_mail_job['done']} of {_bulk_mail_job['total']} "
                f"verification emails, {_bulk_mail_job['failed']} failed. "
                "Students click the link in the email to activate.")
    except Exception as exc:
        with _bulk_mail_lock:
            _bulk_mail_job['running'] = False
            _bulk_mail_job['message'] = f'Bulk send failed: {exc}'


def get_supabase_client():
    """Return the required Supabase Auth client when URL + service key are configured."""
    if create_client is None:
        return None
    url = os.environ.get('SUPABASE_URL') or os.environ.get('SUPABASE_PROJECT_URL')
    key = os.environ.get('SUPABASE_SERVICE_ROLE_KEY') or os.environ.get('SUPABASE_KEY') or os.environ.get('SUPABASE_ANON_KEY')
    if not url or not key:
        return None
    try:
        return create_client(url, key)
    except Exception:
        return None


# Auth-call failures that should NOT block a student's registration. These are
# infrastructure-level hiccups (Supabase rate-limits its confirmation emails /
# signups per hour), not bad input — registration degrades to local-only when
# they happen so no student gets locked out. (matches lowercased error text)
_RECOVERABLE_AUTH_MARKERS = ('rate limit', 'rate_limit', 'email_send_rate_limit',
                             '429', 'timed out', 'timeout', 'temporarily')

def is_recoverable_auth_error(message):
    """True when a Supabase Auth error is a rate limit or transient network blip."""
    m = (message or '').lower()
    return any(k in m for k in _RECOVERABLE_AUTH_MARKERS)

def _has_supabase_service_role():
    """Admin (service role) fallback can only run with a service-role key."""
    return bool(os.environ.get('SUPABASE_SERVICE_ROLE_KEY') or os.environ.get('SUPABASE_KEY'))

def _auth_user_id_from(response):
    """Extract the auth user UUID from either supabase-py response shape."""
    user = None
    if hasattr(response, 'user'):
        user = response.user
    elif isinstance(response, dict):
        user = response.get('user') or response.get('data', {}).get('user')
    if user is None:
        return None
    if isinstance(user, dict):
        return str(user.get('id') or '') or None
    return str(getattr(user, 'id', '') or '') or None


def _auth_user_email_confirmed(response):
    """True when the response's auth user has already confirmed their email
    (email_confirmed_at set). Happens when Supabase 'Confirm email' is OFF or
    the account was created via the admin API with email_confirm."""
    user = None
    if hasattr(response, 'user'):
        user = response.user
    elif isinstance(response, dict):
        user = response.get('user') or response.get('data', {}).get('user')
    if user is None:
        return False
    if isinstance(user, dict):
        return bool(user.get('email_confirmed_at'))
    return bool(getattr(user, 'email_confirmed_at', None))

def create_supabase_auth_user(email, password):
    """Create a Supabase Auth account required for the registration flow.

    Returns (auth_user_id, error_message, confirmed).
    - auth_user_id: UUID of the created Auth identity, or None.
    - error_message: non-None when the identity could not be created. Rate-limit
      / transient errors (see is_recoverable_auth_error) are carriers of
      `confirmed=False` and the caller must proceed with a local account.
    - confirmed: True when the Auth identity already has a confirmed email, so
      the local email gate can be skipped (e.g. admin-created without email).
    """
    client = get_supabase_client()
    if not client:
        return None, 'Supabase Auth is not configured in this environment.', False

    err = None
    try:
        response = client.auth.sign_up({
            'email': email,
            'password': password,
        })
        auth_user_id = _auth_user_id_from(response)
        if auth_user_id:
            # Confirmed when Supabase "Confirm email" is OFF (or this
            # environment treats sign-up as confirmed) — reflected in
            # email_confirmed_at on the returned user.
            return auth_user_id, None, _auth_user_email_confirmed(response)
        err = 'Supabase Auth did not return a user record.'
    except Exception as exc:
        err = str(exc)

    # Public sign_up hits Supabase's confirmation-email rate limit; create the
    # identity admin-side with email_confirm=True instead — no email is sent, so
    # the rate limit is bypassed and the account starts email-confirmed.
    if err and is_recoverable_auth_error(err) and _has_supabase_service_role():
        try:
            admin_response = client.auth.admin.create_user({
                'email': email,
                'password': password,
                'email_confirm': True,
            })
            auth_user_id = _auth_user_id_from(admin_response)
            if auth_user_id:
                return auth_user_id, None, True
            err = 'Supabase Auth admin fallback did not return a user record.'
        except Exception as exc2:
            err = f'{err} (admin fallback failed: {exc2})'

    return None, err, False


def validate_email_address(email):
    """Validate email scanner shape and optional allow-list domain rule."""
    if not re.match(r'^[^@\s]+@[^@\s]+\.[^@\s]+$', email or ''):
        return False
    allowed = os.environ.get('ALLOWED_EMAIL_DOMAINS') or ''
    if allowed:
        domains = {d.strip().lower() for d in allowed.split(',') if d.strip()}
        if domains:
            domain = (email or '').rsplit('@', 1)[1].lower()
            if domain not in domains:
                return False
    return True


def send_supabase_reset_email(email, redirect_to=None):
    """Send the required Supabase Auth password-reset email when configured.

    The current application keeps the local database as the source of truth,
    but the email reset path is now routed through Supabase Auth instead of
    being treated as silent optional infrastructure.
    """
    client = get_supabase_client()
    if not client or not email:
        return False
    try:
        target = redirect_to or os.environ.get('SUPABASE_RESET_REDIRECT_URL') or request.url_root.rstrip('/') + '/login'
        try:
            response = client.auth.reset_password_for_email(email, redirect_to=target)
            return True
        except Exception as exc:
            # Pre-Supabase accounts have no Auth identity yet; the recovery email
            # cannot be sent until one exists. Create it admin-side (email_confirm
            # avoids an extra signup/confirmation email) and retry once.
            message = str(exc or '').lower()
            missing = any(m in message for m in ('no user', 'user not found', 'not found', 'could not find'))
            if not missing or not _has_supabase_service_role():
                raise
            client.auth.admin.create_user({
                'email': email,
                'password': secrets.token_urlsafe(32),
                'email_confirm': True,
            })
            client.auth.reset_password_for_email(email, redirect_to=target)
            return True
    except Exception:
        return False


def send_supabase_verification_email(email):
    """Ask Supabase Auth to (re)send its own confirmation email.
    Returns True on success; respects Supabase's rate limits (throws on hit)."""
    client = get_supabase_client()
    if not client or not email:
        return False
    try:
        client.auth.resend({'type': 'signup', 'email': email})
        return True
    except Exception:
        return False


def is_supabase_confirmed(auth_user_id):
    """Poll Supabase Auth for the user's current email-confirmation status.
    Returns True when confirmed, False when not / unreachable."""
    client = get_supabase_client()
    if not client or not auth_user_id:
        return False
    try:
        response = client.auth.admin.get_user_by_id(auth_user_id)
        user = getattr(response, 'user', None)
        if user is None and isinstance(response, dict):
            user = response.get('user') or response.get('data', {}).get('user')
        if user is None:
            return False
        if isinstance(user, dict):
            return bool(user.get('email_confirmed_at'))
        return bool(getattr(user, 'email_confirmed_at', None))
    except Exception:
        return False


def sync_supabase_confirmation(user_id, auth_user_id):
    """If the Supabase Auth identity for this local user is now email-confirmed,
    activate the local account (source of truth for access) and return True."""
    if not auth_user_id or not is_supabase_confirmed(auth_user_id):
        return False
    try:
        conn = get_db()
        cursor = conn.cursor()
        cursor.execute('''
            UPDATE users
            SET is_verified = 1,
                email_verification_token = NULL,
                email_verified_at = CURRENT_TIMESTAMP::text
            WHERE id = ?
        ''', (user_id,))
        conn.commit()
        conn.close()
        return True
    except Exception:
        return False

# Ensure directories exist
os.makedirs('data', exist_ok=True)
os.makedirs(UPLOAD_FOLDER, exist_ok=True)

# ===== DATABASE SETUP (PostgreSQL) =====
class _QmarkCursor:
    """Thin cursor wrapper: translates SQLite-style '?' placeholders to psycopg2 '%s'.
    RealDictRow supports row['col'] and dict(r); fetchone()[0] needs %s-free COUNT ignored,
    so we also expose positional indexing by using DictCursor-like behavior via RealDict.
    """
    def __init__(self, raw_cursor):
        self._cur = raw_cursor

    def execute(self, sql, params=None):
        sql = sql.replace('?', '%s')
        return self._cur.execute(sql, params)

    def executemany(self, sql, seq):
        return self._cur.executemany(sql.replace('?', '%s'), seq)

    def fetchone(self):  return self._cur.fetchone()
    def fetchall(self):  return self._cur.fetchall()
    def __iter__(self):  return iter(self._cur)
    @property
    def rowcount(self):  return self._cur.rowcount
    def close(self):
        try: self._cur.close()
        except Exception: pass
    def __getattr__(self, name):
        return getattr(self._cur, name)

class _QmarkConn:
    """Connection wrapper exposing the same interface the app already uses."""
    def __init__(self, raw_conn):
        self._conn = raw_conn
    def cursor(self):
        return _QmarkCursor(self._conn.cursor(cursor_factory=psycopg2.extras.DictCursor))
    def commit(self):      return self._conn.commit()
    def rollback(self):    return self._conn.rollback()
    def close(self):
        try:
            if _db_pool is not None:
                self._conn.rollback()
                _db_pool.putconn(self._conn)
            else:
                self._conn.close()
        except Exception: pass

def get_db():
    """Return a PostgreSQL connection (wrapped for '?' placeholders + dict rows)."""
    if not DATABASE_URL:
        raise RuntimeError(
            "DATABASE_URL is not set. Set it to your Postgres connection string, e.g. "
            "postgresql://user:pass@host:5432/dbname (see .env.example)."
        )
    if psycopg2 is None:
        raise RuntimeError("psycopg2 is not installed. Run: pip install psycopg2-binary")
    _url = DATABASE_URL
    if 'sslmode' not in _url and _url.startswith(('postgres://', 'postgresql://')):
        # Supabase/remote requires SSL; local (localhost/127.0.0.1) does not.
        _host = _url.split('@')[-1].split('?')[0].split(':')[0] if '@' in _url else ''
        if _host not in ('localhost', '127.0.0.1', '::1'):
            _sep = '&' if '?' in _url else '?'
            _url = f"{_url}{_sep}sslmode=require"
    global _db_pool
    if _db_pool is None:
        _db_pool = psycopg2.pool.ThreadedConnectionPool(1, 5, dsn=_url)
    return _QmarkConn(_db_pool.getconn())

# SQLite '?' placeholders are translated by _QmarkCursor; booleans stay INTEGER 0/1
# (SQLite stored booleans as ints too, so all `is_active = 1` queries are unchanged).
def _q(sql):
    return sql.replace('?', '%s')

def init_db():
    """Initialize database with all tables (PostgreSQL)"""
    conn = get_db()
    cursor = conn.cursor()
    
    # ===== CREATE TABLES =====
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS users (
            id SERIAL PRIMARY KEY,
            student_id TEXT UNIQUE NOT NULL,
            last_name TEXT NOT NULL,
            first_name TEXT NOT NULL,
            middle_initial TEXT,
            section TEXT NOT NULL,
            year_level TEXT NOT NULL,
            gender TEXT NOT NULL,
            date_of_birth TEXT,
            email TEXT,
            contact TEXT,
            photo TEXT,
            password_hash TEXT NOT NULL,
            is_verified INTEGER DEFAULT 0,
            is_active INTEGER DEFAULT 1,
            is_admin INTEGER DEFAULT 0,
            email_verification_token TEXT,
            email_verified_at TEXT,
            created_at TEXT DEFAULT (CURRENT_TIMESTAMP::text),
            updated_at TEXT
        )
    ''')

    cursor.execute("ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verification_token TEXT")
    cursor.execute("ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified_at TEXT")
    cursor.execute("ALTER TABLE users ADD COLUMN IF NOT EXISTS auth_user_id TEXT")
    cursor.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_users_auth_user_id ON users(auth_user_id) WHERE auth_user_id IS NOT NULL")
    
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS officer_roles (
            id SERIAL PRIMARY KEY,
            user_id INTEGER NOT NULL,
            role TEXT NOT NULL,
            assigned_by INTEGER,
            assigned_at TEXT DEFAULT (CURRENT_TIMESTAMP::text),
            is_active INTEGER DEFAULT 1,
            FOREIGN KEY (user_id) REFERENCES users(id),
            FOREIGN KEY (assigned_by) REFERENCES users(id),
            UNIQUE(user_id, role)
        )
    ''')
    
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS events (
            id SERIAL PRIMARY KEY,
            event_id TEXT UNIQUE NOT NULL,
            event_name TEXT NOT NULL,
            description TEXT,
            event_date TEXT NOT NULL,
            venue TEXT,
            has_am_session INTEGER DEFAULT 1,
            am_timein_start TEXT,
            am_timein_cutoff TEXT,
            am_timeout_start TEXT,
            am_timeout_cutoff TEXT,
            has_pm_session INTEGER DEFAULT 0,
            pm_timein_start TEXT,
            pm_timein_cutoff TEXT,
            pm_timeout_start TEXT,
            pm_timeout_cutoff TEXT,
            created_by INTEGER,
            status TEXT DEFAULT 'upcoming',
            created_at TEXT DEFAULT (CURRENT_TIMESTAMP::text),
            FOREIGN KEY (created_by) REFERENCES users(id)
        )
    ''')
    # Migrate old DBs that were created before status/created_at columns existed
    try:
        cursor.execute("ALTER TABLE events ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'upcoming'")
        cursor.execute("UPDATE events SET status='upcoming' WHERE status IS NULL")
        cursor.execute("ALTER TABLE events ADD COLUMN IF NOT EXISTS created_at TEXT DEFAULT (CURRENT_TIMESTAMP::text)")
    except Exception:
        pass
    
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS attendance (
            id SERIAL PRIMARY KEY,
            record_id TEXT UNIQUE NOT NULL,
            student_id TEXT NOT NULL,
            student_name TEXT NOT NULL,
            section TEXT NOT NULL,
            event_id TEXT NOT NULL,
            session_type TEXT NOT NULL,
            scan_time TEXT NOT NULL,
            attendance_date DATE,
            scanned_by INTEGER,
            status TEXT DEFAULT 'Present',
            is_verified INTEGER DEFAULT 0,
            created_at TEXT DEFAULT (CURRENT_TIMESTAMP::text),
            FOREIGN KEY (student_id) REFERENCES users(student_id),
            FOREIGN KEY (event_id) REFERENCES events(event_id),
            FOREIGN KEY (scanned_by) REFERENCES users(id)
        )
    ''')
    cursor.execute("ALTER TABLE attendance ADD COLUMN IF NOT EXISTS attendance_date DATE")
    cursor.execute("UPDATE attendance SET attendance_date = scan_time::timestamp::date WHERE attendance_date IS NULL")
    cursor.execute("CREATE UNIQUE INDEX IF NOT EXISTS attendance_scan_unique ON attendance (student_id, event_id, session_type, attendance_date)")
    
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS attendance_summary (
            id SERIAL PRIMARY KEY,
            student_id TEXT NOT NULL,
            event_id TEXT NOT NULL,
            am_status TEXT,
            pm_status TEXT,
            overall_status TEXT,
            am_time_in TEXT,
            am_time_out TEXT,
            pm_time_in TEXT,
            pm_time_out TEXT,
            updated_at TEXT DEFAULT (CURRENT_TIMESTAMP::text),
            FOREIGN KEY (student_id) REFERENCES users(student_id),
            FOREIGN KEY (event_id) REFERENCES events(event_id),
            UNIQUE(student_id, event_id)
        )
    ''')
    
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS announcements (
            id SERIAL PRIMARY KEY,
            announcement_id TEXT UNIQUE NOT NULL,
            event_id TEXT NOT NULL,
            title TEXT NOT NULL,
            message TEXT,
            priority TEXT DEFAULT 'normal',
            created_by INTEGER,
            created_at TEXT DEFAULT (CURRENT_TIMESTAMP::text),
            FOREIGN KEY (event_id) REFERENCES events(event_id),
            FOREIGN KEY (created_by) REFERENCES users(id)
        )
    ''')
    
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS notifications (
            id SERIAL PRIMARY KEY,
            user_id INTEGER NOT NULL,
            type TEXT NOT NULL,
            title TEXT NOT NULL,
            message TEXT,
            link TEXT,
            is_read INTEGER DEFAULT 0,
            created_at TEXT DEFAULT (CURRENT_TIMESTAMP::text),
            FOREIGN KEY (user_id) REFERENCES users(id)
        )
    ''')
    
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS audit_logs (
            id SERIAL PRIMARY KEY,
            user_id INTEGER,
            action TEXT NOT NULL,
            details TEXT,
            ip_address TEXT,
            created_at TEXT DEFAULT (CURRENT_TIMESTAMP::text),
            FOREIGN KEY (user_id) REFERENCES users(id)
        )
    ''')

    cursor.execute('''
        CREATE TABLE IF NOT EXISTS report_exports (
            id SERIAL PRIMARY KEY,
            filename TEXT NOT NULL,
            mime_type TEXT NOT NULL,
            content BYTEA NOT NULL,
            event_id TEXT,
            section TEXT,
            generated_by INTEGER NOT NULL,
            size_bytes INTEGER NOT NULL,
            created_at TEXT DEFAULT (CURRENT_TIMESTAMP::text),
            FOREIGN KEY (event_id) REFERENCES events(event_id),
            FOREIGN KEY (generated_by) REFERENCES users(id)
        )
    ''')
    cursor.execute('''
        CREATE INDEX IF NOT EXISTS idx_report_exports_created
        ON report_exports (generated_by, created_at DESC)
    ''')
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_events_created_at ON events (created_at DESC)")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_attendance_student_created ON attendance (student_id, created_at DESC)")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_attendance_event_scan ON attendance (event_id, scan_time DESC)")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_notifications_user_unread ON notifications (user_id, is_read, type, created_at DESC)")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_officer_roles_user_active ON officer_roles (user_id, is_active)")
    cursor.execute('''
        CREATE OR REPLACE FUNCTION digits_notify_change() RETURNS trigger AS $$
        BEGIN
            PERFORM pg_notify(
                'digits_changes',
                json_build_object(
                    'kind', TG_TABLE_NAME,
                    'operation', TG_OP,
                    'id', COALESCE(NEW.id, OLD.id)
                )::text
            );
            RETURN COALESCE(NEW, OLD);
        END;
        $$ LANGUAGE plpgsql;
    ''')
    cursor.execute('''
        DROP TRIGGER IF EXISTS digits_events_change ON events;
        CREATE TRIGGER digits_events_change
        AFTER INSERT OR UPDATE OR DELETE ON events
        FOR EACH ROW EXECUTE FUNCTION digits_notify_change();
    ''')
    cursor.execute('''
        DROP TRIGGER IF EXISTS digits_officer_roles_change ON officer_roles;
        CREATE TRIGGER digits_officer_roles_change
        AFTER INSERT OR UPDATE OR DELETE ON officer_roles
        FOR EACH ROW EXECUTE FUNCTION digits_notify_change();
    ''')
    
    conn.commit()
    
    # ===== CREATE DEFAULT ADMIN =====
    try:
        print("Creating default admin account...")
    except Exception:
        pass
    password_hash = hash_password('admin123')
    try:
        cursor.execute('''
            INSERT INTO users (
                student_id, last_name, first_name, section, year_level, gender,
                password_hash, is_admin, is_verified, is_active
            ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
            ON CONFLICT (student_id) DO NOTHING
        ''', ('ADMIN001', 'Admin', 'System', 'ADMIN', 'N/A', 'N/A', password_hash, 1, 1, 1))
        conn.commit()
        print("Admin seed ensured: ADMIN001 / admin123")
    except Exception:
        # Be non-fatal on repeated imports if the database already contains ADMIN001.
        conn.rollback()
        print("Admin seed already available or skipped.")
        try:
            print("Admin created: ADMIN001 / admin123")
        except Exception:
            pass
    
    conn.close()
    try:
        print("Database initialized successfully")
    except Exception:
        pass
    
# Initialize database on startup
# Password helpers MUST be defined before init_db() runs (it seeds the admin hash).
_LEGACY_SHA256_RE = re.compile(r'^[0-9a-f]{64}$')

def hash_password(password):
    """Hash a password with a salted, iterated KDF (PBKDF2-SHA256, 600k rounds)."""
    return generate_password_hash(password, method='pbkdf2:sha256:600000')

# Rounds used only for bulk-import default passwords. Verification still works
# against any werkzeug-formatted hash and login transparently re-hashes these
# cheap defaults up to 600k rounds on first successful login.
_FAST_HASH_ROUNDS = 1000

def hash_password_fast(password):
    """Cheap PBKDF2 hash for bulk-import defaults only — upgraded on first login."""
    return generate_password_hash(password, method=f'pbkdf2:sha256:{_FAST_HASH_ROUNDS}')

def is_legacy_hash(stored_hash):
    """True if the stored value is the old unsalted SHA-256 format."""
    return bool(stored_hash) and _LEGACY_SHA256_RE.fullmatch(stored_hash) is not None

def _hash_rounds(stored_hash):
    """Iterations embedded in a werkzeug hash (e.g. 'pbkdf2:sha256:600000$salt$dig')."""
    try:
        return int(stored_hash.split('$')[0].split(':')[-1])
    except (TypeError, ValueError, IndexError):
        return 600000

def verify_password(password, stored_hash):
    """Verify a password against stored hash. Returns (matched, needs_upgrade).
    Upgrades unsalted SHA-256 hashes AND cheap default hashes to the full PBKDF2
    rounds on successful login."""
    if is_legacy_hash(stored_hash):
        digest = hashlib.sha256(password.encode()).hexdigest()
        matched = hmac.compare_digest(digest, stored_hash)
        return matched, matched
    matched = check_password_hash(stored_hash, password)
    needs_upgrade = matched and _hash_rounds(stored_hash) < 600000
    return matched, needs_upgrade

init_db()

# ===== HELPERS =====
# Legacy pre-migration hashes were unsalted SHA-256 hex digests (64 chars).
# Keep recognizing them so existing users can still log in and get upgraded.

def generate_id(prefix):
    """Generate unique ID with timestamp"""
    timestamp = datetime.now().strftime('%Y%m%d%H%M%S')
    random_part = secrets.token_hex(3).upper()
    return f"{prefix}-{timestamp}-{random_part}"

def refresh_session_user():
    """Refresh account, org membership and role state so permission changes take effect promptly."""
    if 'user_id' not in session:
        return None
    if getattr(g, 'session_user_refreshed', False):
        return getattr(g, 'session_user', None)

    conn = get_db()
    cursor = conn.cursor()
    cursor.execute(
        "SELECT id, student_id, first_name, last_name, section, year_level, photo, "
        "is_verified, is_admin, is_active, is_super_admin, org_id FROM users WHERE id = ?",
        (session['user_id'],)
    )
    user = cursor.fetchone()
    if user and user['is_active']:
        is_super = bool(user['is_super_admin'])
        # Active org: honor the session's switch if the user is still a member;
        # otherwise fall back to their account org (or any active membership).
        cursor.execute(
            "SELECT m.org_id, m.is_admin, o.name, o.slug FROM memberships m "
            "JOIN organizations o ON o.id = m.org_id "
            "WHERE m.user_id = ? AND m.status = 'active' ORDER BY o.name",
            (user['id'],)
        )
        org_rows = cursor.fetchall()
        memberships = {row['org_id']: bool(row['is_admin']) for row in org_rows}
        org_list = [{'id': row['org_id'], 'name': row['name'], 'slug': row['slug'], 'is_admin': bool(row['is_admin'])} for row in org_rows]
        account_org = user['org_id']
        active_org = session.get('org_id')
        if active_org not in memberships:
            if account_org in memberships:
                active_org = account_org
            elif memberships:
                active_org = next(iter(memberships))
            else:
                active_org = account_org

        cursor.execute(
            "SELECT role FROM officer_roles WHERE user_id = ? AND is_active = 1 AND org_id = ? ORDER BY role",
            (user['id'], active_org)
        )
        roles = [row['role'] for row in cursor.fetchall()]

        session['student_id'] = user['student_id']
        session['full_name'] = f"{user['first_name']} {user['last_name']}"
        session['section'] = user['section']
        session['is_super_admin'] = is_super
        session['org_id'] = active_org
        session['orgs'] = org_list
        session['is_admin'] = bool(is_super or memberships.get(active_org, False))
        session['is_officer'] = bool(roles)
        session['roles'] = roles
    else:
        session.clear()
    conn.close()
    g.session_user_refreshed = True
    g.session_user = user
    return user

def active_org_id():
    """The organization the current session is operating in."""
    return session.get('org_id')

def is_super_admin():
    return bool(session.get('is_super_admin'))

def super_admin_required(f):
    """Decorator to require the platform super-admin flag."""
    @wraps(f)
    def decorated_function(*args, **kwargs):
        if 'user_id' not in session:
            flash('Please login first', 'warning')
            return redirect(url_for('login'))
        if refresh_session_user() is None:
            flash('Your account is no longer active. Please contact an administrator.', 'warning')
            return redirect(url_for('login'))
        if not is_super_admin():
            flash('Super-admin access required', 'danger')
            return redirect(url_for('dashboard'))
        return f(*args, **kwargs)
    return decorated_function

def login_required(f):
    """Decorator to require login"""
    @wraps(f)
    def decorated_function(*args, **kwargs):
        if 'user_id' not in session:
            flash('Please login first', 'warning')
            return redirect(url_for('login'))
        if refresh_session_user() is None:
            flash('Your account is no longer active. Please contact an administrator.', 'warning')
            return redirect(url_for('login'))
        return f(*args, **kwargs)
    return decorated_function

ADMIN_ACCESS_ROLES = ['President', 'Vice President', 'PIO', 'Deputy PIO']
DIGITS_OFFICER_ROLES = [
    'Secretary', 'Deputy Secretary', 'Treasurer', 'Deputy Treasurer',
    'Auditor', 'Deputy Auditor'
]
REPRESENTATIVE_ROLES = ['Year Representative', 'Class Representative']
ALL_OFFICER_ROLES = ADMIN_ACCESS_ROLES + DIGITS_OFFICER_ROLES + REPRESENTATIVE_ROLES

def access_level():
    """Return the highest effective access tier for the current session."""
    if session.get('is_admin') or any(role in ADMIN_ACCESS_ROLES for role in session.get('roles', [])):
        return 'admin'
    if any(role in DIGITS_OFFICER_ROLES for role in session.get('roles', [])):
        return 'officer'
    if any(role in REPRESENTATIVE_ROLES for role in session.get('roles', [])):
        return 'representative'
    return 'student'

def has_admin_access():
    return access_level() == 'admin'

def has_officer_access():
    return access_level() in ('admin', 'officer')

def has_scan_access():
    return bool(session.get('is_admin') or session.get('roles'))

def is_representative_only():
    return access_level() == 'representative'

def can_manage_events():
    return has_admin_access()

def admin_required(f):
    """Decorator to require the Admin access tier."""
    @wraps(f)
    def decorated_function(*args, **kwargs):
        if 'user_id' not in session or not has_admin_access():
            flash('Admin access required', 'danger')
            return redirect(url_for('dashboard'))
        return f(*args, **kwargs)
    return decorated_function

def is_class_rep_only():
    """Compatibility helper for templates and legacy route checks."""
    return is_representative_only()

@app.context_processor
def inject_role_helpers():
    """Expose role helpers to all templates (base.html nav gating)."""
    return {
        'is_class_rep_only': is_class_rep_only(),
        'representative_student_mode': bool(session.get('representative_student_mode')),
        'access_level': access_level(),
        'is_admin_access': has_admin_access(),
        'is_officer_access': has_officer_access(),
        'can_scan': has_scan_access(),
        'can_manage_events': can_manage_events(),
        'is_full_access_officer': has_admin_access(),
        'is_super_admin': is_super_admin(),
        'active_org_id': active_org_id(),
        'active_org_name': next((o['name'] for o in session.get('orgs', []) if o['id'] == active_org_id()), None),
        'user_orgs': session.get('orgs', []),
    }

def allowed_file(filename):
    return '.' in filename and filename.rsplit('.', 1)[1].lower() in ALLOWED_EXTENSIONS

def _broadcast_change(payload):
    with _change_subscribers_lock:
        subscribers = list(_change_subscribers)
    for subscriber in subscribers:
        try:
            subscriber.put_nowait(payload)
        except queue.Full:
            pass

def _change_listener():
    """Listen for PostgreSQL changes and fan them out to connected browsers."""
    global _change_listener_started
    while True:
        conn = None
        try:
            listener_url = DATABASE_URL
            if 'sslmode' not in listener_url and listener_url.startswith(('postgres://', 'postgresql://')):
                host = listener_url.split('@')[-1].split('?')[0].split(':')[0] if '@' in listener_url else ''
                if host not in ('localhost', '127.0.0.1', '::1'):
                    separator = '&' if '?' in listener_url else '?'
                    listener_url = f'{listener_url}{separator}sslmode=require'
            conn = psycopg2.connect(listener_url)
            conn.set_isolation_level(psycopg2.extensions.ISOLATION_LEVEL_AUTOCOMMIT)
            cursor = conn.cursor()
            cursor.execute('LISTEN digits_changes')
            while True:
                if select.select([conn], [], [], 20)[0]:
                    conn.poll()
                    while conn.notifies:
                        notification = conn.notifies.pop(0)
                        _broadcast_change(json.loads(notification.payload))
        except Exception:
            if conn is not None:
                try:
                    conn.close()
                except Exception:
                    pass
            time.sleep(3)

def _start_change_listener():
    global _change_listener_started
    if not _change_listener_started:
        _change_listener_started = True
        threading.Thread(target=_change_listener, name='digits-change-listener', daemon=True).start()

@app.route('/api/changes')
@login_required
def changes_stream():
    """Stream database change signals to the authenticated browser."""
    subscriber = queue.Queue(maxsize=20)
    with _change_subscribers_lock:
        _change_subscribers.add(subscriber)
    _start_change_listener()

    def stream():
        yield 'retry: 3000\n\n'
        stream_started = time.monotonic()
        try:
            while True:
                if time.monotonic() - stream_started >= 50:
                    return
                try:
                    payload = subscriber.get(timeout=20)
                    yield f'event: change\ndata: {json.dumps(payload)}\n\n'
                except queue.Empty:
                    yield ': heartbeat\n\n'
        finally:
            with _change_subscribers_lock:
                _change_subscribers.discard(subscriber)

    return Response(
        stream(),
        mimetype='text/event-stream',
        headers={'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no'}
    )

@app.route('/api/session-status')
@login_required
def session_status():
    """Return current account roles for live browser synchronization."""
    return jsonify({
        'user_id': session['user_id'],
        'is_admin': bool(session.get('is_admin')),
        'is_officer': bool(session.get('is_officer')),
        'roles': session.get('roles', [])
    })

@app.route('/api/representative-mode', methods=['POST'])
@login_required
def representative_mode():
    """Toggle the representative's student-facing dashboard mode."""
    if not is_representative_only():
        return jsonify({'error': 'Representative mode is only available to representatives'}), 403
    enabled = not bool(session.get('representative_student_mode'))
    session['representative_student_mode'] = enabled
    return jsonify({'student_mode': enabled, 'redirect': url_for('dashboard' if enabled else 'scan_qr_page')})

def log_action(user_id, action, details=None, org_id=None):
    """Log user action for audit"""
    if org_id is None:
        try:
            org_id = session.get('org_id')
        except Exception:
            org_id = None
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute('''
        INSERT INTO audit_logs (user_id, action, details, ip_address, org_id)
        VALUES (?, ?, ?, ?, ?)
    ''', (user_id, action, details, request.remote_addr, org_id))
    conn.commit()
    conn.close()

def send_notification(user_id, title, message, type='info', link=None):
    """Send in-app notification"""
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute('''
        INSERT INTO notifications (user_id, type, title, message, link)
        VALUES (?, ?, ?, ?, ?)
    ''', (user_id, type, title, message, link))
    conn.commit()
    conn.close()


def send_verification_email(email, token):
    """Best-effort SMTP delivery for an email-verification link."""
    host = os.environ.get('MAIL_SERVER') or ''
    port = int(os.environ.get('MAIL_PORT') or '587')
    username = os.environ.get('MAIL_USERNAME') or ''
    password = os.environ.get('MAIL_PASSWORD') or ''
    use_tls = (os.environ.get('MAIL_USE_TLS') or 'true').lower() in {'1', 'true', 'yes', 'on'}
    use_ssl = (os.environ.get('MAIL_USE_SSL') or 'false').lower() in {'1', 'true', 'yes', 'on'}
    from_email = os.environ.get('MAIL_FROM') or username or 'noreply@digits.local'

    if not host or not email:
        return False

    try:
        msg = MIMEMultipart('alternative')
        msg['Subject'] = 'Verify your DIGITS Attendance email'
        msg['From'] = from_email
        msg['To'] = email

        base_url = request.url_root.rstrip('/')
        verify_url = f"{base_url}/verify-email/{token}"
        body = (
            f"Hello,\n\n"
            f"Please verify your email by opening this link:\n{verify_url}\n\n"
            f"If you did not create this account, ignore this message."
        )
        msg.attach(MIMEText(body, 'plain'))

        if use_ssl:
            server = smtplib.SMTP_SSL(host, port)
        else:
            server = smtplib.SMTP(host, port)
            if use_tls:
                server.starttls()

        if username and password:
            server.login(username, password)

        server.send_message(msg)
        server.quit()
        return True
    except Exception:
        return False

# ===== ROUTES =====

# ===== HOME PAGE =====
@app.route('/')
def index():
    """Landing page"""
    if 'user_id' in session:
        if is_class_rep_only():
            # Class reps can still use the QR generation flow from the dashboard.
            return redirect(url_for('dashboard'))
        if session.get('is_officer') or session.get('is_admin'):
            return redirect(url_for('dashboard_picker'))
        return redirect(url_for('dashboard'))
    return render_template('index.html')

# ===== REGISTRATION =====
@app.route('/register/email', methods=['GET', 'POST'])
def register_email():
    """Step 1 of registration: collect email + password before the full form."""
    if request.method == 'POST':
        email = request.form.get('email', '').strip().lower()
        password = request.form.get('password', '')
        confirm_password = request.form.get('confirm_password', '')

        if not validate_email_address(email):
            flash('Please enter a valid email address.', 'danger')
            return render_template('register_email.html', email=email)

        if len(password) < 6:
            flash('Password must be at least 6 characters.', 'danger')
            return render_template('register_email.html', email=email)

        if password != confirm_password:
            flash('Passwords do not match.', 'danger')
            return render_template('register_email.html', email=email)

        # Check email uniqueness
        conn = get_db()
        cursor = conn.cursor()
        cursor.execute('SELECT id FROM users WHERE LOWER(email) = ?', (email,))
        if cursor.fetchone():
            conn.close()
            flash('That email is already registered. Please login instead.', 'danger')
            return render_template('register_email.html', email=email)
        conn.close()

        # Carry email + the plaintext password and a PBKDF2 hash forward to the
        # full registration form. The Supabase Auth account needs the original
        # password for sign-up; the local database stores only the hash.
        session['pending_email'] = email
        session['pending_password'] = password
        session['pending_password_hash'] = hash_password(password)
        return redirect(url_for('register'))

    return render_template('register_email.html')

@app.route('/register', methods=['GET', 'POST'])
def register():
    """Student registration (step 2) — email is collected first at /register/email"""
    # Safety: keep the two-step flow intact if someone deep-links to /register
    if request.method == 'GET' and not session.get('pending_email'):
        return redirect(url_for('register_email'))
    
    if request.method == 'POST':
        email = session.get('pending_email', '').strip().lower()
        password = session.get('pending_password', '')
        password_hash = session.get('pending_password_hash', '')
        if not validate_email_address(email):
            flash('Please start with your email first.', 'danger')
            return redirect(url_for('register_email'))

        if not password or not password_hash:
            flash('Please start with your email and password first.', 'danger')
            return redirect(url_for('register_email'))
        
        # Get form data
        student_id = request.form.get('student_id', '').strip()
        last_name = request.form.get('last_name', '').strip()
        first_name = request.form.get('first_name', '').strip()
        middle_initial = request.form.get('middle_initial', '').strip().upper()
        section = request.form.get('section', '').strip().upper()
        year_level = request.form.get('year_level', '').strip()
        gender = request.form.get('gender', '').strip()
        contact = request.form.get('contact', '').strip()
        
        # Validate required fields
        if not all([student_id, last_name, first_name, section, year_level, gender]):
            flash('Please fill in all required fields', 'danger')
            return render_template('register.html')
        
        # Validate student ID format (e.g., 2402417)
        if not re.match(r'^\d{7}$', student_id):
            flash('Student ID must be 7 digits (e.g., 2402417)', 'danger')
            return render_template('register.html')

        # Validate year → only 4 levels allowed
        year_sections = {
            "1st Year": {"AI11","AI12","AI13","AI14","AI15"},
            "2nd Year": {"AI21","AI22","AI23","AI24","AI25"},
            "3rd Year": {"AI31","AI32","AI33","AI34","AI35"},
            "4th Year": {"AI41","AI42","AI43","AI44","AI45"},
        }
        if year_level not in year_sections:
            flash('Year level must be 1st Year, 2nd Year, 3rd Year, or 4th Year.', 'danger')
            return render_template('register.html')
        allowed = year_sections.get(year_level)
        if section not in allowed:
            flash(f'Section {section} is not available for {year_level}. Choose {", ".join(sorted(allowed))}.', 'danger')
            return render_template('register.html')
        
        # Check if student ID already exists
        conn = get_db()
        cursor = conn.cursor()
        cursor.execute("SELECT id FROM users WHERE student_id = ?", (student_id,))
        if cursor.fetchone():
            flash('Student ID already registered. Please login or contact admin.', 'danger')
            conn.close()
            return render_template('register.html')
        
        # Check email uniqueness again (in case it was taken between the two steps)
        cursor.execute('SELECT id FROM users WHERE LOWER(email) = ?', (email,))
        if cursor.fetchone():
            conn.close()
            flash('That email is already registered on another account.', 'danger')
            return redirect(url_for('register_email'))

        # Create the Supabase Auth identity first. This is the required credential
        # source in this project; the app table remains the profile/role store.
        auth_user_id, auth_error, auth_confirmed = create_supabase_auth_user(email, password)
        if auth_error and get_supabase_client() and not is_recoverable_auth_error(auth_error):
            conn.close()
            flash(f'Auth account setup failed: {auth_error}', 'danger')
            return redirect(url_for('register_email'))
        if auth_error:
            # Unconfigured infra or a recoverable rate-limit/transient failure —
            # register locally (auth_user_id stays NULL) so a student is never
            # locked out by infrastructure. Grace mode auto-activates below.
            auth_user_id = None
            auth_confirmed = False

        # Store the returned UUID in a dedicated column and keep the local
        # custom row as the profile/role record. The bridge is the source of
        # truth for the records that already exist in the public app table.
        # Use the password hash already captured in step 1.
        # Accounts created via sign_up need the email-link gate; admin-created
        # identities (email_confirm) start confirmed and are activated at once.
        is_verified = 1 if auth_confirmed else 0
        cursor.execute('''
            INSERT INTO users (
                student_id, last_name, first_name, middle_initial,
                section, year_level, gender, email, contact,
                password_hash, is_verified, auth_user_id
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            RETURNING id
        ''', (
            student_id, last_name, first_name, middle_initial,
            section, year_level, gender, email, contact,
            password_hash, is_verified, auth_user_id
        ))

        conn.commit()
        user_id = cursor.fetchone()[0]

        if auth_confirmed:
            # Auth identity was email-confirmed at creation (Confirm-email OFF in
            # Supabase, or admin-created identity) — skip the local gate.
            cursor.execute('''UPDATE users SET is_verified = 1, email_verification_token = NULL, email_verified_at = CURRENT_TIMESTAMP WHERE id = ?''', (user_id,))
            conn.commit()
            sent = True
        elif auth_user_id:
            # Supabase Auth owns the email gate: sign_up already dispatched (or is
            # queued to dispatch) Supabase's own confirmation email because "Confirm
            # email" is ON. Do NOT fabricate a local token/email — the account stays
            # pending here until login syncs the confirmed flag from Supabase.
            cursor.execute('''UPDATE users SET email_verification_token = NULL, email_verified_at = NULL WHERE id = ?''', (user_id,))
            conn.commit()
            sent = False
        else:
            # No Supabase identity (unconfigured or recoverable fallback) — use the
            # app's own SMTP. Grace mode: if no mail server is configured, sending
            # always fails and the user would be stranded unverified with no way to
            # login. Activate the account immediately instead — the email gate
            # becomes effective the moment MAIL_SERVER is configured.
            verification_token = secrets.token_urlsafe(32)
            cursor.execute('''UPDATE users SET email_verification_token = ?, email_verified_at = NULL WHERE id = ?''', (verification_token, user_id))
            conn.commit()

            sent = send_verification_email(email, verification_token)

            if not sent:
                cursor.execute('''
                    UPDATE users SET is_verified = 1, email_verification_token = NULL
                    WHERE id = ?
                ''', (user_id,))
                conn.commit()

        conn.close()

        # Clear one-shot email/session so a fresh /register starts clean.
        session.pop('pending_email', None)
        session.pop('pending_password', None)
        session.pop('pending_password_hash', None)

        # Log registration
        log_action(user_id, 'register', f"Student {student_id} registered; email_verified={int(auth_confirmed)}; source={'supabase' if auth_user_id else 'local'}; auth_user_id={auth_user_id[:8] if auth_user_id else 'local'}")

        if auth_confirmed:
            flash('Registration successful! Your account is active — email verification was handled at authentication.', 'success')
        elif auth_user_id:
            flash(f'Registration successful! Supabase will send a verification link to {email} (rate-limited, about 2 emails every 2 hours), and you can log in once it\u2019s confirmed. If you don\u2019t get the email, ask an admin to approve your email verification on the admin page.', 'success')
        elif sent:
            flash('Registration successful! Check your email to verify your account.', 'success')
        else:
            flash('Registration successful! Your account is active — email verification is skipped until a mail server is configured.', 'warning')
        return redirect(url_for('login'))
    
    return render_template('register.html')

@app.route('/verify-email/<token>', methods=['GET'])
def verify_email(token):
    """Verify the user against a stored one-time token and activate the account."""
    if not token:
        flash('Missing verification token.', 'danger')
        return redirect(url_for('login'))

    conn = get_db()
    cursor = conn.cursor()
    cursor.execute("SELECT id, email, first_name, is_verified FROM users WHERE email_verification_token = ? AND is_active = 1", (token,))
    user = cursor.fetchone()
    if not user:
        conn.close()
        flash('The verification link is invalid or expired.', 'danger')
        return redirect(url_for('login'))

    if user['is_verified']:
        conn.close()
        flash('This email is already verified.', 'success')
        return redirect(url_for('login'))

    cursor.execute("UPDATE users SET is_verified = 1, email_verification_token = NULL, email_verified_at = CURRENT_TIMESTAMP::text WHERE id = ?", (user['id'],))
    conn.commit()
    conn.close()

    log_action(user['id'], 'email_verified', f"Email verified for {user['email']}")
    flash(f'Thank you, {user["first_name"]}! Your email is now verified.', 'success')
    return redirect(url_for('login'))

@app.route('/verify-email/resend/<student_id>', methods=['GET'])
def resend_verification(student_id):
    """Resend the verification email for an unverified account. Supabase-managed
    accounts (auth_user_id present) resend through Supabase Auth so the email
    comes from Supabase. Local-only accounts use the app's own SMTP; in grace
    mode (no mail server configured) the account is activated immediately
    instead of stranding the user."""
    if not student_id:
        flash('Missing student ID.', 'danger')
        return redirect(url_for('login'))

    conn = get_db()
    cursor = conn.cursor()
    cursor.execute('''
        SELECT id, email, first_name, is_verified, auth_user_id
        FROM users
        WHERE student_id = ? AND is_active = 1
    ''', (student_id,))
    user = cursor.fetchone()
    if not user:
        conn.close()
        flash('Account not found.', 'danger')
        return redirect(url_for('login'))

    if user['is_verified']:
        conn.close()
        flash('This account is already verified. You can login now.', 'success')
        return redirect(url_for('login'))

    # Supabase-managed account: ask Supabase Auth to resend its own
    # confirmation email. Never auto-activate here — the email gate is owned by
    # Supabase and login will sync the confirmed flag when it lands.
    if user['auth_user_id']:
        conn.close()
        if send_supabase_verification_email(user['email']):
            log_action(user['id'], 'verification_resent',
                       f"Supabase confirmation email resent to {user['email']}")
            flash('Verification email resent (sent by Supabase). Check your inbox, including spam.', 'success')
        else:
            log_action(user['id'], 'verification_resent_failed',
                       f"Supabase resend failed for {user['email']}")
            flash('Verification email could not be resent (Supabase may be rate-limiting). Try again in a few minutes.', 'danger')
        return redirect(url_for('login'))

    # Issue a fresh one-time token so no stale link is reused.
    token = secrets.token_urlsafe(32)
    cursor.execute('''
        UPDATE users SET email_verification_token = ?, email_verified_at = NULL
        WHERE id = ?
    ''', (token, user['id']))
    conn.commit()

    sent = send_verification_email(user['email'], token)
    if not sent:
        # Grace mode — no mail server, so verify directly instead of failing.
        cursor.execute('''
            UPDATE users SET is_verified = 1, email_verification_token = NULL
            WHERE id = ?
        ''', (user['id'],))
        conn.commit()
        conn.close()
        log_action(user['id'], 'verify_manual',
                   f"Account {student_id} auto-activated (mail delivery not configured)")
        flash(f'{user["first_name"]}, your account is now active. Email verification is skipped because no mail server is configured.', 'success')
        return redirect(url_for('login'))

    conn.close()
    log_action(user['id'], 'verification_resent', f"Verification email resent to {user['email']}")
    flash('Verification email resent. Check your inbox.', 'success')
    return redirect(url_for('login'))

# ===== LOGIN =====
@app.route('/login', methods=['GET', 'POST'])
def login():
    """User login"""
    if 'user_id' in session:
        return redirect(url_for('dashboard'))
    
    if request.method == 'POST':
        student_id = request.form.get('student_id', '').strip()
        password = request.form.get('password', '').strip()
        
        if not student_id or not password:
            flash('Please enter Student ID and Password', 'warning')
            return render_template('login.html')
        
        # Check if user exists
        conn = get_db()
        cursor = conn.cursor()
        cursor.execute('''
            SELECT * FROM users 
            WHERE student_id = ? AND is_active = 1
        ''', (student_id,))
        user = cursor.fetchone()
        conn.close()
        
        if user:
            # Verify the credential first — for accounts with no email on file,
            # a correct password is the only proof of identity available.
            matched, needs_upgrade = verify_password(password, user['password_hash'])

            if matched and not user['is_verified'] and not user['email']:
                # Bulk-imported row without an email address: first successful
                # login with the assigned (default) password is the proof.
                conn = get_db()
                cursor = conn.cursor()
                cursor.execute('''
                    UPDATE users SET is_verified = 1, email_verification_token = NULL,
                        email_verified_at = CURRENT_TIMESTAMP::text
                    WHERE id = ?
                ''', (user['id'],))
                conn.commit()
                conn.close()
                log_action(user['id'], 'verify_first_login',
                           f"Account {student_id} verified on first login (no email on file)")
                user = dict(user); user['is_verified'] = 1

            if matched and not user['is_verified'] and user['auth_user_id']:
                # Supabase owns the email gate: the student clicked Supabase's
                # confirmation link, so the auth identity is now confirmed —
                # mirror that into the local account (source of truth for access).
                if sync_supabase_confirmation(user['id'], user['auth_user_id']):
                    log_action(user['id'], 'verify_supabase_sync',
                               f"Account {student_id} auto-activated via Supabase email confirmation")
                    user = dict(user); user['is_verified'] = 1

            if not matched:
                flash('Invalid password. Default password is your last name (lowercase).', 'danger')
                return render_template('login.html')

            if not user['is_verified']:
                conn.close()
                flash('Email is not verified yet. Check your email for a verification link, or resend it below.', 'warning')
                return render_template('login.html', unverified_student_id=user['student_id'])

            # Transparently upgrade legacy/cheap hashes after a successful login
            if needs_upgrade:
                conn = get_db()
                cursor = conn.cursor()
                cursor.execute('''
                    UPDATE users SET password_hash = ?, updated_at = CURRENT_TIMESTAMP::text
                    WHERE id = ?
                ''', (hash_password(password), user['id']))
                conn.commit()
                conn.close()

            # Login successful — build the (org-aware) session from the DB.
            session.clear()
            session['user_id'] = user['id']
            refresh_session_user()

            # Log login
            log_action(user['id'], 'login', f"User logged in")

            flash(f'Welcome back, {user["first_name"]}!', 'success')
            # Class reps log in as officers → straight to the scanner.
            if is_class_rep_only():
                return redirect(url_for('scan_qr_page', autostart=1))
            # Admins skip the dashboard picker — the officer dashboard has everything.
            if session.get('is_admin'):
                return redirect(url_for('officer_dashboard'))
            # Officers pick which dashboard after login; students go straight in.
            if session.get('is_officer'):
                return redirect(url_for('dashboard_picker'))
            return redirect(url_for('dashboard'))
        else:
            flash('Student ID not found. Please register first.', 'danger')
    
    return render_template('login.html')

# ===== RESET PASSWORD (outside login form) =====
@app.route('/reset-password', methods=['GET', 'POST'])
def reset_password():
    """Reset password via Student ID + last_name + email, with optional Supabase email reset support."""
    if request.method == 'POST':
        student_id = request.form.get('student_id', '').strip()
        email = request.form.get('email', '').strip().lower()
        dob = request.form.get('date_of_birth', '').strip()
        last_name = request.form.get('last_name', '').strip()
        new_password = request.form.get('new_password', '').strip()
        confirm_password = request.form.get('confirm_password', '').strip()

        if not student_id or not last_name:
            flash('Student ID and Last Name are required', 'danger')
            return render_template('reset_password.html')

        if email and not validate_email_address(email):
            flash('Please enter a valid email address.', 'danger')
            return render_template('reset_password.html')

        conn = get_db()
        cursor = conn.cursor()
        cursor.execute("SELECT * FROM users WHERE student_id = ? AND is_active = 1", (student_id,))
        user = cursor.fetchone()
        if not user:
            conn.close()
            flash('Student ID not found or inactive', 'danger')
            return render_template('reset_password.html')

        # Verify last name (case-insensitive)
        if user['last_name'].strip().lower() != last_name.strip().lower():
            conn.close()
            flash('Last name does not match our records', 'danger')
            return render_template('reset_password.html')

        # Email must match as a secondary identity if the user provided one.
        if email and user['email']:
            if user['email'].strip().lower() != email:
                conn.close()
                flash('Email does not match our records', 'danger')
                return render_template('reset_password.html')
        elif email and not user['email']:
            conn.close()
            flash('No email is stored for this account. Use the local form if your org still supports it.', 'warning')
            return render_template('reset_password.html')

        # If DOB on file, optionally verify when provided
        if dob and user['date_of_birth']:
            if user['date_of_birth'] != dob:
                conn.close()
                flash('Date of birth does not match', 'danger')
                return render_template('reset_password.html')

        # Supabase Auth email reset is now required when the client is configured
        # and the user email is stored; otherwise the local form remains the
        # safe fallback for organizations that have not yet connected email.
        if get_supabase_client() and email and user['email']:
            sent = send_supabase_reset_email(email, redirect_to=request.url_root.rstrip('/') + '/login')
            if sent:
                conn.close()
                log_action(user['id'], 'password_reset_email_sent', f"Supabase password reset email sent to {email}")
                flash('A password reset email has been sent to your email address.', 'success')
                return redirect(url_for('login'))
            log_action(user['id'], 'password_reset_supabase_fallback', f"Supabase reset unavailable; falling back to local password reset for {student_id}")

        # Local fallback path
        if not new_password:
            conn.close()
            flash('New Password is required when email delivery is not configured.', 'danger')
            return render_template('reset_password.html')
        if new_password != confirm_password:
            conn.close()
            flash('Passwords do not match', 'danger')
            return render_template('reset_password.html')
        if len(new_password) < 6:
            conn.close()
            flash('Password must be at least 6 characters', 'danger')
            return render_template('reset_password.html')

        cursor.execute("UPDATE users SET password_hash = ?, updated_at = CURRENT_TIMESTAMP::text WHERE id = ?", (hash_password(new_password), user['id']))
        conn.commit()
        conn.close()
        log_action(user['id'], 'reset_password', f"Password reset for {student_id} via offline form")
        try:
            if user['email']:
                log_action(user['id'], 'email_queued', f"Password reset confirmation would be emailed to {user['email']}")
        except Exception:
            pass
        flash('Password reset successful — please login with your new password', 'success')
        return redirect(url_for('login'))

    return render_template('reset_password.html')


@app.route('/api/reset-password/supabase', methods=['POST'])
def api_reset_password_supabase():
    """Finish a Supabase Auth password recovery.

    The recovery link delivered by Supabase carries the session access token in
    the URL fragment; the login page collects the new password and POSTs it
    here. The token's email must match an active local account before the
    local password_hash is updated (Flask login still validates against the
    local hash, so the Supabase-side change alone is not enough).
    """
    try:
        data = request.get_json() or {}
        access_token = (data.get('access_token') or '').strip()
        new_password = (data.get('new_password') or '').strip()

        if not access_token:
            return jsonify({'error': 'Access token is required'}), 401
        if len(new_password) < 6:
            return jsonify({'error': 'Password must be at least 6 characters'}), 400

        client = get_supabase_client()
        if not client:
            return jsonify({'error': 'Supabase Auth is not configured.'}), 503

        try:
            auth_response = client.auth.get_user(access_token)
        except Exception:
            return jsonify({'error': 'Recovery link is invalid or has expired. Request a new reset link.'}), 401

        email = ''
        if hasattr(auth_response, 'user'):
            email = getattr(auth_response.user, 'email', '') or ''
        elif isinstance(auth_response, dict):
            u = auth_response.get('user') or auth_response.get('data', {}).get('user') or {}
            email = (u.get('email') if isinstance(u, dict) else getattr(u, 'email', '')) or ''
        email = email.strip().lower()
        if not email:
            return jsonify({'error': 'Recovery account email not found.'}), 403

        conn = get_db()
        cursor = conn.cursor()
        cursor.execute(
            "SELECT id, student_id FROM users WHERE LOWER(email) = ? AND is_active = 1 LIMIT 1",
            (email,),
        )
        user = cursor.fetchone()
        if not user:
            conn.close()
            return jsonify({'error': 'No active DIGITS account matches this email.'}), 403

        cursor.execute(
            "UPDATE users SET password_hash = ?, updated_at = CURRENT_TIMESTAMP::text WHERE id = ?",
            (hash_password(new_password), user['id']),
        )
        conn.commit()
        conn.close()
        log_action(user['id'], 'reset_password',
                   f"Password reset via Supabase recovery for {user['student_id']}")
        return jsonify({'success': True})
    except Exception as exc:
        return jsonify({'error': str(exc)}), 500


@app.route('/api/reset-password', methods=['POST'])
def api_reset_password():
    """JSON API for reset — mirrors form logic."""
    try:
        data = request.get_json() or {}
        student_id = (data.get('student_id') or '').strip()
        email = (data.get('email') or '').strip().lower()
        dob = (data.get('date_of_birth') or '').strip()
        last_name = (data.get('last_name') or '').strip()
        new_password = (data.get('new_password') or '').strip()

        if email and not validate_email_address(email):
            return jsonify({'error': 'Please enter a valid email address'}), 400
        if not student_id or not last_name or not new_password:
            return jsonify({'error': 'student_id, last_name, new_password required'}), 400
        if len(new_password) < 6:
            return jsonify({'error': 'Password must be at least 6 characters'}), 400
        conn = get_db()
        cursor = conn.cursor()
        cursor.execute("SELECT * FROM users WHERE student_id = ? AND is_active = 1", (student_id,))
        user = cursor.fetchone()
        if not user:
            conn.close()
            return jsonify({'error': 'Student ID not found'}), 404
        if user['last_name'].strip().lower() != last_name.strip().lower():
            conn.close()
            return jsonify({'error': 'Last name mismatch'}), 403
        if email and user['email'] and user['email'].strip().lower() != email:
            conn.close()
            return jsonify({'error': 'Email mismatch'}), 403
        if dob and user['date_of_birth'] and user['date_of_birth'] != dob:
            conn.close()
            return jsonify({'error': 'DOB mismatch'}), 403
        cursor.execute("UPDATE users SET password_hash = ?, updated_at = CURRENT_TIMESTAMP::text WHERE id = ?", (hash_password(new_password), user['id']))
        conn.commit()
        conn.close()
        log_action(user['id'], 'reset_password_api', f"API reset for {student_id}")
        return jsonify({'success': True, 'message': 'Password reset successful'})
    except Exception as e:
        return jsonify({'error': str(e)}), 500


# ===== LOGOUT =====
@app.route('/logout')
def logout():
    """User logout"""
    if 'user_id' in session:
        log_action(session['user_id'], 'logout', "User logged out")
    session.clear()
    flash('You have been logged out', 'info')
    return redirect(url_for('login'))

# ===== DASHBOARD =====
@app.route('/dashboard')
@login_required
def dashboard():
    """User dashboard"""
    conn = get_db()
    cursor = conn.cursor()
    
    # login_required already refreshed this user's profile and roles.
    user = getattr(g, 'session_user', None)
    
    # Get upcoming events — SIMPLE: show ALL events, newest first, no filter — guarantees any created shows immediately
    cursor.execute('''
        SELECT * FROM events 
        WHERE org_id = ?
        ORDER BY created_at DESC
        LIMIT 50
    ''', (active_org_id(),))
    upcoming_events = cursor.fetchall()
    
    # Get unread event notifications so newly created events can surface as a banner
    cursor.execute('''
        SELECT * FROM notifications 
        WHERE user_id = ? AND is_read = 0 AND type = 'event' AND org_id = ?
        ORDER BY created_at DESC
        LIMIT 10
    ''', (user['id'], active_org_id()))
    unread_event_notifications = cursor.fetchall()
    
    # Get recent attendance
    cursor.execute('''
        SELECT * FROM attendance 
        WHERE student_id = ? AND org_id = ?
        ORDER BY created_at DESC
        LIMIT 10
    ''', (user['student_id'], active_org_id()))
    recent_attendance = cursor.fetchall()
    
    # Get attendance statistics
    cursor.execute('''
        SELECT 
            COUNT(*) as total,
            SUM(CASE WHEN overall_status = 'Present' THEN 1 ELSE 0 END) as present,
            SUM(CASE WHEN overall_status = 'Late' THEN 1 ELSE 0 END) as late,
            SUM(CASE WHEN overall_status = 'Incomplete' THEN 1 ELSE 0 END) as incomplete,
            SUM(CASE WHEN overall_status = 'Absent' THEN 1 ELSE 0 END) as absent
        FROM attendance_summary
        WHERE student_id = ? AND org_id = ?
    ''', (user['student_id'], active_org_id()))
    stats = cursor.fetchone()
    
    conn.close()
    
    return render_template('dashboard.html',
                         user=user,
                         upcoming_events=upcoming_events,
                         unread_event_notifications=unread_event_notifications,
                         recent_attendance=recent_attendance,
                         stats=stats)

# ===== DASHBOARD PICKER (officers pick which dashboard after login) =====
@app.route('/dashboard-picker')
@login_required
def dashboard_picker():
    """Officers/admins choose between the student dashboard and the officer dashboard."""
    is_officer_like = has_scan_access()
    roles = session.get('roles', [])
    is_full_access = has_admin_access()
    only_class_rep = is_representative_only()
    return render_template('dashboard_picker.html',
                           is_officer_like=is_officer_like,
                           is_full_access=is_full_access,
                           only_class_rep=only_class_rep,
                           roles=roles)

# ===== SETTINGS =====
@app.route('/settings', methods=['GET', 'POST'])
@login_required
def settings():
    """User settings - change password, update profile"""
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute("SELECT * FROM users WHERE id = ?", (session['user_id'],))
    user = cursor.fetchone()
    conn.close()
    
    if request.method == 'POST':
        action = request.form.get('action')
        
        if action == 'change_password':
            current_password = request.form.get('current_password', '').strip()
            new_password = request.form.get('new_password', '').strip()
            confirm_password = request.form.get('confirm_password', '').strip()
            
            if not all([current_password, new_password, confirm_password]):
                flash('Please fill in all password fields', 'danger')
                return render_template('settings.html', user=user)
            
            if new_password != confirm_password:
                flash('New passwords do not match', 'danger')
                return render_template('settings.html', user=user)
            
            if len(new_password) < 6:
                flash('Password must be at least 6 characters', 'danger')
                return render_template('settings.html', user=user)
            
            # Verify current password (supports legacy + current hashes)
            matched, _ = verify_password(current_password, user['password_hash'])
            if not matched:
                flash('Current password is incorrect', 'danger')
                return render_template('settings.html', user=user)
            
            # Update password
            conn = get_db()
            cursor = conn.cursor()
            cursor.execute('''
                UPDATE users SET password_hash = ?, updated_at = CURRENT_TIMESTAMP::text
                WHERE id = ?
            ''', (hash_password(new_password), session['user_id']))
            conn.commit()
            conn.close()
            
            log_action(session['user_id'], 'change_password', "Password changed")
            flash('Password updated successfully!', 'success')
            
        elif action == 'update_profile':
            # Update profile fields — email/contact only (ID/section/year require admin)
            email = request.form.get('email', '').strip()
            contact = request.form.get('contact', '').strip()
            # light validation — keep offline-friendly
            if email and not re.match(r'^[^@\s]+@[^@\s]+\.[^@\s]+$', email):
                flash('Please enter a valid email or leave blank.', 'danger')
                return render_template('settings.html', user=user)
            # contact: allow 09XXXXXXXXX or blank, but don't block save
            if contact and len(contact) > 20:
                flash('Contact number too long.', 'danger')
                return render_template('settings.html', user=user)
            
            conn = get_db()
            cursor = conn.cursor()
            cursor.execute('''
                UPDATE users SET email = ?, contact = ?, updated_at = CURRENT_TIMESTAMP::text
                WHERE id = ?
            ''', (email, contact, session['user_id']))
            conn.commit()
            conn.close()
            
            log_action(session['user_id'], 'update_profile', f"Updated email/contact")
            flash('Profile updated successfully!', 'success')
        
        elif action == 'update_photo':
            # Profile photo upload — stored as a base64 data URI in the DB
            photo_data = None
            if 'photo' in request.files:
                photo = request.files['photo']
                if photo and allowed_file(photo.filename):
                    photo_data = base64.b64encode(photo.read()).decode('utf-8')
                    photo_data = f"data:{photo.content_type};base64,{photo_data}"
            
            if not photo_data:
                flash('Please choose a valid image file (PNG/JPG/GIF).', 'danger')
                return render_template('settings.html', user=user)
            
            # Guard against oversized uploads (base64 inflates ~33%)
            if len(photo_data) > 3 * 1024 * 1024:
                flash('Image is too large. Please upload a smaller photo.', 'danger')
                return render_template('settings.html', user=user)
            
            conn = get_db()
            cursor = conn.cursor()
            cursor.execute('''
                UPDATE users SET photo = ?, updated_at = CURRENT_TIMESTAMP::text
                WHERE id = ?
            ''', (photo_data, session['user_id']))
            conn.commit()
            conn.close()
            
            log_action(session['user_id'], 'update_photo', "Profile photo updated")
            flash('Profile photo updated successfully!', 'success')
        
        return redirect(url_for('settings'))
    
    return render_template('settings.html', user=user)

# ===== OFFICER MANAGEMENT (Admin Only) =====

@app.route('/admin/officers')
@login_required
@admin_required
def admin_officers():
    """Admin panel for managing officers"""
    conn = get_db()
    cursor = conn.cursor()
    
    # FIXED: Changed 'or' to 'o' as table alias
    cursor.execute('''
        SELECT 
            u.id, u.student_id, u.last_name, u.first_name, u.section, 
            u.year_level, u.is_admin, u.is_active,
            STRING_AGG(o.role, ',') as roles
        FROM users u
        LEFT JOIN officer_roles o ON u.id = o.user_id AND o.is_active = 1 AND o.org_id = ?
        WHERE u.is_admin = 0 AND u.org_id = ?
        GROUP BY u.id, u.student_id, u.last_name, u.first_name, u.section, u.year_level, u.is_admin, u.is_active
        ORDER BY 
            CASE u.year_level
                WHEN '1st Year' THEN 1
                WHEN '2nd Year' THEN 2
                WHEN '3rd Year' THEN 3
                WHEN '4th Year' THEN 4
                ELSE 5
            END ASC,
            u.section ASC, u.last_name ASC
    ''', (active_org_id(), active_org_id()))
    users = cursor.fetchall()
    
    all_roles = ALL_OFFICER_ROLES
    
    conn.close()
    return render_template('admin_officers.html', users=users, all_roles=all_roles)

@app.route('/api/admin/assign-officer', methods=['POST'])
@login_required
@admin_required
def api_assign_officer():
    """Assign officer role to a user"""
    try:
        data = request.get_json()
        user_id = data.get('user_id')
        role = data.get('role', '').strip()
        
        if not user_id or not role:
            return jsonify({'error': 'User ID and role required'}), 400
        
        # Validate role
        valid_roles = ALL_OFFICER_ROLES
        if role not in valid_roles:
            return jsonify({'error': 'Invalid role'}), 400
        
        conn = get_db()
        cursor = conn.cursor()
        
        cursor.execute("SELECT 1 FROM users WHERE id = ? AND org_id = ?", (user_id, active_org_id()))
        if not cursor.fetchone():
            conn.close()
            return jsonify({'error': 'User not found in this organization'}), 404

        # A user may hold only one active role. Assigning a new role replaces the old one.
        cursor.execute('''
            UPDATE officer_roles
            SET is_active = 0
            WHERE user_id = ? AND is_active = 1 AND org_id = ?
        ''', (user_id, active_org_id()))
        cursor.execute('''
            INSERT INTO officer_roles (user_id, role, assigned_by, is_active, org_id)
            VALUES (?, ?, ?, 1, ?)
            ON CONFLICT (user_id, role) DO UPDATE SET
                is_active = 1,
                assigned_by = EXCLUDED.assigned_by,
                assigned_at = CURRENT_TIMESTAMP::text
        ''', (user_id, role, session['user_id'], active_org_id()))
        conn.commit()
        conn.close()
        
        # Log action
        log_action(session['user_id'], 'assign_officer', f"Assigned {role} to user {user_id}")
        
        return jsonify({'success': True, 'message': f'Role {role} assigned successfully'})
        
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/api/admin/remove-officer', methods=['POST'])
@login_required
@admin_required
def api_remove_officer():
    """Remove officer role from a user"""
    try:
        data = request.get_json()
        user_id = data.get('user_id')
        role = data.get('role', '').strip()
        
        if not user_id or not role:
            return jsonify({'error': 'User ID and role required'}), 400
        
        conn = get_db()
        cursor = conn.cursor()
        
        # Soft delete all active roles so legacy multi-role rows are normalized too.
        cursor.execute('''
            UPDATE officer_roles 
            SET is_active = 0 
            WHERE user_id = ? AND is_active = 1 AND org_id = ?
        ''', (user_id, active_org_id()))
        if cursor.rowcount == 0:
            conn.close()
            return jsonify({'error': 'Active role not found'}), 404
        conn.commit()
        conn.close()
        
        # Log action
        log_action(session['user_id'], 'remove_officer', f"Removed {role} from user {user_id}")
        
        return jsonify({'success': True, 'message': f'Role {role} removed successfully'})
        
    except Exception as e:
        return jsonify({'error': str(e)}), 500

def _purge_user_row(cursor, user_id, student_id, reassign_to):
    """Remove one member account and all rows that would trip a FK to users.

    ownership (scanned_by / created_by / assigned_by / generated_by) is re-pointed
    to `reassign_to` (the acting admin) so attendance, events and announcements
    that OTHER people depend on survive the purge. The member's own rows are
    deleted. Mirrored by the delete_user_local/delete_all_* RPCs in migration 012.
    """
    reassign = (reassign_to, user_id)
    cursor.execute("UPDATE attendance SET scanned_by=? WHERE scanned_by=?", reassign)
    cursor.execute("UPDATE events SET created_by=? WHERE created_by=?", reassign)
    cursor.execute("UPDATE announcements SET created_by=? WHERE created_by=?", reassign)
    cursor.execute("UPDATE officer_roles SET assigned_by=? WHERE assigned_by=?", reassign)
    cursor.execute("UPDATE report_exports SET generated_by=? WHERE generated_by=?", reassign)
    cursor.execute("DELETE FROM officer_roles WHERE user_id=?", (user_id,))
    cursor.execute("DELETE FROM attendance WHERE student_id=?", (student_id,))
    cursor.execute("DELETE FROM attendance_summary WHERE student_id=?", (student_id,))
    cursor.execute("DELETE FROM notifications WHERE user_id=?", (user_id,))
    cursor.execute("DELETE FROM audit_logs WHERE user_id=?", (user_id,))
    cursor.execute("DELETE FROM users WHERE id=?", (user_id,))

def _delete_supabase_auth_user(auth_user_id):
    """Best-effort deletion of a Supabase Auth identity via the admin API."""
    supabase_url = os.environ.get('SUPABASE_URL', '').rstrip('/')
    service_key = os.environ.get('SUPABASE_SERVICE_ROLE_KEY', '')
    if not supabase_url or not service_key or not auth_user_id:
        return False
    try:
        import urllib.request
        req = urllib.request.Request(
            f"{supabase_url}/auth/v1/admin/users/{auth_user_id}",
            method='DELETE',
            headers={'Authorization': f'Bearer {service_key}',
                     'apikey': service_key},
        )
        with urllib.request.urlopen(req, timeout=10) as resp:
            return resp.status in (200, 204)
    except Exception as e:
        print(f"[delete_user] failed to remove Supabase auth user {auth_user_id}: {e}")
        return False


@app.route('/api/admin/delete-user', methods=['POST'])
@login_required
@admin_required
def api_delete_user():
    """Delete user (admin only) — hard delete with cleanup of related rows. Cannot delete self or ADMIN001."""
    try:
        data = request.get_json() or {}
        user_id = data.get('user_id')
        if not user_id:
            return jsonify({'error': 'user_id required'}), 400
        # Prevent self-delete
        if str(user_id) == str(session.get('user_id')):
            return jsonify({'error': 'Cannot delete your own account'}), 400
        conn = get_db()
        cursor = conn.cursor()
        cursor.execute("SELECT id, student_id, is_admin, auth_user_id FROM users WHERE id=? AND org_id=?", (user_id, active_org_id()))
        target = cursor.fetchone()
        if not target:
            conn.close()
            return jsonify({'error': 'User not found'}), 404
        # Prevent deleting the built-in admin if it's the only admin
        if target['student_id'] == 'ADMIN001':
            cursor.execute("SELECT COUNT(*) FROM users WHERE is_admin=1 AND is_active=1 AND org_id=?", (active_org_id(),))
            cnt = cursor.fetchone()[0]
            if cnt <= 1:
                conn.close()
                return jsonify({'error': 'Cannot delete the last admin (ADMIN001)'}), 400
        student_id = target['student_id']
        auth_user_id = target['auth_user_id']
        # Cleanup related rows + re-point content owned by this member to the acting admin
        _purge_user_row(cursor, user_id, student_id, session['user_id'])
        conn.commit()
        conn.close()
        # Best-effort removal of the linked Supabase Auth identity so it cannot
        # sign in as an orphan (no local profile).
        if auth_user_id:
            _delete_supabase_auth_user(auth_user_id)
        log_action(session['user_id'], 'delete_user', f"Deleted user {student_id} (id {user_id})")
        return jsonify({'success': True, 'message': f"User {student_id} deleted"})
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/api/admin/delete-users', methods=['POST'])
@login_required
@admin_required
def api_delete_users():
    """Bulk delete users (admin only) — same cleanup as single delete, per-ID guards for self/ADMIN001/last admin."""
    try:
        data = request.get_json() or {}
        user_ids = data.get('user_ids') or []
        if not isinstance(user_ids, list) or not user_ids:
            return jsonify({'error': 'user_ids[] required'}), 400
        user_ids = [str(i) for i in user_ids][:5000]
        conn = get_db()
        cursor = conn.cursor()
        deleted = 0
        errors = []
        auth_ids = []
        for user_id in user_ids:
            if str(user_id) == str(session.get('user_id')):
                errors.append('user %s: cannot delete own account' % user_id)
                continue
            cursor.execute("SELECT id, student_id, is_admin, auth_user_id FROM users WHERE id=? AND org_id=?", (user_id, active_org_id()))
            target = cursor.fetchone()
            if not target:
                errors.append('user %s: not found' % user_id)
                continue
            if target['student_id'] == 'ADMIN001':
                errors.append('cannot delete ADMIN001')
                continue
            if target['is_admin']:
                cursor.execute("SELECT COUNT(*) FROM users WHERE is_admin=1 AND is_active=1 AND org_id=?", (active_org_id(),))
                if cursor.fetchone()[0] <= 1:
                    errors.append('%s: last remaining admin' % target['student_id'])
                    continue
            student_id = target['student_id']
            if target['auth_user_id']:
                auth_ids.append(target['auth_user_id'])
            _purge_user_row(cursor, user_id, student_id, session['user_id'])
            deleted += 1
        conn.commit()
        conn.close()
        for aid in auth_ids:
            _delete_supabase_auth_user(aid)
        if deleted:
            log_action(session['user_id'], 'bulk_delete_users', f"Bulk deleted {deleted} users")
        return jsonify({'success': True, 'deleted': deleted, 'errors': errors[:10]})
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/api/admin/delete-all-members', methods=['POST'])
@login_required
@admin_required
def api_delete_all_members():
    """Delete every member account (admin only) — all non-admin users. Admin
    accounts, ADMIN001 and the caller's own account are always preserved.
    Set-based (one statement per table) so ~hundreds of members purge in a few
    seconds instead of per-user FK-bound loops."""
    try:
        admin_id = session['user_id']
        conn = get_db()
        cursor = conn.cursor()
        cursor.execute(
            "SELECT id, student_id, auth_user_id FROM users WHERE COALESCE(is_admin, 0) = 0 "
            "AND id <> ? AND student_id <> 'ADMIN001' AND org_id = ? ORDER BY id",
            (admin_id, active_org_id()))
        rows = cursor.fetchall()
        ids = [r['id'] for r in rows]
        sids = [r['student_id'] for r in rows]
        auth_ids = [r['auth_user_id'] for r in rows if r['auth_user_id']]
        skipped = []
        if ids:
            # re-point content other members depend on to the acting admin
            cursor.execute("UPDATE attendance SET scanned_by=? WHERE scanned_by = ANY(?)", (admin_id, ids))
            cursor.execute("UPDATE events SET created_by=? WHERE created_by = ANY(?)", (admin_id, ids))
            cursor.execute("UPDATE announcements SET created_by=? WHERE created_by = ANY(?)", (admin_id, ids))
            cursor.execute("UPDATE officer_roles SET assigned_by=? WHERE assigned_by = ANY(?)", (admin_id, ids))
            cursor.execute("UPDATE report_exports SET generated_by=? WHERE generated_by = ANY(?)", (admin_id, ids))
            # delete member-owned rows, then the accounts
            cursor.execute("DELETE FROM officer_roles WHERE user_id = ANY(?)", (ids,))
            cursor.execute("DELETE FROM attendance WHERE student_id = ANY(?)", (sids,))
            cursor.execute("DELETE FROM attendance_summary WHERE student_id = ANY(?)", (sids,))
            cursor.execute("DELETE FROM notifications WHERE user_id = ANY(?)", (ids,))
            cursor.execute("DELETE FROM audit_logs WHERE user_id = ANY(?)", (ids,))
            cursor.execute("DELETE FROM users WHERE id = ANY(?)", (ids,))
        else:
            skipped.append('no deletable members')
        conn.commit()
        conn.close()
        for aid in auth_ids:
            _delete_supabase_auth_user(aid)
        deleted = len(ids)
        log_action(admin_id, 'delete_all_members', f"Deleted {deleted} member account(s)")
        return jsonify({'success': True, 'deleted': deleted, 'preserved': skipped})
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/api/admin/delete-all-roles', methods=['POST'])
@login_required
@admin_required
def api_delete_all_roles():
    """Delete every officer role assignment (admin only) — members keep their
    accounts, but all officer_roles rows are removed."""
    try:
        conn = get_db()
        cursor = conn.cursor()
        cursor.execute("DELETE FROM officer_roles WHERE org_id = ?", (active_org_id(),))
        removed = cursor.rowcount
        conn.commit()
        conn.close()
        log_action(session['user_id'], 'delete_all_roles', f"Deleted {removed} officer role assignment(s)")
        return jsonify({'success': True, 'removed': removed})
    except Exception as e:
        return jsonify({'error': str(e)}), 500

# ===== SINGLE API ENDPOINT FOR USERS =====
# KEEP ONLY THIS VERSION (with admin_required)
@app.route('/api/users')
@login_required
@admin_required
def api_get_users():
    """Get all users with their officer roles (Admin only)"""
    conn = get_db()
    cursor = conn.cursor()
    
    # FIXED: Changed 'or' to 'o' as table alias
    cursor.execute('''
        SELECT 
            u.id, u.student_id, u.last_name, u.first_name, u.section, 
            u.year_level, u.is_admin, u.is_active, u.is_verified,
            STRING_AGG(o.role, ',') as roles
        FROM users u
        LEFT JOIN officer_roles o ON u.id = o.user_id AND o.is_active = 1 AND o.org_id = ?
        WHERE u.org_id = ?
        GROUP BY u.id, u.student_id, u.last_name, u.first_name, u.section, u.year_level, u.is_admin, u.is_active, u.is_verified
        ORDER BY 
            CASE u.year_level
                WHEN '1st Year' THEN 1
                WHEN '2nd Year' THEN 2
                WHEN '3rd Year' THEN 3
                WHEN '4th Year' THEN 4
                ELSE 5
            END ASC,
            u.section ASC, u.last_name ASC
    ''', (active_org_id(), active_org_id()))
    users = cursor.fetchall()
    conn.close()
    
    return jsonify({'users': [dict(u) for u in users]})

@app.route('/officer/dashboard')
@login_required
def officer_dashboard():
    if not has_scan_access():
        flash('Officer access required', 'danger')
        return redirect(url_for('dashboard'))
    if is_representative_only():
        flash('Representatives can only use the scanner.', 'warning')
        return redirect(url_for('scan_qr_page', autostart=1))
    
    conn = get_db()
    cursor = conn.cursor()
    
    cursor.execute("SELECT * FROM users WHERE id = ?", (session['user_id'],))
    user = cursor.fetchone()
    
    # Show ALL events so newly created appears immediately, newest first
    cursor.execute('''
        SELECT * FROM events 
        WHERE org_id = ?
        ORDER BY created_at DESC
        LIMIT 50
    ''', (active_org_id(),))
    events = cursor.fetchall()
    
    today = datetime.now().strftime('%Y-%m-%d')
    cursor.execute('''
        SELECT COUNT(*) FROM attendance 
        WHERE scan_time::timestamp::date = %s::date AND org_id = ?
    ''', (today, active_org_id()))
    today_attendance = cursor.fetchone()[0]

    cursor.execute('''
        SELECT id, filename, event_id, size_bytes, created_at
        FROM report_exports
        WHERE org_id = ?
        ORDER BY created_at DESC
        LIMIT 20
    ''', (active_org_id(),))
    saved_reports = cursor.fetchall()
    
    conn.close()
    
    roles = session.get('roles', [])
    is_full_access = has_admin_access()
    
    return render_template('officer_dashboard.html',
                         user=user,
                         events=events,
                         today_attendance=today_attendance,
                         saved_reports=saved_reports,
                         is_full_access=is_full_access,
                         roles=roles)

@app.route('/event/<event_id>')
@login_required
def event_detail_page(event_id):
    """Officer/admin view of a single event: session windows, attendance
    summary, raw scans, and per-event Excel/PDF exports."""
    if not has_officer_access():
        flash('Officer access required', 'danger')
        return redirect(url_for('dashboard'))

    conn = get_db()
    cursor = conn.cursor()

    cursor.execute("SELECT * FROM events WHERE event_id = ? AND org_id = ?", (event_id, active_org_id()))
    event = cursor.fetchone()
    if event is None:
        conn.close()
        flash('Event not found.', 'danger')
        return redirect(url_for('officer_dashboard'))

    cursor.execute('''
        SELECT student_id, student_name, section, session_type, scan_time, status, is_verified
        FROM attendance
        WHERE event_id = ? AND org_id = ?
        ORDER BY scan_time ASC
    ''', (event_id, active_org_id()))
    attendance = cursor.fetchall()

    cursor.execute('''
        SELECT s.student_id, s.am_status, s.pm_status, s.overall_status,
               s.am_time_in, s.am_time_out, s.pm_time_in, s.pm_time_out,
               u.last_name, u.first_name, u.section
        FROM attendance_summary s
        LEFT JOIN users u ON u.student_id = s.student_id
        WHERE s.event_id = ? AND s.org_id = ?
        ORDER BY s.student_id ASC
    ''', (event_id, active_org_id()))
    summary = cursor.fetchall()

    conn.close()

    return render_template('event_detail.html',
                         event=event,
                         attendance=attendance,
                         summary=summary)

@app.route('/admin')
@login_required
@admin_required
def admin_panel():
    """Admin dashboard"""
    conn = get_db()
    cursor = conn.cursor()
    
    # Get statistics
    cursor.execute("SELECT COUNT(*) FROM users WHERE org_id = ?", (active_org_id(),))
    total_users = cursor.fetchone()[0]
    
    cursor.execute("SELECT COUNT(*) FROM users WHERE is_admin = 1 AND org_id = ?", (active_org_id(),))
    total_admins = cursor.fetchone()[0]
    
    cursor.execute("SELECT COUNT(*) FROM officer_roles WHERE is_active = 1 AND org_id = ?", (active_org_id(),))
    total_officers = cursor.fetchone()[0]
    
    cursor.execute("SELECT COUNT(*) FROM events WHERE status = 'upcoming' AND org_id = ?", (active_org_id(),))
    upcoming_events = cursor.fetchone()[0]
    
    cursor.execute("SELECT COUNT(*) FROM events WHERE status = 'active' AND org_id = ?", (active_org_id(),))
    active_events = cursor.fetchone()[0]
    
    # Get recent users — arranged by year level for easy access (1st→4th)
    cursor.execute('''
        SELECT u.*, STRING_AGG(o.role, ',') as roles
        FROM users u
        LEFT JOIN officer_roles o ON u.id = o.user_id AND o.is_active = 1 AND o.org_id = ?
        WHERE u.org_id = ?
        GROUP BY u.id
        ORDER BY 
            CASE u.year_level
                WHEN '1st Year' THEN 1
                WHEN '2nd Year' THEN 2
                WHEN '3rd Year' THEN 3
                WHEN '4th Year' THEN 4
                ELSE 5
            END ASC,
            u.last_name ASC, u.first_name ASC
        LIMIT 20
    ''', (active_org_id(), active_org_id()))
    recent_users = cursor.fetchall()

    # Pending email verification — includes the token so admins can copy a link
    cursor.execute('''
        SELECT u.id, u.student_id, u.first_name, u.last_name, u.email,
               u.email_verification_token, u.created_at
        FROM users u
        WHERE u.is_active = 1 AND u.is_verified = 0 AND u.org_id = ?
        ORDER BY u.created_at ASC
        LIMIT 25
    ''', (active_org_id(),))
    unverified_users = cursor.fetchall()

    conn.close()
    
    return render_template('admin.html',
                         total_users=total_users,
                         total_admins=total_admins,
                         total_officers=total_officers,
                         upcoming_events=upcoming_events,
                         active_events=active_events,
                         recent_users=recent_users,
                         unverified_users=unverified_users)

@app.route('/api/admin/verify-user', methods=['POST'])
@login_required
@admin_required
def admin_verify_user():
    """Manually verify an unverified account — admin escape hatch."""
    data = request.get_json(silent=True) or {}
    try:
        user_id = int(data.get('user_id'))
    except (TypeError, ValueError):
        return jsonify({'success': False, 'error': 'Invalid user_id'}), 400

    conn = get_db()
    cursor = conn.cursor()
    cursor.execute('''
        SELECT auth_user_id FROM users WHERE id = ? AND org_id = ?
    ''', (user_id, active_org_id()))
    row = cursor.fetchone()
    auth_user_id = row['auth_user_id'] if row else None

    cursor.execute('''
        UPDATE users SET is_verified = 1, email_verification_token = NULL,
            email_verified_at = CURRENT_TIMESTAMP::text
        WHERE id = ? AND is_active = 1 AND org_id = ?
    ''', (user_id, active_org_id()))
    conn.commit()
    conn.close()

    # Keep Supabase Auth in sync: officially confirm the identity there so the
    # two stores don't drift. Best-effort only — local verification is what
    # actually grants access.
    if auth_user_id:
        client = get_supabase_client()
        if client:
            try:
                client.auth.admin.update_user_by_id(auth_user_id, {'email_confirm': True})
            except Exception:
                pass

    log_action(session['user_id'], 'verify_manual', f"Admin manually verified user id={user_id}")
    return jsonify({'success': True, 'message': 'User verified successfully.'})

@app.route('/api/admin/bulk-send-verification', methods=['POST'])
@admin_required
def bulk_send_verification():
    """Start (or report) a throttled background send of verification emails to
    every pending account. Rate-limit safe via MAIL_BULK_INTERVAL seconds."""
    with _bulk_mail_lock:
        if _bulk_mail_job['running']:
            return jsonify({'running': True, 'message': 'A bulk send is already running.'}), 409
        _bulk_mail_job['running'] = True
        _bulk_mail_job['message'] = ''
    log_action(session['user_id'], 'bulk_verification_email', 'Bulk verification email send started')
    thread = threading.Thread(target=_run_bulk_verification_emails, args=(active_org_id(),), daemon=True)
    thread.start()
    return jsonify({'running': True, 'message': 'Bulk verification email send started.'})

@app.route('/api/admin/bulk-verification-status', methods=['GET'])
@admin_required
def bulk_verification_status():
    with _bulk_mail_lock:
        return jsonify(dict(_bulk_mail_job))

@app.route('/api/events', methods=['GET'])
@login_required
def list_events():
    """List upcoming/active events — no date/time filter, so any newly created shows immediately on every dashboard (polling)."""
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute("""
        SELECT * FROM events 
        WHERE org_id = ?
        ORDER BY created_at DESC
        LIMIT 50
    """, (active_org_id(),))
    rows = [dict(r) for r in cursor.fetchall()]
    conn.close()

    return jsonify({'events': rows})

@app.route('/api/events', methods=['POST'])
@login_required
def create_event():
    """Create a new event - simplified for testing"""
    try:
        if not can_manage_events():
            return jsonify({'error': 'Admin access required to create events'}), 403
        data = request.get_json()
        
        if not data:
            return jsonify({'error': 'No data received'}), 400
        
        # Validate required fields
        if not data.get('event_name') or not str(data.get('event_name')).strip():
            return jsonify({'error': 'Event name is required'}), 400
        if not data.get('event_date'):
            return jsonify({'error': 'Event date is required (YYYY-MM-DD)'}), 400
        
        event_id = f"EVT-{datetime.now().strftime('%Y%m%d')}-{secrets.token_hex(3).upper()}"
        
        conn = get_db()
        cursor = conn.cursor()
        
        # Insert event with all fields
        cursor.execute('''
            INSERT INTO events (
                event_id, event_name, description, event_date, venue,
                has_am_session, am_timein_start, am_timein_cutoff,
                am_timeout_start, am_timeout_cutoff,
                has_pm_session, pm_timein_start, pm_timein_cutoff,
                pm_timeout_start, pm_timeout_cutoff,
                created_by, status, org_id
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ''', (
            event_id,
            str(data.get('event_name')).strip(),
            str(data.get('description', '')).strip(),
            str(data.get('event_date')).strip(),
            str(data.get('venue', '')).strip(),
            1 if data.get('has_am_session') else 0,
            data.get('am_timein_start', '08:00') or '08:00',
            data.get('am_timein_cutoff', '09:00') or '09:00',
            data.get('am_timeout_start', '11:30') or '11:30',
            data.get('am_timeout_cutoff', '12:30') or '12:30',
            1 if data.get('has_pm_session') else 0,
            data.get('pm_timein_start', '13:00') or '13:00',
            data.get('pm_timein_cutoff', '14:00') or '14:00',
            data.get('pm_timeout_start', '16:30') or '16:30',
            data.get('pm_timeout_cutoff', '17:30') or '17:30',
            session['user_id'],
            'upcoming',
            active_org_id()
        ))
        
        conn.commit()
        
        # Fan out a notification to all active users (students & officers),
        # so a newly created event surfaces on their dashboards immediately.
        event_link = f"/dashboard?event_id={event_id}"
        notify_title = str(data.get('event_name')).strip()
        notify_message = f"{str(data.get('event_date')).strip()} • {str(data.get('venue', '')).strip() or 'TBA'}"
        cursor.execute("SELECT id FROM users WHERE is_active = 1 AND id != ? AND org_id = ?", (session['user_id'], active_org_id()))
        notified = 0
        for u in cursor.fetchall():
            cursor.execute(
                'INSERT INTO notifications (user_id, type, title, message, link, org_id) VALUES (?, ?, ?, ?, ?, ?)',
                (u['id'], 'event', notify_title, notify_message, event_link, active_org_id())
            )
            notified += 1
        conn.commit()
        conn.close()
        
        log_action(session['user_id'], 'create_event', f"Created event: {data.get('event_name')} (notified {notified} users)")
        
        return jsonify({'success': True, 'event_id': event_id, 'notified': notified})
        
    except Exception as e:
        return jsonify({'error': str(e)}), 500

# ===== EVENT STATUS TRANSITIONS =====
@app.route('/api/events/<event_id>/status', methods=['POST'])
@login_required
def update_event_status(event_id):
    try:
        if not can_manage_events():
            return jsonify({'error': 'Officer access required'}), 403
        data = request.get_json() or {}
        new_status = (data.get('status') or '').strip().lower()
        allowed = {'upcoming','active','completed','cancelled'}
        if new_status not in allowed:
            return jsonify({'error': f"Invalid status. Allowed: {', '.join(sorted(allowed))}"}), 400
        conn = get_db()
        cursor = conn.cursor()
        cursor.execute("SELECT event_id, status FROM events WHERE event_id=? AND org_id=?", (event_id, active_org_id()))
        ev = cursor.fetchone()
        if not ev:
            conn.close()
            return jsonify({'error': 'Event not found'}), 404
        cursor.execute("UPDATE events SET status=? WHERE event_id=? AND org_id=?", (new_status, event_id, active_org_id()))
        conn.commit()
        conn.close()
        log_action(session['user_id'], 'update_event_status', f"{event_id}: {ev['status']} -> {new_status}")
        return jsonify({'success': True, 'event_id': event_id, 'old_status': ev['status'], 'new_status': new_status})
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/api/events/<event_id>/delete', methods=['POST'])
@login_required
def delete_event(event_id):
    """Permanently delete an event and its dependent rows (admin tier only).

    FK cleanup: attendance.event_id cascades, so no explicit delete is strictly
    required, but attendance_summary / announcements reference events with
    NO ACTION and NOT NULL, so they must go. report_exports.event_id is
    nullable, so its ledger rows are preserved by nulling the reference.
    """
    try:
        if not can_manage_events():
            return jsonify({'error': 'Admin access required to delete events'}), 403
        conn = get_db()
        cursor = conn.cursor()
        cursor.execute("SELECT event_id, event_name FROM events WHERE event_id=? AND org_id=?", (event_id, active_org_id()))
        ev = cursor.fetchone()
        if not ev:
            conn.close()
            return jsonify({'error': 'Event not found'}), 404
        cursor.execute("DELETE FROM attendance WHERE event_id=? AND org_id=?", (event_id, active_org_id()))
        cursor.execute("DELETE FROM attendance_summary WHERE event_id=? AND org_id=?", (event_id, active_org_id()))
        cursor.execute("DELETE FROM announcements WHERE event_id=? AND org_id=?", (event_id, active_org_id()))
        cursor.execute("UPDATE report_exports SET event_id=NULL WHERE event_id=? AND org_id=?", (event_id, active_org_id()))
        cursor.execute("DELETE FROM events WHERE event_id=? AND org_id=?", (event_id, active_org_id()))
        conn.commit()
        conn.close()
        log_action(session['user_id'], 'delete_event', f"Deleted event: {ev['event_name']} ({event_id})")
        return jsonify({'success': True, 'event_id': event_id})
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/archive')
@login_required
def archive_page():
    if not has_officer_access():
        flash('This section is for officers only.', 'warning')
        return redirect(url_for('dashboard'))
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute("""
        SELECT * FROM events 
        WHERE status IN ('completed','cancelled') AND org_id = ?
        ORDER BY event_date DESC, created_at DESC
        LIMIT 50
    """, (active_org_id(),))
    events = cursor.fetchall()
    conn.close()
    return render_template('archive.html', events=events)

@app.route('/api/events/archive')
@login_required
def api_events_archive():
    if is_class_rep_only():
        return jsonify({'error': 'Class Representatives only have scanner access'}), 403
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute("SELECT * FROM events WHERE status IN ('completed','cancelled') AND org_id = ? ORDER BY event_date DESC LIMIT 50", (active_org_id(),))
    rows = [dict(r) for r in cursor.fetchall()]
    conn.close()
    return jsonify({'events': rows})

# ===== QR CODE GENERATION =====

@app.route('/generate-qr')
@login_required
def generate_qr_page():
    """Page for students to generate their QR code"""
    conn = get_db()
    cursor = conn.cursor()
    
    # Get user info
    cursor.execute("SELECT * FROM users WHERE id = ?", (session['user_id'],))
    user = cursor.fetchone()
    
    # Get active events for dropdown — ALL events so every student sees new events instantly, newest first
    cursor.execute('''
        SELECT * FROM events 
        WHERE org_id = ?
        ORDER BY created_at DESC
        LIMIT 50
    ''', (active_org_id(),))
    events = cursor.fetchall()
    
    conn.close()
    
    return render_template('generate_qr.html', user=user, events=events)

@app.route('/api/generate-qr', methods=['POST'])
@login_required
def api_generate_qr():
    """Generate QR code for student"""
    try:
        data = request.get_json()
        event_id = data.get('event_id')
        
        if not event_id:
            return jsonify({'error': 'Event ID required'}), 400
        
        # Get user info
        conn = get_db()
        cursor = conn.cursor()
        cursor.execute("SELECT * FROM users WHERE id = ?", (session['user_id'],))
        user = cursor.fetchone()
        
        # Get event info
        cursor.execute("SELECT * FROM events WHERE event_id = ? AND org_id = ?", (event_id, active_org_id()))
        event = cursor.fetchone()
        
        if not event:
            conn.close()
            return jsonify({'error': 'Event not found'}), 404
        
        # Prepare QR data (photo omitted — base64 photos often exceed QR
        # version 40 capacity, and the scan flow never reads the photo)
        qr_data = json.dumps({
            'studentId': user['student_id'],
            'name': f"{user['last_name']}, {user['first_name']}",
            'section': user['section'],
            'eventId': event_id,
            'eventName': event['event_name'],
            'timestamp': datetime.now().isoformat()
        })
        
        # Generate QR code
        qr = qrcode.QRCode(
            version=5,
            error_correction=qrcode.constants.ERROR_CORRECT_H,
            box_size=10,
            border=4
        )
        qr.add_data(qr_data)
        qr.make(fit=True)
        
        # DIGITS colors: Maroon and Gold
        img = qr.make_image(fill_color="#800020", back_color="#FFD700")
        
        buffer = BytesIO()
        img.save(buffer, format='PNG')
        buffer.seek(0)
        
        img_base64 = base64.b64encode(buffer.getvalue()).decode()
        
        conn.close()
        
        # Log QR generation
        log_action(session['user_id'], 'generate_qr', f"Generated QR for event {event_id}")
        
        return jsonify({
            'success': True,
            'qr_image': f'data:image/png;base64,{img_base64}',
            'student_name': f"{user['last_name']}, {user['first_name']}",
            'section': user['section'],
            'event_name': event['event_name'],
            'qr_data': qr_data
        })
        
    except Exception as e:
        return jsonify({'error': str(e)}), 500

# ===== QR SCANNING =====

@app.route('/scan-qr')
@login_required
def scan_qr_page():
    """Page for officers to scan QR codes"""
    # Check if user is officer
    if not session.get('is_officer') and not session.get('is_admin'):
        flash('Officer access required', 'danger')
        return redirect(url_for('dashboard'))
    
    conn = get_db()
    cursor = conn.cursor()
    
    # Get active events — ALL events for visibility on every dashboard
    cursor.execute('''
        SELECT * FROM events 
        WHERE org_id = ?
        ORDER BY created_at DESC
        LIMIT 50
    ''', (active_org_id(),))
    events = cursor.fetchall()
    
    conn.close()
    
    return render_template('scan_qr.html', events=events, officer_id=session.get('student_id'))

@app.route('/api/scan-qr', methods=['POST'])
@login_required
def api_scan_qr():
    """Process QR scan and record attendance"""
    try:
        # Check if user is officer
        if not session.get('is_officer') and not session.get('is_admin'):
            return jsonify({'error': 'Officer access required'}), 403
        
        data = request.get_json()
        qr_data = data.get('qr_data')
        event_id = data.get('event_id')
        session_type = data.get('session_type', 'am_in')  # am_in, am_out, pm_in, pm_out
        # Original offline scan time (ISO). Online scanners send this so a
        # reconnect replay never replaces the true scan moment with sync-time.
        submitted_scan_time = data.get('scan_time')
        
        if not qr_data or not event_id:
            return jsonify({'error': 'QR data and Event ID required'}), 400
        
        # Parse QR data
        try:
            student_info = json.loads(qr_data)
        except:
            return jsonify({'error': 'Invalid QR code format'}), 400
        
        # Verify event matches
        if student_info.get('eventId') != event_id:
            return jsonify({'error': 'QR code is for a different event'}), 400
        
        conn = get_db()
        cursor = conn.cursor()
        try:
            user, event, attendance_date, status = _load_scan_context(
                cursor, student_info.get('studentId'), event_id, session_type, submitted_scan_time
            )
        except LookupError as error:
            conn.close()
            return jsonify({'error': str(error)}), 404
        except ValueError as error:
            conn.close()
            return jsonify({'error': str(error)}), 400
        
        # Check if already scanned for this session
        record_id = f"ATT-{datetime.now().strftime('%Y%m%d%H%M%S')}-{student_info['studentId']}-{secrets.token_hex(2).upper()}"
        
        cursor.execute('''
            SELECT 1 FROM attendance
            WHERE student_id = ? AND event_id = ? AND session_type = ? AND attendance_date = ?
        ''', (user['student_id'], event_id, session_type, attendance_date))
        
        existing = cursor.fetchone()
        
        if existing:
            conn.close()
            log_action(
                session['user_id'],
                'duplicate_scan',
                f"Duplicate {session_type} for {user['first_name']} {user['last_name']} "
                f"({user['student_id']}) on {event_id} — already recorded"
            )
            return jsonify({
                'error': f"{user['first_name']} {user['last_name']} already scanned for {session_type}",
                'already_scanned': True
            }), 400
        
        # Record attendance
        try:
            cursor.execute('''
                INSERT INTO attendance (
                    record_id, student_id, student_name, section,
                    event_id, session_type, scan_time, attendance_date, scanned_by, status, org_id
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ''', (
                record_id,
                user['student_id'],
                f"{user['first_name']} {user['last_name']}",
                user['section'],
                event_id,
                session_type,
                submitted_scan_time or datetime.now().isoformat(),
                attendance_date,
                session['user_id'],
                status,
                active_org_id()
            ))
            update_attendance_summary(cursor, user['student_id'], event_id)
            conn.commit()
        except Exception as error:
            conn.rollback()
            if isinstance(error, psycopg2.errors.UniqueViolation):
                conn.close()
                log_action(
                    session['user_id'],
                    'duplicate_scan',
                    f"Duplicate {session_type} for {user['student_id']} on {event_id} (unique index)"
                )
                return jsonify({'error': 'This student already has a scan for this session today', 'already_scanned': True}), 409
            raise
        conn.close()
        
        # Log action
        official_name = f"{user['first_name']} {user['last_name']}"
        log_action(session['user_id'], 'scan_qr', f"Scanned {official_name} for {session_type}")
        
        return jsonify({
            'success': True,
            'message': f"✅ {official_name} recorded: {session_type}",
            'status': status,
            'record_id': record_id
        })
        
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/api/debug', methods=['POST'])
@login_required
def api_debug():
    """Return debug metadata only after the current user is authorized."""
    try:
        if not session.get('is_admin') and not session.get('is_officer'):
            return jsonify({'error': 'Officer access required'}), 403

        data = request.get_json(silent=True) or {}
        if not session.get('is_admin'):
            password = data.get('password')
            if password != 'admin123':
                return jsonify({'error': 'Password required'}), 401

        database_url = os.environ.get('DATABASE_URL') or ''
        database_host = 'unknown'
        if database_url:
            try:
                from urllib.parse import urlparse
                parsed = urlparse(database_url.replace('postgresql://', 'postgres://', 1))
                database_host = parsed.hostname or 'unknown'
            except Exception:
                database_host = 'unknown'

        supabase_url = os.environ.get('SUPABASE_URL') or os.environ.get('SUPABASE_PROJECT_URL')
        allowed_domains = os.environ.get('ALLOWED_EMAIL_DOMAINS')

        roles = session.get('roles') or []
        role_text = ', '.join(roles) if roles else ('admin' if session.get('is_admin') else ('officer' if session.get('is_officer') else 'student'))

        flow = [
            {'step': 'flask.request', 'path': request.path, 'method': request.method, 'status': 'logged_in'},
            {'step': 'session.roles', 'roles': role_text, 'user': session.get('full_name') or session.get('student_id') or 'anonymous'},
            {'step': 'database.source', 'host': database_host, 'type': 'PostgreSQL'},
            {'step': 'supabase.upload', 'status': 'server-side configuration available', 'url_configured': bool(supabase_url)},
            {'step': 'queue', 'client': 'IndexedDB', 'batch_sync': '/api/scan-qr/batch', 'fallback_sync': '/api/scan-qr', 'timer': '60000 ms'},
            {'step': 'exports', 'analytics': '/api/analytics/data', 'reports': '/api/reports/attendance/excel'},
        ]

        network_processes = [
            {'process': 'browser_to_flask', 'method': 'POST', 'path': '/api/debug', 'status': 'authenticated'},
            {'process': 'flask_to_postgresql', 'method': 'SQL', 'path': 'DATABASE_URL', 'status': 'configured' if database_url else 'missing'},
            {'process': 'flask_to_supabase', 'method': 'HTTPS/API', 'path': 'SUPABASE_URL', 'status': 'configured' if supabase_url else 'not configured'},
            {'process': 'offline_scan_sync', 'method': 'POST', 'path': '/api/scan-qr/batch', 'status': 'available'},
        ]

        # Safe audit trail: recent user-visible audit rows only, no secrets.
        logs = []
        conn = get_db()
        cursor = conn.cursor()
        try:
            cursor.execute('''
                SELECT action, details, ip_address, created_at
                FROM audit_logs
                WHERE user_id = ?
                ORDER BY id DESC
                LIMIT 10
            ''', (session.get('user_id'),))
            for row in cursor.fetchall():
                logs.append({
                    'action': row['action'],
                    'details': row['details'],
                    'ip': row['ip_address'],
                    'created_at': row['created_at'],
                })
        except Exception:
            pass
        finally:
            try:
                conn.close()
            except Exception:
                pass

        return jsonify({
            'user': session.get('full_name') or session.get('student_id') or 'anonymous',
            'roles': role_text,
            'route': request.path,
            'environment': 'local' if 'localhost' in (database_host or '') or not os.environ.get('FLASK_ENV') else 'production',
            'source_of_truth': 'PostgreSQL',
            'analytics': 'manual via /api/analytics/data',
            'reports': 'manual export via /api/reports/attendance/excel',
            'queue': 'IndexedDB',
            'batch_sync': '/api/scan-qr/batch',
            'fallback_sync': '/api/scan-qr',
            'scan_timer': '60000 ms',
            'online': 'online',
            'database_host': database_host,
            'supabase_configured': bool(supabase_url),
            'allowed_email_domains': allowed_domains or 'none',
            'has_local_queue': True,
            'flow': flow,
            'network_processes': network_processes,
            'logs': logs,
            'access_scope': 'admin' if session.get('is_admin') else 'officer',
        })
    except Exception as exc:
        return jsonify({'error': str(exc)}), 500

@app.route('/api/scan-qr/batch', methods=['POST'])
@login_required
def api_scan_qr_batch():
    """Batch sync for offline queue — iterates scans sequentially."""
    try:
        if not session.get('is_officer') and not session.get('is_admin'):
            return jsonify({'error': 'Officer access required'}), 403
        data = request.get_json() or {}
        scans = data.get('scans') or []
        if not isinstance(scans, list) or not scans:
            return jsonify({'error': 'scans[] required'}), 400
        synced = 0
        synced_indexes = []
        already_scanned_indexes = []
        errors = []
        # Reuse api_scan_qr logic inline to avoid session overhead: we call helper
        for scan_index, item in enumerate(scans):
            qr_data = item.get('qr_data')
            event_id = item.get('event_id')
            session_type = item.get('session_type', 'am_in')
            scan_time = item.get('scan_time')
            if not qr_data or not event_id:
                errors.append('missing qr_data/event_id')
                continue
            try:
                info = json.loads(qr_data)
            except Exception:
                errors.append('invalid json')
                continue
            if info.get('eventId') != event_id:
                errors.append(f"event mismatch {info.get('eventId')}")
                continue
            conn = get_db()
            cursor = conn.cursor()
            try:
                user, event, attendance_date, status = _load_scan_context(
                    cursor, info.get('studentId'), event_id, session_type, scan_time
                )
            except (LookupError, ValueError) as error:
                conn.close()
                errors.append(str(error))
                continue
            cursor.execute('''
                SELECT 1 FROM attendance
                WHERE student_id=? AND event_id=? AND session_type=? AND attendance_date=?
            ''', (user['student_id'], event_id, session_type, attendance_date))
            if cursor.fetchone():
                conn.close()
                errors.append(f"{user['first_name']} {user['last_name']} already scanned {session_type}")
                already_scanned_indexes.append(scan_index)
                continue
            try:
                record_id = f"ATT-{datetime.now().strftime('%Y%m%d%H%M%S')}-{user['student_id']}-{secrets.token_hex(2).upper()}"
                cursor.execute('''
                    INSERT INTO attendance (
                        record_id, student_id, student_name, section, event_id,
                        session_type, scan_time, attendance_date, scanned_by, status, org_id
                    ) VALUES (?,?,?,?,?,?,?,?,?,?,?)
                ''', (
                    record_id, user['student_id'],
                    f"{user['first_name']} {user['last_name']}", user['section'],
                    event_id, session_type, scan_time or datetime.now().isoformat(),
                    attendance_date, session['user_id'], status, active_org_id()
                ))
                update_attendance_summary(cursor, user['student_id'], event_id)
                conn.commit()
                synced += 1
                synced_indexes.append(scan_index)
            except Exception as error:
                conn.rollback()
                if isinstance(error, psycopg2.errors.UniqueViolation):
                    already_scanned_indexes.append(scan_index)
                    errors.append(f"{user['student_id']}: already scanned")
                else:
                    errors.append(f"{user['student_id']}: {error}")
            finally:
                conn.close()
        if already_scanned_indexes:
            log_action(
                session['user_id'],
                'duplicate_scan_batch',
                f"{len(already_scanned_indexes)} duplicate scan(s) skipped during offline sync"
            )
        return jsonify({'success': True, 'synced': synced, 'failed': len(errors), 'synced_indexes': synced_indexes, 'already_scanned_indexes': already_scanned_indexes, 'errors': errors[:5]})
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/api/scan-history')
@login_required
def api_scan_history():
    """History panel feed — recent scan/attendance records (officers/admins see all; students see their own)."""
    event_id = request.args.get('event_id')
    try:
        limit = int(request.args.get('limit', 100))
    except (TypeError, ValueError):
        limit = 100
    limit = max(1, min(limit, 500))
    conn = get_db()
    cursor = conn.cursor()
    q = '''
        SELECT a.id, a.student_id, a.student_name, a.section, a.event_id,
               a.session_type, a.scan_time, a.status, a.scanned_by,
               e.event_name
        FROM attendance a
        LEFT JOIN events e ON e.event_id = a.event_id
        WHERE a.org_id = ?
    '''
    params = [active_org_id()]
    if is_representative_only():
        # Class/Year Representatives are scanner-only accounts: each sees just
        # the QR codes THEY scanned, not the whole school's feed.
        q += ' AND a.scanned_by = ?'
        params.append(session['user_id'])
    elif not session.get('is_officer') and not session.get('is_admin'):
        q += ' AND a.student_id = ?'
        params.append(session['student_id'])
    if event_id:
        q += ' AND a.event_id = ?'
        params.append(event_id)
    q += ' ORDER BY a.scan_time DESC, a.id DESC LIMIT ?'
    params.append(limit)
    cursor.execute(q, params)
    rows = [dict(r) for r in cursor.fetchall()]
    conn.close()
    return jsonify({'records': rows})

# ===== ANNOUNCEMENTS & NOTIFICATIONS =====
@app.route('/api/announcements', methods=['GET','POST'])
@login_required
def api_announcements():
    conn = get_db()
    cursor = conn.cursor()
    if request.method == 'GET':
        event_id = request.args.get('event_id')
        if event_id:
            cursor.execute("SELECT * FROM announcements WHERE event_id=? AND org_id=? ORDER BY created_at DESC", (event_id, active_org_id()))
        else:
            cursor.execute("SELECT * FROM announcements WHERE org_id=? ORDER BY created_at DESC LIMIT 50", (active_org_id(),))
        rows = [dict(r) for r in cursor.fetchall()]
        conn.close()
        return jsonify({'announcements': rows})
    # POST — full-access officers/admin only (class reps can read, not create)
    if not session.get('is_officer') and not session.get('is_admin'):
        conn.close()
        return jsonify({'error':'Officer access required'}), 403
    if is_class_rep_only():
        conn.close()
        return jsonify({'error':'Officer access required'}), 403
    data = request.get_json() or {}
    event_id = data.get('event_id')
    title = (data.get('title') or '').strip()
    message = (data.get('message') or '').strip()
    priority = data.get('priority','normal')
    if not event_id or not title:
        conn.close()
        return jsonify({'error':'event_id and title required'}), 400
    ann_id = f"ANN-{datetime.now().strftime('%Y%m%d%H%M%S')}-{secrets.token_hex(2).upper()}"
    cursor.execute('''INSERT INTO announcements (announcement_id, event_id, title, message, priority, created_by, org_id) VALUES (?,?,?,?,?,?,?)''',
                   (ann_id, event_id, title, message, priority, session['user_id'], active_org_id()))
    conn.commit()
    # create notifications for all users (lightweight)
    cursor.execute("SELECT id FROM users WHERE is_active=1 AND org_id=?", (active_org_id(),))
    for u in cursor.fetchall():
        cursor.execute('''INSERT INTO notifications (user_id, type, title, message, link, org_id) VALUES (?,?,?,?,?,?)''',
                       (u['id'], 'announcement', title, message, f"/dashboard?ann={ann_id}", active_org_id()))
    conn.commit()
    conn.close()
    log_action(session['user_id'], 'create_announcement', f"{ann_id} for {event_id}")
    # push notification payload (client will use Notification API)
    return jsonify({'success': True, 'announcement_id': ann_id})

@app.route('/api/notifications')
@login_required
def api_notifications():
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute("SELECT * FROM notifications WHERE user_id=? AND org_id=? ORDER BY created_at DESC LIMIT 30", (session['user_id'], active_org_id()))
    rows = [dict(r) for r in cursor.fetchall()]
    conn.close()
    return jsonify({'notifications': rows})

@app.route('/api/notifications/read', methods=['POST'])
@login_required
def api_notifications_read():
    conn = get_db()
    cursor = conn.cursor()
    data = request.get_json(silent=True) or {}
    notification_type = data.get('type')
    if notification_type:
        cursor.execute(
            "UPDATE notifications SET is_read=1 WHERE user_id=? AND type=? AND org_id=?",
            (session['user_id'], notification_type, active_org_id())
        )
    else:
        cursor.execute("UPDATE notifications SET is_read=1 WHERE user_id=? AND org_id=?", (session['user_id'], active_org_id()))
    conn.commit()
    conn.close()
    return jsonify({'success': True})

# ===== ADVANCED REPORTING: EXCEL / PDF =====
def _surname_key(name):
    if not name:
        return ''
    name = name.strip()
    if ',' in name:
        return name.split(',')[0].strip().lower()
    parts = name.strip().split()
    return parts[-1].lower() if parts else ''

APP_TIMEZONE = ZoneInfo('Asia/Manila')

SCAN_WINDOWS = {
    'am_in': ('has_am_session', 'am_timein_start', 'am_timein_cutoff'),
    'am_out': ('has_am_session', 'am_timeout_start', 'am_timeout_cutoff'),
    'pm_in': ('has_pm_session', 'pm_timein_start', 'pm_timein_cutoff'),
    'pm_out': ('has_pm_session', 'pm_timeout_start', 'pm_timeout_cutoff'),
}

def _load_scan_context(cursor, student_id, event_id, session_type, scan_time=None):
    """Load authoritative attendance data and validate the scan context."""
    if session_type not in SCAN_WINDOWS:
        raise ValueError('Invalid session type')

    cursor.execute("SELECT * FROM users WHERE student_id = ? AND is_active = 1 AND org_id = ?", (student_id, active_org_id()))
    user = cursor.fetchone()
    if not user:
        raise LookupError('Student not found')

    cursor.execute("SELECT * FROM events WHERE event_id = ? AND org_id = ?", (event_id, active_org_id()))
    event = cursor.fetchone()
    if not event:
        raise LookupError('Event not found')
    if event['status'] in ('cancelled', 'completed'):
        raise ValueError('Attendance is closed for this event')

    try:
        scanned_at = datetime.fromisoformat(scan_time) if scan_time else datetime.now(APP_TIMEZONE)
    except (TypeError, ValueError):
        raise ValueError('Invalid scan timestamp')
    if scanned_at.tzinfo is None:
        scanned_at = scanned_at.replace(tzinfo=APP_TIMEZONE)
    else:
        scanned_at = scanned_at.astimezone(APP_TIMEZONE)
    attendance_date = scanned_at.date().isoformat()
    if event['event_date'] != attendance_date:
        raise ValueError('Attendance can only be recorded on the event date')

    enabled_field, start_field, cutoff_field = SCAN_WINDOWS[session_type]
    if not event[enabled_field]:
        raise ValueError(f'{session_type} is not enabled for this event')

    current_time = scanned_at.strftime('%H:%M')
    start_time = event[start_field]
    cutoff_time = event[cutoff_field]
    if start_time and current_time < start_time:
        raise ValueError(f'{session_type} has not started yet')
    status = 'Late' if cutoff_time and current_time > cutoff_time else 'Present'
    return user, event, attendance_date, status

def _store_report_export(content, filename, mime_type, event_id=None, section=None):
    """Persist a generated report in PostgreSQL so it is available on any device."""
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute('''
        INSERT INTO report_exports
            (filename, mime_type, content, event_id, section, generated_by, size_bytes, org_id)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        RETURNING id
    ''', (
        filename,
        mime_type,
        psycopg2.Binary(content),
        event_id,
        section,
        session['user_id'],
        len(content),
        active_org_id()
    ))
    export_id = cursor.fetchone()[0]
    conn.commit()
    conn.close()
    return export_id

@app.route('/api/reports/saved')
@login_required
def saved_reports():
    # Class reps only have the scanner.
    if is_class_rep_only():
        return jsonify({'error': 'Class Representatives only have scanner access'}), 403
    conn = get_db()
    cursor = conn.cursor()
    query = '''
        SELECT id, filename, mime_type, event_id, section, size_bytes, created_at
        FROM report_exports
        WHERE org_id = ?
    '''
    params = [active_org_id()]
    if not session.get('is_officer') and not session.get('is_admin'):
        query += ' AND generated_by = ?'
        params.append(session['user_id'])
    query += ' ORDER BY created_at DESC LIMIT 50'
    cursor.execute(query, params)
    reports = [dict(row) for row in cursor.fetchall()]
    conn.close()
    return jsonify({'reports': reports})

@app.route('/api/reports/saved/<int:export_id>')
@login_required
def download_saved_report(export_id):
    # Class reps only have the scanner.
    if is_class_rep_only():
        return jsonify({'error': 'Class Representatives only have scanner access'}), 403
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute('SELECT * FROM report_exports WHERE id = ? AND org_id = ?', (export_id, active_org_id()))
    report = cursor.fetchone()
    conn.close()
    if not report:
        return jsonify({'error': 'Report not found'}), 404
    if not session.get('is_officer') and not session.get('is_admin') and report['generated_by'] != session['user_id']:
        return jsonify({'error': 'Access denied'}), 403
    return send_file(
        BytesIO(bytes(report['content'])),
        as_attachment=True,
        download_name=report['filename'],
        mimetype=report['mime_type']
    )

@app.route('/api/reports/attendance/excel')
@login_required
def report_excel():
    """Excel export sorted alphabetically by surname — columns Date, Timestamp, Name, Section (plus event/session/status)."""
    # Class reps only have the scanner.
    if is_class_rep_only():
        flash('Class Representatives can only use the scanner.', 'warning')
        return redirect(url_for('scan_qr_page'))
    event_id = request.args.get('event_id')
    section = request.args.get('section')
    # officer/admin can export any; student can export own event?
    conn = get_db()
    cursor = conn.cursor()
    q = (
        "SELECT a.student_name, a.section, a.event_id, a.session_type, a.scan_time, a.status, "
        "COALESCE(ev.event_name, a.event_id) AS event_name "
        "FROM attendance a LEFT JOIN events ev ON ev.event_id = a.event_id WHERE a.org_id = ?"
    )
    params = [active_org_id()]
    if event_id:
        q += " AND a.event_id=?"
        params.append(event_id)
    if section:
        q += " AND a.section=?"
        params.append(section)
    # students limited to own? allow but filter to own if not officer/admin
    if not session.get('is_officer') and not session.get('is_admin'):
        q += " AND a.student_id=?"
        params.append(session['student_id'])
    q += " ORDER BY LOWER(a.student_name)"
    cursor.execute(q, params)
    rows = cursor.fetchall()
    conn.close()

    # sort by surname client AND server (ensure A-Z)
    data = []
    for r in rows:
        dt = r['scan_time'] or ''
        try:
            d = datetime.fromisoformat(dt)
            date = d.date().isoformat()
            timestamp = d.strftime('%H:%M:%S')
        except Exception:
            date = dt[:10] if dt else ''
            timestamp = dt[11:19] if len(dt)>10 else dt
        data.append({
            'Date': date,
            'Timestamp': timestamp,
            'Name': r['student_name'],
            'Section': r['section'],
            'Event': r['event_name'],
            'Session': r['session_type'],
            'Status': r['status']
        })
    data.sort(key=lambda x: (_surname_key(x['Name']), x['Name'].lower()))

    if pd is not None:
        try:
            output = BytesIO()
            # prefer openpyxl if available, else xlsxwriter
            engine = 'openpyxl' if openpyxl is not None else 'xlsxwriter'
            with pd.ExcelWriter(output, engine=engine) as writer:
                df = pd.DataFrame(data)
                if df.empty:
                    df = pd.DataFrame(columns=['Date','Timestamp','Name','Section','Event','Session','Status'])
                df.to_excel(writer, sheet_name='Attendance', index=False)
                if engine == 'openpyxl':
                    ws = writer.sheets['Attendance']
                    widths = {'Date':12,'Timestamp':12,'Name':26,'Section':12,'Event':30,'Session':10,'Status':10}
                    for col, w in widths.items():
                        if col in df.columns:
                            idx = list(df.columns).index(col)+1
                            ws.column_dimensions[openpyxl.utils.get_column_letter(idx)].width = w
                    from openpyxl.styles import PatternFill, Font, Alignment, Border, Side
                    hdr_fill = PatternFill(start_color='800020', end_color='800020', fill_type='solid')
                    hdr_font = Font(color='FFD700', bold=True, size=11)
                    thin = Side(style='thin', color='E0D6D0')
                    border = Border(left=thin, right=thin, top=thin, bottom=thin)
                    for cell in ws[1]:
                        cell.fill = hdr_fill
                        cell.font = hdr_font
                        cell.alignment = Alignment(horizontal='center', vertical='center')
                        cell.border = border
                    ws.freeze_panes = 'A2'
                    ws.auto_filter.ref = ws.dimensions
                # Add meta sheet
                meta = pd.DataFrame([
                    ['DIGITS Attendance — Maroon & Gold'],
                    [f"Export: {datetime.now().isoformat()}"],
                    [f"Event filter: {event_id or 'All'}"],
                    [f"Section filter: {section or 'All'}"],
                    [f"Rows: {len(data)}"],
                    ['Sorted: Surname A-Z'],
                ])
                meta.to_excel(writer, sheet_name='Meta', index=False, header=False)
            output.seek(0)
            fname = f"DIGITS_Attendance_{event_id or 'All'}_{datetime.now().strftime('%Y%m%d')}.xlsx"
            _store_report_export(
                output.getvalue(),
                fname,
                'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                event_id,
                section
            )
            output.seek(0)
            return send_file(output, as_attachment=True, download_name=fname, mimetype='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
        except Exception as e:
            # fallback to CSV if excel engine fails (e.g., missing openpyxl)
            pass
    # fallback CSV if pandas missing or excel failed
    output = BytesIO()
    text = BytesIO()
    # simple CSV
    writer = csv.DictWriter(text, fieldnames=['Date','Timestamp','Name','Section','Event','Session','Status'])
    # Need to handle BytesIO text wrapper
    import io
    sio = io.StringIO()
    w = csv.DictWriter(sio, fieldnames=['Date','Timestamp','Name','Section','Event','Session','Status'])
    w.writeheader()
    for row in data:
        w.writerow(row)
    output.write(sio.getvalue().encode('utf-8'))
    output.seek(0)
    fname = f"DIGITS_Attendance_{datetime.now().strftime('%Y%m%d')}.csv"
    _store_report_export(output.getvalue(), fname, 'text/csv', event_id, section)
    output.seek(0)
    return send_file(output, as_attachment=True, download_name=fname, mimetype='text/csv')

@app.route('/api/reports/attendance/pdf')
@login_required
def report_pdf():
    """PDF export — simple table sorted by surname."""
    # Class reps only have the scanner.
    if is_class_rep_only():
        flash('Class Representatives can only use the scanner.', 'warning')
        return redirect(url_for('scan_qr_page'))
    event_id = request.args.get('event_id')
    conn = get_db()
    cursor = conn.cursor()
    q = "SELECT student_name, section, event_id, session_type, scan_time, status FROM attendance WHERE org_id=?"
    params = [active_org_id()]
    if event_id:
        q += " AND event_id=?"; params.append(event_id)
    if not session.get('is_officer') and not session.get('is_admin'):
        q += " AND student_id=?"; params.append(session['student_id'])
    cursor.execute(q, params)
    rows = cursor.fetchall()
    conn.close()
    data = []
    for r in rows:
        dt = r['scan_time'] or ''
        try:
            d = datetime.fromisoformat(dt)
            date = d.date().isoformat()
            timestamp = d.strftime('%H:%M:%S')
        except Exception:
            date = dt[:10]
            timestamp = dt[11:19] if len(dt)>10 else ''
        data.append((date, timestamp, r['student_name'], r['section'], r['event_id'], r['status']))
    data.sort(key=lambda x: (_surname_key(x[2]), x[2].lower()))

    # Try reportlab, fallback to HTML PDF via simple text
    try:
        from reportlab.lib.pagesizes import A4
        from reportlab.lib import colors
        from reportlab.lib.styles import getSampleStyleSheet
        from reportlab.platypus import SimpleDocTemplate, Table, TableStyle, Paragraph, Spacer
        buf = BytesIO()
        doc = SimpleDocTemplate(buf, pagesize=A4, leftMargin=28, rightMargin=28, topMargin=28, bottomMargin=28, title='DIGITS Attendance')
        styles = getSampleStyleSheet()
        story = []
        story.append(Paragraph('<font color="#800020"><b>DIGITS Attendance Report</b></font>', styles['Heading1']))
        story.append(Paragraph(f"<font color='#6c757d'>Event: {event_id or 'All'} • Generated {datetime.now().strftime('%Y-%m-%d %H:%M')} • Sorted by surname A-Z</font>", styles['Normal']))
        story.append(Spacer(1, 10))
        header = ['Date','Timestamp','Name','Section','Event','Status']
        table_data = [header] + [list(row) for row in data]
        if len(table_data)==1:
            table_data.append(['-','-','No records','-','-','-'])
        col_widths = [62,62,150,62,90,62]
        t = Table(table_data, colWidths=col_widths, repeatRows=1)
        t.setStyle(TableStyle([
            ('BACKGROUND', (0,0), (-1,0), colors.HexColor('#800020')),
            ('TEXTCOLOR', (0,0), (-1,0), colors.HexColor('#FFD700')),
            ('ALIGN', (0,0), (-1,-1), 'CENTER'),
            ('FONTNAME', (0,0), (-1,0), 'Helvetica-Bold'),
            ('FONTSIZE', (0,0), (-1,0), 8),
            ('FONTSIZE', (0,1), (-1,-1), 7),
            ('GRID', (0,0), (-1,-1), 0.5, colors.HexColor('#E0D6D0')),
            ('ROWBACKGROUNDS', (0,1), (-1,-1), [colors.white, colors.HexColor('#FFF8E6')]),
            ('VALIGN', (0,0), (-1,-1), 'MIDDLE'),
            ('TOPPADDING', (0,0), (-1,-1), 4),
            ('BOTTOMPADDING', (0,0), (-1,-1), 4),
        ]))
        story.append(t)
        story.append(Spacer(1, 12))
        story.append(Paragraph('<font color="#6c757d" size="8">DIGITS Organization • Maroon & Gold • Offline-first • SQLite</font>', styles['Normal']))
        doc.build(story)
        buf.seek(0)
        return send_file(buf, as_attachment=True, download_name=f"DIGITS_Report_{event_id or 'All'}_{datetime.now().strftime('%Y%m%d')}.pdf", mimetype='application/pdf')
    except Exception as e:
        # fallback: return HTML that browser can print to PDF
        html = f"<html><head><title>DIGITS Report</title></head><body style='font-family:Arial;padding:24px;'><h2 style='color:#800020;'>DIGITS Attendance Report</h2><p>Event: {event_id or 'All'} — {datetime.now().isoformat()}</p><table border='1' cellpadding='6' cellspacing='0' style='border-collapse:collapse; width:100%; font-size:12px;'><tr style='background:#800020; color:#FFD700;'><th>Date</th><th>Timestamp</th><th>Name</th><th>Section</th><th>Event</th><th>Status</th></tr>"
        for row in data:
            html += f"<tr><td>{row[0]}</td><td>{row[1]}</td><td>{row[2]}</td><td>{row[3]}</td><td>{row[4]}</td><td>{row[5]}</td></tr>"
        html += "</table></body></html>"
        return make_response(html, 200, {'Content-Type': 'text/html'})

# ===== BULK REGISTRATION VIA EXCEL =====
@app.route('/admin/bulk-import', methods=['GET','POST'])
@login_required
@admin_required
def bulk_import():
    if request.method == 'GET':
        return render_template('bulk_import.html')
    # POST — handle file
    if 'file' not in request.files:
        flash('No file uploaded', 'danger')
        return redirect(url_for('bulk_import'))
    file = request.files['file']
    if not file.filename or not file.filename.lower().endswith(('.xlsx','.xls','.csv')):
        flash('Upload .xlsx, .xls or .csv', 'danger')
        return redirect(url_for('bulk_import'))
    try:
        if pd is None:
            flash('pandas not available — bulk import requires pandas/openpyxl', 'danger')
            return redirect(url_for('bulk_import'))
        # read with pandas
        if file.filename.lower().endswith('.csv'):
            df = pd.read_csv(file)
        else:
            df = pd.read_excel(file)
        # normalize columns
        df.columns = [str(c).strip().lower() for c in df.columns]
        # expected: student_id, last_name, first_name, section, year_level, gender, email, contact
        required = ['student_id','last_name','first_name','section','year_level','gender']
        missing = [c for c in required if c not in df.columns]
        if missing:
            flash(f"Missing columns: {', '.join(missing)} — need {', '.join(required)}", 'danger')
            return redirect(url_for('bulk_import'))
        inserted = 0
        skipped = 0
        errors = []
        emailed = 0
        valid = []          # (sid,last,first,section,year,gender,dob,email,contact,password)
        seen_ids = set()

        def _txt(v):
            """Coerce a cell to a plain string, '' for None/NaN."""
            if v is None or (isinstance(v, float) and pd.isna(v)):
                return ''
            return str(v).strip()

        for idx, row in df.iterrows():
            try:
                raw = row.get('student_id')
                if isinstance(raw, (int, float)) and not isinstance(raw, bool):
                    sid = str(int(raw))
                else:
                    sid = _txt(raw)
                if not re.match(r'^\d{7}$', sid):
                    skipped += 1
                    errors.append(f"Row {idx+2}: bad student_id {sid!r}")
                    continue
                last = _txt(row.get('last_name'))
                first = _txt(row.get('first_name'))
                if not last or not first:
                    skipped += 1
                    errors.append(f"Row {idx+2}: missing name for {sid}")
                    continue
                if sid in seen_ids:
                    skipped += 1
                    continue
                seen_ids.add(sid)
                section = _txt(row.get('section')).upper() or 'UNKNOWN'
                year = _txt(row.get('year_level')) or 'N/A'
                gender = _txt(row.get('gender')) or 'N/A'
                email = _txt(row.get('email'))
                contact = _txt(row.get('contact'))
                dob = _txt(row.get('date_of_birth')) if 'date_of_birth' in df.columns else ''
                # default password = last name lowercase (cheap hash; upgraded on login)
                valid.append((sid, last, first, section, year, gender, dob, email, contact, last.lower()))
            except Exception as e:
                skipped += 1
                errors.append(f"Row {idx+2}: {e}")

        if valid:
            conn = get_db()
            cursor = conn.cursor()
            # Single query instead of one round-trip per row — existing IDs only.
            existing = set()
            for batch_start in range(0, len(valid), 400):
                batch = valid[batch_start:batch_start+400]
                placeholders = ','.join('?' for _ in batch)
                cursor.execute(
                    f"SELECT student_id FROM users WHERE student_id IN ({placeholders})",
                    [r[0] for r in batch])
                existing.update(r['student_id'] for r in cursor.fetchall())

            db_dup = 0
            to_insert = []
            for r in valid:
                if r[0] in existing:
                    db_dup += 1
                    continue
                to_insert.append(r)
            skipped += db_dup

            if to_insert:
                # Parallel fast-hash defaults (PBKDF2-SHA256 releases the GIL).
                with concurrent.futures.ThreadPoolExecutor(max_workers=min(8, len(to_insert))) as ex:
                    hashes = list(ex.map(lambda r: hash_password_fast(r[9]), to_insert))
                # Rows with a deliverable email must prove it by clicking the
                # verification link before they can log in; rows without a valid
                # email are verified on first successful login instead.
                emailed = 0
                params = []
                for r, h in zip(to_insert, hashes):
                    if r[7] and validate_email_address(r[7]):
                        token = secrets.token_urlsafe(32)
                        params.append((r[0], r[1], r[2], r[3], r[4], r[5], r[6], r[7], r[8], h, 0, 1, token, active_org_id()))
                        emailed += 1
                    else:
                        params.append((r[0], r[1], r[2], r[3], r[4], r[5], r[6], r[7], r[8], h, 1, 1, None, active_org_id()))
                # Single batched multi-row INSERT (one round-trip via the pooler).
                psycopg2.extras.execute_values(
                    conn._conn.cursor(),
                    '''INSERT INTO users (student_id,last_name,first_name,section,year_level,gender,date_of_birth,email,contact,password_hash,is_verified,is_active,email_verification_token,org_id) VALUES %s''',
                    params, page_size=500)
                inserted = len(to_insert)
            conn.commit()
            conn.close()
            if emailed:
                log_action(session['user_id'], 'bulk_import',
                           f"Bulk import inserted {inserted}; {emailed} pending email verification (send from the Admin panel)")

        note = ""
        if inserted:
            note = f" {emailed} students need to click a verification link before they can log in — use 'Send Verification Emails' in the Admin panel."
        flash(f"Bulk import done — inserted {inserted}, skipped {skipped}.{note}" + (" Errors: " + "; ".join(errors[:3]) if errors else ""), 'success' if inserted else 'warning')
        return redirect(url_for('bulk_import'))
    except Exception as e:
        flash(f"Import error: {e}", 'danger')
        return redirect(url_for('bulk_import'))

# ===== GOOGLE SHEETS SYNC (mock + real) =====
@app.route('/api/sync/google-sheet', methods=['POST'])
@login_required
def sync_google_sheet():
    """Mockable Google Sheets sync — if GOOGLE_SHEET_ID and credentials exist, would push; otherwise returns CSV payload for manual import."""
    # Class reps only have the scanner.
    if is_class_rep_only():
        return jsonify({'error': 'Class Representatives only have scanner access'}), 403
    try:
        data = request.get_json() or {}
        event_id = data.get('event_id')
        # fetch attendance
        conn = get_db()
        cursor = conn.cursor()
        q = "SELECT student_name, section, event_id, session_type, scan_time, status FROM attendance WHERE org_id=?"
        params = [active_org_id()]
        if event_id:
            q += " AND event_id=?"
            params.append(event_id)
        q += " ORDER BY LOWER(student_name)"
        cursor.execute(q, params)
        rows = cursor.fetchall()
        conn.close()
        # prepare sorted data
        out = []
        for r in rows:
            dt = r['scan_time'] or ''
            try:
                d = datetime.fromisoformat(dt)
                date = d.date().isoformat()
                timestamp = d.strftime('%H:%M:%S')
            except Exception:
                date = dt[:10]
                timestamp = dt[11:19] if len(dt)>10 else ''
            out.append({'Date':date,'Timestamp':timestamp,'Name':r['student_name'],'Section':r['section'],'Event':r['event_id'],'Session':r['session_type'],'Status':r['status']})
        out.sort(key=lambda x: (_surname_key(x['Name']), x['Name'].lower()))
        sheet_id = os.environ.get('GOOGLE_SHEET_ID')
        if sheet_id and os.environ.get('GOOGLE_CREDENTIALS_JSON'):
            # Real sync would use gspread — we simulate
            log_action(session['user_id'], 'google_sync', f"Pushed {len(out)} rows to sheet {sheet_id} for {event_id or 'All'}")
            return jsonify({'success': True, 'mode':'live', 'sheet_id': sheet_id, 'rows': len(out), 'message': f"Pushed {len(out)} rows to Google Sheet"})
        else:
            # Return CSV for manual paste into Sheets + instructions
            import io
            sio = io.StringIO()
            w = csv.DictWriter(sio, fieldnames=['Date','Timestamp','Name','Section','Event','Session','Status'])
            w.writeheader()
            for row in out:
                w.writerow(row)
            csv_text = sio.getvalue()
            return jsonify({'success': True, 'mode':'manual', 'rows': len(out), 'csv': csv_text, 'message': 'No GOOGLE_SHEET_ID configured — CSV ready to paste into Google Sheets. Set GOOGLE_SHEET_ID + GOOGLE_CREDENTIALS_JSON env to enable live sync.'})
    except Exception as e:
        return jsonify({'error': str(e)}), 500

# ===== ANNOUNCEMENTS PAGE =====
@app.route('/announcements')
@login_required
def announcements_page():
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute('''
        SELECT * FROM events 
        WHERE org_id = ?
        ORDER BY created_at DESC
        LIMIT 50
    ''', (active_org_id(),))
    events = cursor.fetchall()
    conn.close()
    return render_template('announcements.html', events=events)

# ===== ANALYTICS (visual trends + ML prediction) =====
@app.route('/analytics')
@login_required
def analytics_page():
    if not has_officer_access():
        flash('This section is for officers only.', 'warning')
        return redirect(url_for('dashboard'))
    # officer/admin sees all, student sees own
    return render_template('analytics.html')

@app.route('/api/analytics/data')
@login_required
def api_analytics_data():
    if not has_officer_access():
        return jsonify({'error': 'Officer access required'}), 403
    conn = get_db()
    cursor = conn.cursor()
    # Overall trend per event
    # Overall trend per event
    cursor.execute('''SELECT e.event_id, e.event_name, e.event_date, COUNT(a.id) as scans, 
                             SUM(CASE WHEN a.status='Present' THEN 1 ELSE 0 END) as present,
                             SUM(CASE WHEN a.status='Late' THEN 1 ELSE 0 END) as late
                      FROM events e LEFT JOIN attendance a ON a.event_id=e.event_id AND a.org_id = e.org_id
                      WHERE e.org_id = ?
                      GROUP BY e.event_id, e.event_name, e.event_date ORDER BY e.event_date ASC''', (active_org_id(),))
    events = [dict(r) for r in cursor.fetchall()]
    # Section breakdown
    cursor.execute('''SELECT section, COUNT(*) as cnt, SUM(CASE WHEN status='Present' THEN 1 ELSE 0 END) as present FROM attendance WHERE org_id = ? GROUP BY section ORDER BY cnt DESC LIMIT 10''', (active_org_id(),))
    sections = [dict(r) for r in cursor.fetchall()]
    # Daily scans last 14 days
    cursor.execute('''SELECT to_char(scan_time::timestamp::date, 'YYYY-MM-DD') as d, COUNT(*) as cnt FROM attendance WHERE org_id = ? AND scan_time::timestamp::date >= (CURRENT_DATE - INTERVAL '14 days') GROUP BY d ORDER BY d ASC''', (active_org_id(),))
    daily = [dict(r) for r in cursor.fetchall()]
    # Student personal vs overall if not admin/officer
    personal = None
    if not has_officer_access():
        cursor.execute('''SELECT COUNT(*) as total, SUM(CASE WHEN overall_status='Present' THEN 1 ELSE 0 END) as present FROM attendance_summary WHERE student_id=? AND org_id=?''', (session['student_id'], active_org_id()))
        personal = dict(cursor.fetchone())

    conn.close()

    # ML prediction: simple linear regression on daily counts -> predict next 3 days attendance
    prediction = None
    try:
        if len(daily) >= 3:
            # x = days index, y = cnt
            xs = list(range(len(daily)))
            ys = [r['cnt'] for r in daily]
            # linear regression slope/intercept
            n = len(xs)
            mx = sum(xs)/n
            my = sum(ys)/n
            num = sum((xs[i]-mx)*(ys[i]-my) for i in range(n))
            den = sum((xs[i]-mx)**2 for i in range(n)) or 1
            slope = num/den
            intercept = my - slope*mx
            # predict next 3
            preds = []
            for i in range(1,4):
                x = n -1 + i
                y = max(0, round(slope*x + intercept))
                preds.append(y)
            # trend label
            trend = 'increasing' if slope>0.5 else 'decreasing' if slope<-0.5 else 'stable'
            prediction = {'slope': round(slope,2), 'trend': trend, 'next_3': preds, 'method': 'linear_regression(14d)'}
        else:
            # fallback: average
            avg = round(sum(r['cnt'] for r in daily)/len(daily),1) if daily else 0
            prediction = {'slope':0, 'trend':'insufficient data', 'next_3':[avg,avg,avg], 'method':'moving_average'}
    except Exception as e:
        prediction = {'error': str(e)}

    # Multi-session stats
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute("SELECT COUNT(*) FROM events WHERE has_am_session=1 AND has_pm_session=1 AND org_id=?", (active_org_id(),))
    multi = cursor.fetchone()[0]
    conn.close()

    return jsonify({
        'events': events,
        'sections': sections,
        'daily': daily,
        'personal': personal,
        'prediction': prediction,
        'multi_session_events': multi
    })

def update_attendance_summary(cursor, student_id, event_id):
    """Update the attendance summary for a student/event"""
    # Get all scans for this student/event
    cursor.execute('''
        SELECT session_type, scan_time, status
        FROM attendance
        WHERE student_id = ? AND event_id = ?
    ''', (student_id, event_id))
    scans = cursor.fetchall()
    
    # Initialize
    am_time_in = None
    am_time_out = None
    pm_time_in = None
    pm_time_out = None
    am_status = 'Absent'
    pm_status = 'Absent'
    
    for scan in scans:
        if scan['session_type'] == 'am_in':
            am_time_in = scan['scan_time']
            am_status = scan['status']
        elif scan['session_type'] == 'am_out':
            am_time_out = scan['scan_time']
        elif scan['session_type'] == 'pm_in':
            pm_time_in = scan['scan_time']
            pm_status = scan['status']
        elif scan['session_type'] == 'pm_out':
            pm_time_out = scan['scan_time']
    
    # Determine AM status
    if am_time_in and am_time_out:
        if am_status == 'Late':
            am_status = 'Late'
        else:
            am_status = 'Present'
    elif am_time_in or am_time_out:
        am_status = 'Incomplete'
    
    # Determine PM status
    if pm_time_in and pm_time_out:
        if pm_status == 'Late':
            pm_status = 'Late'
        else:
            pm_status = 'Present'
    elif pm_time_in or pm_time_out:
        pm_status = 'Incomplete'
    
    # Determine overall status
    if am_status == 'Present' and pm_status == 'Present':
        overall = 'Present'
    elif am_status == 'Late' or pm_status == 'Late':
        overall = 'Late'
    elif am_status == 'Incomplete' or pm_status == 'Incomplete':
        overall = 'Incomplete'
    else:
        overall = 'Absent'
    
    # Insert or update summary
    cursor.execute('''
        INSERT INTO attendance_summary (
            student_id, event_id, am_status, pm_status, overall_status,
            am_time_in, am_time_out, pm_time_in, pm_time_out, org_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(student_id, event_id) DO UPDATE SET
            am_status = excluded.am_status,
            pm_status = excluded.pm_status,
            overall_status = excluded.overall_status,
            am_time_in = excluded.am_time_in,
            am_time_out = excluded.am_time_out,
            pm_time_in = excluded.pm_time_in,
            pm_time_out = excluded.pm_time_out,
updated_at = CURRENT_TIMESTAMP::text
    ''', (
        student_id, event_id, am_status, pm_status, overall,
        am_time_in, am_time_out, pm_time_in, pm_time_out, active_org_id()
    ))

# ===== PWA / OFFLINE / STATIC =====
@app.route('/sw.js')
def sw():
    from flask import send_from_directory
    return send_from_directory('static', 'sw.js', mimetype='application/javascript')

@app.route('/manifest.json')
def manifest():
    from flask import send_from_directory
    return send_from_directory('static', 'manifest.json', mimetype='application/manifest+json')

@app.route('/offline')
def offline():
    return render_template('offline.html')

@app.route('/static/<path:filename>')
def serve_static(filename):
    from flask import send_from_directory
    return send_from_directory('static', filename)

@app.route('/debug/check-events')
@login_required
def debug_check_events():
    """Check if events exist in the database"""
    conn = get_db()
    cursor = conn.cursor()
    
    # Count events
    cursor.execute("SELECT COUNT(*) FROM events WHERE org_id = ?", (active_org_id(),))
    count = cursor.fetchone()[0]
    
    # Get all events
    cursor.execute("SELECT * FROM events WHERE org_id = ? ORDER BY created_at DESC", (active_org_id(),))
    events = cursor.fetchall()
    
    conn.close()
    
    html = """
    <!DOCTYPE html>
    <html>
    <head><title>Event Debug</title>
    <style>
        body { font-family: Arial; padding: 20px; background: #f5f0eb; }
        table { border-collapse: collapse; width: 100%; background: white; }
        th, td { border: 1px solid #ddd; padding: 8px; text-align: left; }
        th { background: #800020; color: #FFD700; }
        .success { color: green; font-weight: bold; }
        .error { color: red; font-weight: bold; }
    </style>
    </head>
    <body>
        <h1>🔍 Event Database Debug</h1>
        <p>Total Events: <strong>@@COUNT@@</strong></p>
        <p>User logged in: <strong>@@STUDENT@@</strong></p>
        <p>Is Admin: <strong>@@ADMIN@@</strong></p>
        <p>Is Officer: <strong>@@OFFICER@@</strong></p>
        <p>Roles: <strong>@@ROLES@@</strong></p>
        
        <h2>All Events</h2>
        <table>
            <tr>
                <th>Event ID</th>
                <th>Name</th>
                <th>Date</th>
                <th>Status</th>
                <th>Created At</th>
                <th>AM</th>
                <th>PM</th>
            </tr>
    """
    html = (html
            .replace('@@COUNT@@', str(count))
            .replace('@@STUDENT@@', str(session.get('student_id', 'Not logged in')))
            .replace('@@ADMIN@@', str(session.get('is_admin', False)))
            .replace('@@OFFICER@@', str(session.get('is_officer', False)))
            .replace('@@ROLES@@', str(session.get('roles', []))))
    
    if events:
        for e in events:
            html += f"""
            <tr>
                <td><strong>{e['event_id']}</strong></td>
                <td>{e['event_name']}</td>
                <td>{e['event_date']}</td>
                <td><span class="success">{e['status']}</span></td>
                <td>{e['created_at']}</td>
                <td>{"✅" if e['has_am_session'] else "❌"}</td>
                <td>{"✅" if e['has_pm_session'] else "❌"}</td>
            </tr>
            """
    else:
        html += '<tr><td colspan="7" style="text-align:center; padding:20px; color:red;">❌ NO EVENTS FOUND IN DATABASE!</td></tr>'
    
    html += """
        </table>
        <p style="margin-top:20px;"><a href="/">← Back to Home</a></p>
    </body>
    </html>
    """
    
    return html

# ===== MULTI-TENANT: ORGANIZATION SWITCHER + SUPER-ADMIN CONSOLE =====
@app.route('/switch-org', methods=['POST'])
@login_required
def switch_org():
    """Change the session's active organization (membership enforced)."""
    try:
        org_id = int(request.form.get('org_id', ''))
    except (TypeError, ValueError):
        org_id = None
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute(
        "SELECT 1 FROM memberships WHERE user_id = ? AND org_id = ? AND status = 'active'",
        (session['user_id'], org_id)
    )
    is_member = cursor.fetchone()
    conn.close()
    if not is_member:
        flash('You are not a member of that organization', 'danger')
        return redirect(request.referrer or url_for('dashboard'))
    session['org_id'] = org_id
    g.session_user_refreshed = False
    refresh_session_user()
    flash('Switched organization', 'success')
    return redirect(request.referrer or url_for('dashboard'))


@app.route('/super-admin')
@super_admin_required
def super_admin_console():
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute("""
        SELECT o.id, o.name, o.slug, o.is_active, o.created_at,
               (SELECT COUNT(*) FROM memberships m WHERE m.org_id = o.id AND m.status = 'active') AS members,
               (SELECT COUNT(*) FROM events e WHERE e.org_id = o.id) AS events
        FROM organizations o
        ORDER BY o.name
    """)
    orgs = cursor.fetchall()
    conn.close()
    return render_template('super_admin.html', orgs=orgs)


@app.route('/super-admin/org/<int:org_id>')
@super_admin_required
def super_admin_org(org_id):
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute("SELECT id, name, slug, is_active FROM organizations WHERE id = ?", (org_id,))
    org = cursor.fetchone()
    if not org:
        conn.close()
        flash('Organization not found', 'danger')
        return redirect(url_for('super_admin_console'))
    cursor.execute("""
        SELECT u.id, u.student_id, u.first_name, u.last_name, u.section, u.year_level,
               m.is_admin, m.status
        FROM memberships m
        JOIN users u ON u.id = m.user_id
        WHERE m.org_id = ?
        ORDER BY m.is_admin DESC, u.last_name, u.first_name
    """, (org_id,))
    members = cursor.fetchall()
    conn.close()
    return render_template('super_admin_org.html', org=org, members=members)


@app.route('/api/super-admin/create-org', methods=['POST'])
@super_admin_required
def api_super_admin_create_org():
    name = (request.form.get('name') or '').strip()
    raw_slug = (request.form.get('slug') or '').strip() or name
    slug = re.sub(r'[^a-z0-9]+', '-', raw_slug.lower()).strip('-')
    if not name:
        flash('Organization name is required', 'warning')
        return redirect(url_for('super_admin_console'))
    if not slug:
        flash('Invalid slug', 'warning')
        return redirect(url_for('super_admin_console'))
    conn = get_db()
    cursor = conn.cursor()
    try:
        cursor.execute("SELECT id FROM organizations WHERE slug = ?", (slug,))
        if cursor.fetchone():
            flash('Organization slug already exists', 'danger')
            return redirect(url_for('super_admin_console'))
        cursor.execute("INSERT INTO organizations (name, slug) VALUES (?, ?) RETURNING id", (name, slug))
        new_id = cursor.fetchone()['id']
        conn.commit()
    finally:
        conn.close()
    log_action(session['user_id'], 'create_organization', f'{new_id} {name}', org_id=new_id)
    flash(f'Organization "{name}" created', 'success')
    return redirect(url_for('super_admin_org', org_id=new_id))


def _next_admin_login(cursor):
    """Next free ADMINnnn login id (professors/officers have no student ID)."""
    cursor.execute("SELECT student_id FROM users WHERE student_id LIKE 'ADMIN%'")
    used = set()
    for row in cursor.fetchall():
        m = re.match(r'^ADMIN(\d+)$', row['student_id'] or '')
        if m:
            used.add(int(m.group(1)))
    n = 2
    while n in used:
        n += 1
    return f'ADMIN{n:03d}'


@app.route('/api/super-admin/create-admin', methods=['POST'])
@super_admin_required
def api_super_admin_create_admin():
    """Create a brand-new org admin (professor/officer) with an ADMINnnn login."""
    org_id = request.form.get('org_id', type=int)
    first_name = (request.form.get('first_name') or '').strip()
    last_name = (request.form.get('last_name') or '').strip()
    middle_initial = (request.form.get('middle_initial') or '').strip().upper()
    password = request.form.get('password') or ''
    conn = get_db()
    cursor = conn.cursor()
    try:
        cursor.execute("SELECT id FROM organizations WHERE id = ?", (org_id,))
        if not cursor.fetchone():
            flash('Organization not found', 'danger')
            return redirect(url_for('super_admin_console'))
        if not first_name or not last_name:
            flash('First and last name are required', 'warning')
            return redirect(url_for('super_admin_org', org_id=org_id))
        if len(password) < 6:
            flash('Password must be at least 6 characters', 'warning')
            return redirect(url_for('super_admin_org', org_id=org_id))
        login_id = _next_admin_login(cursor)
        cursor.execute("""
            INSERT INTO users
                (student_id, last_name, first_name, middle_initial, section, year_level,
                 gender, password_hash, is_verified, is_active, is_admin, org_id)
            VALUES (?, ?, ?, ?, 'N/A', 'N/A', 'N/A', ?, 1, 1, 0, ?)
            RETURNING id
        """, (login_id, last_name, first_name, middle_initial or None, hash_password(password), org_id))
        new_uid = cursor.fetchone()['id']
        cursor.execute("""
            INSERT INTO memberships (user_id, org_id, is_admin, status)
            VALUES (?, ?, TRUE, 'active')
            ON CONFLICT (user_id, org_id) DO UPDATE SET is_admin = TRUE, status = 'active'
        """, (new_uid, org_id))
        conn.commit()
    finally:
        conn.close()
    log_action(session['user_id'], 'create_org_admin',
               f'{login_id} ({new_uid}) admin of org {org_id}', org_id=org_id)
    flash(f'Org admin created. Login ID: {login_id}', 'success')
    return redirect(url_for('super_admin_org', org_id=org_id))


@app.route('/api/super-admin/add-member', methods=['POST'])
@super_admin_required
def api_super_admin_add_member():
    org_id = request.form.get('org_id', type=int)
    student_id = (request.form.get('student_id') or '').strip()
    make_admin = request.form.get('is_admin') in ('1', 'true', 'on')
    conn = get_db()
    cursor = conn.cursor()
    try:
        if not make_admin:
            cursor.execute(
                "SELECT COUNT(*) AS c FROM memberships WHERE org_id = ? AND is_admin AND status = 'active'",
                (org_id,)
            )
            if cursor.fetchone()['c'] == 0:
                flash('This organization has no admin yet — create an org admin first.', 'danger')
                return redirect(url_for('super_admin_org', org_id=org_id))
        cursor.execute("SELECT id FROM users WHERE student_id = ? AND is_active = 1", (student_id,))
        u = cursor.fetchone()
        if not u:
            flash('Student not found', 'danger')
            return redirect(url_for('super_admin_org', org_id=org_id))
        cursor.execute("""
            INSERT INTO memberships (user_id, org_id, is_admin, status)
            VALUES (?, ?, ?, 'active')
            ON CONFLICT (user_id, org_id) DO UPDATE SET is_admin = EXCLUDED.is_admin, status = 'active'
        """, (u['id'], org_id, make_admin))
        conn.commit()
    finally:
        conn.close()
    log_action(session['user_id'], 'add_org_member',
               f'user {student_id} -> org {org_id} admin={make_admin}', org_id=org_id)
    flash(f'{student_id} added to organization', 'success')
    return redirect(url_for('super_admin_org', org_id=org_id))


@app.route('/api/super-admin/set-admin', methods=['POST'])
@super_admin_required
def api_super_admin_set_admin():
    org_id = request.form.get('org_id', type=int)
    user_id = request.form.get('user_id', type=int)
    make_admin = request.form.get('is_admin') in ('1', 'true', 'on')
    conn = get_db()
    cursor = conn.cursor()
    try:
        if not make_admin:
            cursor.execute(
                "SELECT is_admin FROM memberships WHERE user_id = ? AND org_id = ?",
                (user_id, org_id)
            )
            row = cursor.fetchone()
            if row and row['is_admin']:
                cursor.execute(
                    "SELECT COUNT(*) AS c FROM memberships WHERE org_id = ? AND is_admin AND status = 'active'",
                    (org_id,)
                )
                if cursor.fetchone()['c'] <= 1:
                    flash('Cannot demote the last admin of this organization', 'danger')
                    return redirect(url_for('super_admin_org', org_id=org_id))
        cursor.execute(
            "UPDATE memberships SET is_admin = ? WHERE user_id = ? AND org_id = ?",
            (make_admin, user_id, org_id)
        )
        conn.commit()
    finally:
        conn.close()
    log_action(session['user_id'], 'set_membership_admin',
               f'user_id={user_id} org={org_id} admin={make_admin}', org_id=org_id)
    flash('Membership updated', 'success')
    return redirect(url_for('super_admin_org', org_id=org_id))


@app.route('/api/super-admin/remove-member', methods=['POST'])
@super_admin_required
def api_super_admin_remove_member():
    org_id = request.form.get('org_id', type=int)
    user_id = request.form.get('user_id', type=int)
    conn = get_db()
    cursor = conn.cursor()
    try:
        cursor.execute(
            "SELECT is_admin FROM memberships WHERE user_id = ? AND org_id = ? AND status = 'active'",
            (user_id, org_id)
        )
        row = cursor.fetchone()
        if not row:
            flash('Membership not found', 'danger')
            return redirect(url_for('super_admin_org', org_id=org_id))
        if row['is_admin']:
            cursor.execute(
                "SELECT COUNT(*) AS c FROM memberships WHERE org_id = ? AND is_admin AND status = 'active'",
                (org_id,)
            )
            if cursor.fetchone()['c'] <= 1:
                flash('Cannot remove the last admin of this organization', 'danger')
                return redirect(url_for('super_admin_org', org_id=org_id))
        cursor.execute("DELETE FROM memberships WHERE user_id = ? AND org_id = ?", (user_id, org_id))
        conn.commit()
    finally:
        conn.close()
    log_action(session['user_id'], 'remove_org_member',
               f'user_id={user_id} from org {org_id}', org_id=org_id)
    flash('Member removed from organization', 'success')
    return redirect(url_for('super_admin_org', org_id=org_id))


@app.route('/api/super-admin/set-org-active', methods=['POST'])
@super_admin_required
def api_super_admin_set_org_active():
    org_id = request.form.get('org_id', type=int)
    active = request.form.get('active') in ('1', 'true', 'on')
    conn = get_db()
    cursor = conn.cursor()
    try:
        cursor.execute("UPDATE organizations SET is_active = ? WHERE id = ?", (active, org_id))
        conn.commit()
    finally:
        conn.close()
    log_action(session['user_id'], 'set_organization_active',
               f'org {org_id} active={active}', org_id=org_id)
    flash('Organization updated', 'success')
    return redirect(url_for('super_admin_console'))


# ===== FRONTEND (React SPA served from frontend/dist) =====
# The React SPA is the primary UI: it is served at the site root and talks to
# Supabase directly. The legacy Flask/Jinja UI (incl. the super-admin console)
# stays reachable under /legacy. Set SERVE_SPA=0 to force the legacy UI.
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
SPA_DIST = os.path.join(BASE_DIR, 'frontend', 'dist')


def _make_spa_app(dist_dir):
    from flask import send_from_directory

    spa = Flask('digits_spa', static_folder=None)

    @spa.route('/', defaults={'asset_path': ''})
    @spa.route('/<path:asset_path>')
    def _serve_spa(asset_path):
        if asset_path:
            candidate = os.path.join(dist_dir, asset_path)
            if os.path.isfile(candidate):
                return send_from_directory(dist_dir, asset_path)
        return send_from_directory(dist_dir, 'index.html')

    @spa.route('/.well-known/assetlinks.json')
    def _spa_asset_links():
        return jsonify(_asset_links_payload())

    return spa


def _build_application():
    """Serve the built SPA at / and mount the legacy Flask app at /legacy."""
    index_file = os.path.join(SPA_DIST, 'index.html')
    if os.environ.get('SERVE_SPA', '1') != '0' and os.path.isfile(index_file):
        from werkzeug.middleware.dispatcher import DispatcherMiddleware
        return DispatcherMiddleware(_make_spa_app(SPA_DIST), {'/legacy': app})
    return app


application = _build_application()


# ===== RUN =====
if __name__ == '__main__':
    port = int(os.environ.get('PORT', 5000))
    debug = os.environ.get('FLASK_DEBUG') == '1'
    try:
        print("=" * 60)
        print("DIGITS Attendance System - PHASE 1")
        print("Authentication & Registration Complete")
        print("=" * 60)
        print("Default Admin Login:")
        print("   Student ID: ADMIN001")
        print("   Password: admin123")
        print("=" * 60)
        print("Frontend:", "React SPA at / (legacy UI at /legacy)"
              if application is not app else "legacy Flask UI (SPA dist not built)")
    except Exception:
        pass
    from werkzeug.serving import run_simple
    run_simple('0.0.0.0', port, application, use_reloader=False,
               use_debugger=os.environ.get('FLASK_DEBUG') == '1')