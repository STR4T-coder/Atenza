# AGENTS.md - DIGITS Attendance System

## Stack & Layout
- Single-file Flask app: all routes, DB, helpers in `app.py` (2275 lines). No blueprints/packages.
- **PostgreSQL** (via `psycopg2-binary`), no more SQLite. Local dev uses a Windows Postgres service (port 5432); production targets Supabase free tier (`sslmode=require`). Schema is created by `init_db()` at import time (`app.py`). No migrations/Alembic.
- Templates in `templates/` (11 files, all extend `base.html`), static in `static/css/style.css`, `static/js/script.js`, `static/uploads/` (created at startup but photos stored as base64 data URIs in DB, not files).
- Python 3.13, Flask 3.0.3, qrcode 7.4.2, Pillow 11.0.0, python-dotenv 1.0.1. `pandas`/`openpyxl` in `requirements.txt` are currently unused in code.
- `exports` is an empty tracked file, not a directory. `gunicorn` in requirements is unused on Windows dev (Render uses it).

## Setup & Run (Windows)
```powershell
venv\Scripts\Activate.ps1
venv\Scripts\python.exe -m pip install -r requirements.txt
# set DATABASE_URL (required) - local example:
$env:DATABASE_URL="postgresql://postgres:YOURPASS@localhost:5432/digits_attendance"
venv\Scripts\python.exe app.py            # or: venv\Scripts\python.exe -m flask run
venv\Scripts\python.exe check_db.py       # verify ADMIN001 exists / inspect users
```
- Default: `http://localhost:5000` (`PORT` env overrides). `debug=True`.
- `.env` (gitignored) holds `FLASK_APP=app.py`, `FLASK_DEBUG=1`, and **`DATABASE_URL`** (loaded via python-dotenv). `SECRET_KEY` falls back to `secrets.token_hex(32)` if unset.
- **`DATABASE_URL` is mandatory** — `get_db()` raises `RuntimeError` without it. `sslmode=require` is auto-appended for non-localhost hosts (Supabase); localhost connects without SSL.
- Local Postgres service: `postgresql-x64-18` (data dir `C:\Program Files\PostgreSQL\18\data`). Create the DB once: `psql -h localhost -U postgres -c "CREATE DATABASE digits_attendance;"`. Dropping + re-running the app recreates schema + default admin.

## Default Credentials & Auth
- Admin seeded on startup: `ADMIN001` / `admin123` (PBKDF2 via `werkzeug.security.generate_password_hash` — `hash_password()`, 600k SHA-256 rounds).
- Registration (`/register`) validates 7-digit numeric `student_id`, checks uniqueness, hashes password, sets `is_verified=1` immediately, AND validates `year_level` ∈ {1st..4th Year} and matching `section` codes (e.g. 1st Year → AI11–AI15). Photo upload converts to `data:<mimetype>;base64,...` string.
- Session keys: `user_id`, `student_id`, `full_name`, `section`, `is_admin`, `is_officer`, `roles`. Authenticated requests refresh role state from the database, and the shared layout polls for changes every 5 seconds.
- Decorators: `login_required`, `admin_required`. Officer check is inline (`session.get('is_officer') or is_admin`), not a decorator.

## Roles & Permissions
- Valid `officer_roles.role` values: `President`, `Vice President`, `Secretary`, `Deputy Secretary`, `Treasurer`, `Deputy Treasurer`, `Auditor`, `Deputy Auditor`, `PIO`, `Year Representative`, `Class Representative`.
- `President`/`Vice President`/`Secretary`/deputies/`Treasurer`/deputies/`Auditor`/deputies/`PIO` = full access (can `POST /api/events`). `Year Representative`/`Class Representative` = officer but cannot create events.
- Admin-only: `GET /admin/officers`, `POST /api/admin/assign-officer`, `POST /api/admin/remove-officer` (soft delete `is_active=0`), `GET /api/users`, `GET /admin`.

## Routes (18 total, `app.py`)
`/` `/register` `/login` `/logout` `/dashboard` `/settings` `/admin/officers` `/api/admin/assign-officer` `/api/admin/remove-officer` `/api/users` `/officer/dashboard` `/admin` `/api/events` `/generate-qr` `/api/generate-qr` `/scan-qr` `/api/scan-qr` `/api/scan-qr/batch` + `/static/<path>`, `/sw.js`, `/manifest.json`, `/offline`, analytics/announcements/archive helpers.

## QR & Attendance Flow
- QR data is JSON: `{studentId, name, section, eventId, eventName, timestamp}` (photo omitted — base64 photos exceed QR capacity). Generated server-side (`POST /api/generate-qr`) with `qrcode` maroon `#800020` on gold `#FFD700`.
- Scan (`POST /api/scan-qr`) requires officer/admin, parses QR JSON, verifies `eventId` matches, dedupes by `student_id + event_id + session_type + scan_time::timestamp::date`, checks cutoff times for `am_in`/`am_out`/`pm_in`/`pm_out` against event fields, sets status `Present`/`Late`, then upserts `attendance_summary`.
- Offline scan queueing is client-side in `IndexedDB` via `static/js/offline-db.js`, and the browser scan page stores scans locally before sync. The sync flow posts queued records to `POST /api/scan-qr/batch`, and the queue can fall back to `POST /api/scan-qr` per queued item.
- The browser scan page currently triggers a queue sync poll every 60 seconds (`setInterval(..., 60000)`) on the scan UI page and also syncs on page visibility and on browser online events. If the desired org interval differs, the team should update the code and the docs together.
- `record_id` is `ATT-<YYYYMMDDHHMMSS>-<studentId>-<random2>` so same-second scans for the same student don't collide with the UNIQUE constraint.
- `attendance_summary` upserted via `ON CONFLICT(student_id, event_id) DO UPDATE`; `update_attendance_summary()` aggregates 4 session types into `am_status`/`pm_status`/`overall_status`.
- Events have `has_am_session`/`has_pm_session` + 4 cutoff windows each.

## Verified Data Flow
- Page load: `GET /dashboard` and `GET /api/events` render or return event data for the current user/session. Events are listed newest-first by `created_at` with a 50-row ceiling in the Flask routes.
- Scan: QR scan data is parsed in browser (`templates/scan_qr.html`) and then stored in the IndexedDB queue (`static/js/offline-db.js`) before the server receives a batch sync request to `POST /api/scan-qr/batch`.
- Batch sync: `DigitsOffline.syncQueued(true)` attempts the batch route first, then falls back to sequential individual `POST /api/scan-qr` calls if needed.
- Analytics: loaded only when the user clicks the analytics refresh/load button, and the browser fetches `GET /api/analytics/data` manually.
- Reports: loaded only when the user explicitly requests an Excel export (`GET /api/reports/attendance/excel`) or server-side report route as an attachment/download.
- Source of truth: after sync success, the PostgreSQL database remains the authoritative attendance store. The browser queue is a local recovery and retry layer, not a canonical database.

## Database
- 8 tables: `users`, `officer_roles` (UNIQUE user_id+role), `events` (event_id `EVT-YYYYMMDD-XXXXXX`), `attendance` (record_id UNIQUE `ATT-...`), `attendance_summary` (UNIQUE student_id+event_id), `announcements`, `notifications`, `audit_logs`.
- `init_db()` runs at import time — importing `app` has side effects (connects to DATABASE_URL, creates schema + admin).
- **Placeholders**: app code still uses SQLite-style `?`; the `_QmarkCursor` wrapper (`app.py`) translates `?`→`%s` for psycopg2. Do NOT mix `?` and hand-written `%s` in the same query. Rows are `psycopg2.extras.DictCursor` rows (support `row['col']` and `dict(row)`).
- Postgres-specific SQL in the codebase: `STRING_AGG` (not `GROUP_CONCAT`), `scan_time::timestamp::date`, `CURRENT_DATE - INTERVAL '14 days'`, `LOWER(name)` (not `COLLATE NOCASE`), `RETURNING id` (not `lastrowid`), `CURRENT_TIMESTAMP::text`.
- Utility: `check_db.py` dumps all users + checks/creates admin (Postgres). `check_db_simple.py` inspects events table existence/count. `migrate_sqlite_to_pg.py` one-time migration from old SQLite DB → Postgres (skips orphan FK rows, resets sequences).
- Local DB name: `digits_attendance`. Supabase projects pause after ~1 week of inactivity — needs a weekly ping.

## Gotchas
- **Import side-effect**: `import app` connects to Postgres, creates schema/admin. Needs `DATABASE_URL` set.
- **Encoding**: `app.py` + `check_db.py` contain emoji; read/write with UTF-8 (`Read` tool or `Get-Content -Encoding utf8`). Running `check_db.py` needs `$env:PYTHONIOENCODING="utf-8"` or it crashes with `UnicodeEncodeError: charmap`.
- **No test/lint/CI config** in repo. Manual verification only — see **Verification** below (a local Postgres is REQUIRED now).
- **No migration tooling**: schema changes require editing `init_db()` and dropping the DB or writing manual SQL (`ALTER TABLE ... ADD COLUMN IF NOT EXISTS`).
- **Hash**: `hash_password()` uses PBKDF2-SHA256 (600k rounds, salted) via werkzeug. Legacy SHA-256 hashes (64-hex) are still verifiable — `verify_password()` returns `(matched, needs_upgrade)` and upgrade-on-login transparently rehashes old accounts. `debug` is only on when `FLASK_DEBUG=1` (never hardcoded).
- **`gunicorn` won't run on Windows** dev; use `python app.py`. Render uses `gunicorn` + `DATABASE_URL` env on the dashboard.
- **Don't commit** `venv/`, `.env`, `data/digits_attendance.db` (all gitignored or untracked). `exports` file is empty placeholder. `DATABASE_URL` in `.env` contains the local password — never push it.
- **`UPLOAD_FOLDER` is unused** beyond `os.makedirs`; photos go to DB as base64.
- **Orphan FKs**: migrated SQLite rows referencing deleted users/events get skipped by `migrate_sqlite_to_pg.py` (SQLite never enforced FKs; Postgres does).

## Verification
- After changes to `app.py`, run `venv\Scripts\python.exe -m py_compile app.py`.
- Set `$env:DATABASE_URL="postgresql://postgres:...@localhost:5432/digits_attendance"` and run `venv\Scripts\python.exe check_db.py` (with UTF-8) to confirm schema + ADMIN001 exist.
- To test auth flow: register 7-digit ID -> login -> check `dashboard` -> assign officer via `/admin/officers` as ADMIN001.