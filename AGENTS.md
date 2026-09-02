# AGENTS.md - DIGITS Attendance System

## Stack & Layout
- Single-file Flask app: all routes, DB, helpers in `app.py:1` (1188 lines). No blueprints/packages.
- SQLite at `data/digits_attendance.db` (auto-created on import via `init_db():33`). No migrations/Alembic.
- Templates in `templates/` (11 files, all extend `base.html`), static in `static/css/style.css`, `static/js/script.js`, `static/uploads/` (created at startup but photos stored as base64 data URIs in DB, not files).
- Python 3.13, Flask 3.0.3, qrcode 7.4.2, Pillow 10.4.0. `pandas`/`openpyxl` in `requirements.txt` are currently unused in code.
- `exports` is an empty tracked file, not a directory. `gunicorn` in requirements is unused on Windows dev.

## Setup & Run (Windows)
```powershell
venv\Scripts\Activate.ps1
venv\Scripts\python.exe -m pip install -r requirements.txt
venv\Scripts\python.exe app.py        # or: venv\Scripts\python.exe -m flask run
venv\Scripts\python.exe check_db.py   # verify ADMIN001 exists / inspect users
```
- Default: `http://localhost:5000` (`PORT` env overrides, `app.py:1179`). `debug=True` (`app.py:1188`).
- `.env` (`FLASK_APP=app.py`, `FLASK_ENV=development`, `FLASK_DEBUG=1`) is gitignored (`.gitignore:4`) but required if using `flask run`. `app.py:15` falls back to `secrets.token_hex(32)` for `SECRET_KEY` if not set.
- DB dirs auto-created (`app.py:23-24`). Deleting `data/digits_attendance.db` and re-running app recreates schema + default admin.

## Default Credentials & Auth
- Admin seeded on startup (`app.py:185-198`): `ADMIN001` / `admin123` (SHA256 via `hashlib`, not werkzeug -- `hash_password():207`).
- Registration (`/register`) validates 7-digit numeric `student_id` (`app.py:301`), checks uniqueness, hashes password, sets `is_verified=1` immediately. Photo upload converts to `data:<mimetype>;base64,...` string.
- Session keys: `user_id`, `student_id`, `full_name`, `section`, `is_admin`, `is_officer`, `roles` (`app.py:381-398`). Re-login required after officer role changes to refresh `session['roles']`.
- Decorators: `login_required:216`, `admin_required:226`. Officer check is inline (`session.get('is_officer') or is_admin`), not a decorator.

## Roles & Permissions
- Valid `officer_roles.role` values (`app.py:568-572`, `592-596`): `President`, `Vice President`, `Secretary`, `Deputy Secretary`, `Treasurer`, `Deputy Treasurer`, `Auditor`, `Deputy Auditor`, `PIO`, `Year Representative`, `Class Representative`.
- `President`/`Vice President`/`Secretary`/deputies/`Treasurer`/deputies/`Auditor`/deputies/`PIO` = full access (can `POST /api/events`). `Year Representative`/`Class Representative` = officer but cannot create events (`app.py:782-793`).
- Admin-only: `GET /admin/officers`, `POST /api/admin/assign-officer`, `POST /api/admin/remove-officer` (soft delete `is_active=0`), `GET /api/users`, `GET /admin`.

## Routes (16 total, `app.py`)
`/` `/register` `/login` `/logout` `/dashboard` `/settings` `/admin/officers` `/api/admin/assign-officer` `/api/admin/remove-officer` `/api/users` `/officer/dashboard` `/admin` `/api/events` `/generate-qr` `/api/generate-qr` `/scan-qr` `/api/scan-qr` + `/static/<path>` override.

## QR & Attendance Flow
- QR data is JSON: `{studentId, name, section, eventId, eventName, photo, timestamp}` (`app.py:903-911`). Generated server-side (`POST /api/generate-qr`) with `qrcode` maroon `#800020` on gold `#FFD700` (`app.py:924`).
- Scan (`POST /api/scan-qr`) requires officer/admin, parses QR JSON, verifies `eventId` matches, dedupes by `student_id + event_id + session_type + date(scan_time)` (`app.py:1016-1029`), checks cutoff times for `am_in`/`am_out`/`pm_in`/`pm_out` against event fields (`app.py:1040-1052`), sets status `Present`/`Late` (`app.py:1052`).
- `attendance_summary` upserted via `ON CONFLICT(student_id, event_id)` (`app.py:1152-1166`). `update_attendance_summary():1093` aggregates 4 session types into `am_status`/`pm_status`/`overall_status`.
- Events have `has_am_session`/`has_pm_session` + 4 cutoff windows each (`app.py:84-93`).

## Database
- 8 tables (`app.py:39-179`): `users`, `officer_roles` (UNIQUE user_id+role), `events` (event_id `EVT-YYYYMMDD-XXXXXX`), `attendance` (record_id `ATT-...`), `attendance_summary` (UNIQUE student_id+event_id), `announcements`, `notifications`, `audit_logs`.
- `init_db()` runs at import time (`app.py:204`) -- importing `app` has side effects. `get_db():27` uses `sqlite3.Row`.
- Utility: `check_db.py:6` dumps all users + checks/creates admin; uses same hash.

## Gotchas
- **Import side-effect**: `import app` creates DB/tables/admin. Never import in tests without cleanup.
- **Encoding**: `app.py` + `check_db.py` contain emoji (e.g. `app.py:189`); `Get-Content` with cp1252 fails -- read/write with UTF-8 (`Read` tool or `Get-Content -Encoding utf8`). Running `check_db.py` needs `$env:PYTHONIOENCODING="utf-8"; chcp 65001` or it crashes with `UnicodeEncodeError: charmap`.
- **No test/lint/CI config** in repo. No `opencode.json`, no GitHub workflows. Manual verification only.
- **No migration**: schema changes require editing `init_db()` and deleting DB or writing manual SQL.
- **Hash**: `hashlib.sha256` hex digest, no salt. Changing to werkzeug/bcrypt breaks existing logins.
- **`gunicorn` won't run on Windows** dev; use `python app.py`.
- **Don't commit** `data/digits_attendance.db`, `venv/`, `.env` (all gitignored or untracked). `exports` file is empty placeholder.
- **`UPLOAD_FOLDER` (`app.py:19`) is unused** beyond `os.makedirs`; photos go to DB as base64.

## Verification
- After changes to `app.py`, run `venv\Scripts\python.exe -m py_compile app.py` and `venv\Scripts\python.exe check_db.py` (with UTF-8) to confirm DB still initializes.
- To test auth flow: register 7-digit ID -> login -> check `dashboard` -> assign officer via `/admin/officers` as ADMIN001.
