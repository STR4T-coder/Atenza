# AGENTS.md - DIGITS Attendance System

## Stack & Layout
- **Frontend (production, current)**: Vite + React 19 + TypeScript SPA in `frontend/`. Pure Supabase backend — Supabase Auth (login/password reset), PostgREST with RLS, and SECURITY DEFINER RPCs. No Flask at runtime.
- **Deploy**: Render free static site (blueprint ineligible on free plan — created manually instead). Live at **`https://digifox.onrender.com`** (SPA served from `frontend/`, rewrite `/*` → `/index.html`, auto-deploys on push to `main`). Manual flow: Render Dashboard → **New → Static Site** → connect `STR4T-coder/QR-Code-Attendace` → **Root Directory** `frontend/`, **Build Command** `npm ci && npm run build`, **Publish Directory** `dist`. Env vars (public, same as `frontend/.env.local`): `VITE_SUPABASE_URL` `https://fhlnfuypgylfabfjjjmz.supabase.co` + `VITE_SUPABASE_ANON_KEY` (see `render.yaml` for exact value). After first deploy: Settings → **Redirects/Rewrites** → Rewrite `/*` → `/index.html` (SPA catch-all); optionally add the `Cache-Control` headers from `render.yaml` (`/assets/*` immutable, `/index.html` no-cache, `/sw.js`+`/manifest.webmanifest` no-cache). Auto-deploys on push to `main`; `.node-version` `22` pins the Node runtime. `render.yaml` still documents the intended blueprint for reference, but is not used on this plan. Service worker + manifest (`vite-plugin-pwa`) emitted by `vite build`. **Supabase URL config must whitelist the deployed origin AND `http://localhost:5173`** (Authentication → URL Configuration). The old Flask web service on Render is retired — delete it in the Render dashboard (it occupies the free web-service slot and still serves users until removed). **Node pin**: `frontend/.node-version` = `22` (Vite 8 needs `^20.19.0 || >=22.12.0`).
- **Legacy Flask reference (kept in-repo, NOT running)**: `app.py` (single file, no blueprints), `templates/` (11 Jinja2), `static/`, `requirements.txt`, `check_db.py`, `migrate_sqlite_to_pg.py`. Kept only for parity audits. Do NOT run it unless explicitly asked; do NOT rely on `init_db()` for schema (see Database). **As of 2026-09 the Render blueprint is still unapplied, so the old Flask site is what users actually hit** — the team is incrementally fixing its UI (`/event/<event_id>` detail page exists here; SPA `/events/:eventId` is the finished equivalent).
- Frontend key files: `frontend/src/lib/supabase.ts` (anon key), `lib/types.ts` (role helpers), `lib/qr.ts` (QR payload), `lib/csv.ts`, `lib/offline.ts` (IndexedDB scan queue), `context/AuthContext.tsx`, `pages/*` (17 pages), `components/{Layout,RouteGuard}.tsx`.
- DB-side source of truth: `frontend/supabase/migrations/` — `001_rls_and_functions.sql` (RLS on 9 tables + 12 core RPCs), `002_admin_and_bulk.sql` (admin/bulk import/claim + `Deputy PIO`), `003_allow_null_password_hash.sql`, `004_announcements.sql`, `005_analytics.sql`, `006_google_link.sql` (`link_google_identity`). All applied to the canonical project (below).
- Supabase project: `https://fhlnfuypgylfabfjjjmz.supabase.co` (project `fhlnfuypgylfabfjjjmz`). `frontend/.env.local` + root `.env` (gitignored) hold `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (219-char JWT), `SUPABASE_ACCESS_TOKEN`, `DATABASE_URL`.

## Setup & Run (Windows)
```powershell
frontend\  # working dir for everything below
npm.cmd install
copy ..\.env.verify  # not a thing — set VITE vars manually or read root .env
$env:VITE_SUPABASE_URL="https://fhlnfuypgylfabfjjjmz.supabase.co"
$env:VITE_SUPABASE_ANON_KEY="<anon key from root .env>"
npm.cmd run dev        # http://localhost:5173
npm.cmd run build      # tsc -b && vite build (ejects sw.js + manifest)
npm.cmd run preview    # serve dist/ locally
```
- `npm.ps1` is blocked on this machine by AppControl — always use `npm.cmd`. `npx.cmd` for CLIs (supabase CLI v2.117.0 installed on demand).
- Auth is handled by Supabase Auth + `public.users` (linked via `users.auth_user_id`). No local password storage (`password_hash` nullable). Unique index `idx_users_auth_user_id`: one auth identity owns at most one profile (RPCs and DB enforce it).
- **Email verification (was POSTPONED — re-enabled for testing 2026-09-15)**: Confirm email is now ON in Supabase Dashboard, so registration emails a confirmation link. **The link base comes from the Dashboard** (Authentication → URL Configuration): `Site URL` + `Redirect URLs` must include every origin the app runs on (deployed site AND `http://localhost:5173` for dev), otherwise GoTrue falls back to the misconfigured default and produces a broken `localhost` link. Code pins `emailRedirectTo = window.location.origin + /login` on signUp (RegisterPage) and resend (LoginPage), but GoTrue silently ignores it when the origin isn't whitelisted. GoTrue also omits `email_confirmed_at` from JWTs of admin/service-role-created users — never read it from `auth.jwt()`; SECURITY DEFINER RPCs query `auth.users` instead.

## Default Credentials & Auth
- Admin (Supabase Auth user `admin@digits.edu.ph` / `admin123`) linked to `public.users` id 772, `student_id ADMIN001`, `is_admin=1`.
- Registration validates 7-digit numeric `student_id`, matches `year_level`/`section`, stores photo as base64 data URI, then either inserts via `bulk_import_profiles`/`claim_profile` or a plain insert (register flow). New sign-ups call `admin.create_user(email_confirm=True)` — free tier does NOT email (rate-limited) but still creates the Auth identity; users log in directly.
- **Google OAuth (shipped, provider NOT yet enabled in Dashboard)**: `/login` "Continue with Google" → `AuthContext.googleSignIn()` (`signInWithOAuth` redirect) → `RouteGuard` bounces `profile===null` to `/link-profile` → `LinkProfilePage` posts `link_google_identity(p_student_id, p_email)` → `/`. Activating requires a Google Cloud OAuth client ID (authorized JS origin `https://fhlnfuypgylfabfjjjmz.supabase.co` works, redirect URI `https://fhlnfuypgylfabfjjjmz.supabase.co/auth/v1/callback`) pasted into Authentication → Providers; the secret stays in the Dashboard. RPC rules: unauthenticated/JWT-email-mismatch/unconfirmed-email refused; profile must be unclaimed or caller's; email must equal profile email or share its domain; one identity can hold exactly one profile (unique `idx_users_auth_user_id`).
- Session state lives in the Supabase JWT; `loadProfile()` refreshes `profile` + `roles` on mount and on every auth event. Right-nav unread badge polls `/notifications` every 5s.
- Route guards: `RouteGuard` (login) + `AdminGuard` (`/admin`). "Officer" = any active `officer_roles` row OR admin (`Layout` nav and `AnalyticsPage` treat admin as officer-like).

## Roles & Permissions
- Valid `officer_roles.role` values: `President`, `Vice President`, `Secretary`, `Deputy Secretary`, `Treasurer`, `Deputy Treasurer`, `Auditor`, `Deputy Auditor`, `PIO`, `Deputy PIO`, `Year Representative`, `Class Representative`.
- `FULL_ACCESS_ROLES` (can create events, update event status, post announcements? — announcements use `can_post_announcements()` = admin OR any non-Class-Rep role): President…PIO like old Flask list (see `lib/types.ts`). `Year Representative`/`Class Representative` = officer but cannot create events.
- Admin-only: `/admin` page (users search/filter/verify/toggle/delete), assign/remove officer (`assign_officer`, `remove_officer`), bulk import (`bulk_import_profiles`).
- RLS is the enforcement boundary; RPCs are SECURITY DEFINER and re-check perms. Policies in `001`. `verify-rls.mjs` smoke-tests all policies.

## Routes (SPA)
`/` (Dashboard) `/login` `/register` `/link-profile` `/settings` `/events` `/events/:eventId` `/scan` `/my-qr` `/announcements` `/notifications` `/analytics` `/offline` `/admin` + catch-all → `/`. PWA files referenced from `index.html`; `sw.js`/`manifest.webmanifest` generated at build.

## QR & Attendance Flow
- QR payload (matches legacy Python format): JSON `{studentId, name: "Last, First", section, eventId, eventName, timestamp}`. Generated client-side (`lib/qr.ts`) with maroon `#800020` on gold `#FFD700` via `qrcode`.
- Scan: officer/admin scans via `ScanPage` (camera `html5-qrcode` or 7-digit manual) → `record_scan(p_student_id, p_event_id, p_session_type, p_scan_time?)`. Server re-derives session + cutoff from `p_scan_time` (default now), sets `Present`/`Late`, dedupes on `student_id+event_id+session_type+attendance_date`, rejects if event closed (status `completed`/`cancelled`) or scan outside the event date, then `update_attendance_summary()` aggregates 4 session types into `am_status`/`pm_status`/`overall_status` (session-aware; AM-only events do NOT mark everyone Absent).
- **Offline**: `ScanPage` queues scans into IndexedDB (`lib/offline.ts`, `digits-offline` DB) when offline or on fetch failure, replaying them via `record_scan` with the original offline timestamp on reconnect (`/offline` page to review/replay). Service worker caches the app shell (navigateFallback) + network-first for the Supabase REST origin.
- `record_id` stays `ATT-<YYYYMMDDHHMMSS>-<studentId>-<random2>`.

## Database
- 9 tables: `users`, `officer_roles` (UNIQUE user_id+role), `events` (event_id `EVT-YYYYMMDD-XXXXXX`), `attendance` (record_id UNIQUE `ATT-...`), `attendance_summary` (UNIQUE student_id+event_id), `announcements`, `notifications`, `audit_logs`.
- **Schema/RPC changes**: edit a numbered file under `frontend/supabase/migrations/` and apply against the Supabase DB. Function bodies use `$$` (safe via `psql -f`; NEVER pass `$fn$` through `psql -c` on Windows PowerShell — it mangles dollar-quoting). No Alembic/migration runner — migrations are hand-applied and incremental (400-series = Phase 4+, 500-series = Phase 5).
- DB admin (Windows, psycopg2 is AppControl-blocked): `C:\Program Files\PostgreSQL\18\bin\psql.exe -h aws-0-ap-southeast-1.pooler.supabase.com -p 5432 -U postgres.fhlnfuypgylfabfjjjmz -d postgres` with `PGPASSWORD` from root `.env`. `psql -c` with `$`/backticks → write the SQL to a temp file and `psql -f`.
- Local Postgres service `postgresql-x64-18` exists (`digits_attendance`) but is NOT the canonical DB anymore. Supabase project `fhlnfuypgylfabfjjjmz` is canonical. Supabase free projects pause after ~1 week of inactivity — keep warm (scheduled ping or occasional use).
- Legacy Flask `init_db()` is OUT OF SCOPE for schema. Don't edit schema there; edit migrations + apply.

## Gotchas
- **Encoding**: `app.py` + legacy `check_db.py` contain emoji — read/write UTF-8. Running `check_db.py` needs `$env:PYTHONIOENCODING="utf-8"`.
- **Free-tier email rate limit**: real confirmation/reset emails cap out; app falls back to `email_confirm=True` so no email is sent. To raise quota the user must configure custom SMTP in Supabase Dashboard (Authentication → SMTP).
- **`delete_user_local`** removes local `users` rows but NOT the Supabase Auth identity → orphan Auth users can still try to sign in (no profile). Known, unresolved drift.
- **GoTrue JWT claims**: `email_confirmed_at` is NOT in the JWT for identity-created via `admin.createUser({ email_confirm: true })` (only `user_metadata.email_verified`). `claim_profile`/`bulk_import` still gate on JWT claims; `link_google_identity` queries `auth.users` instead.
- **`.aider-desk`** contained broken symlink skill dirs; removed (nothing tracked there). Alike future vendor skill dirs: if `git status` warns "could not open directory", the entry is a dangling reparse point — delete it.
- **No CI config**: manual verification only (build + smoke scripts). `npm run lint` = oxlint (only-export-components/set-state-in-effect warnings are normal repo-wide).
- **Don't commit**: `venv/`, `.env`, `frontend/.env.local`, `dist/` (all gitignored). Secrets stay in root `.env`.
- **Bundle size**: pdf/qrcode/html5-qrcode push the single chunk past 500 KiB (Vite warns). Code-splitting via dynamic import is a future option.
- Sync tooling: `@supabase/supabase-js` v2+. `vite-plugin-pwa` generates SW automatically — do not hand-edit `dist/sw.js`.

## Verification
- After code changes: `npm.cmd run build` (in `frontend/`). Empty-o-output means green (Vite emits the PWA files line).
- Smoke tests (Node, service-role + anon, run from repo root with `SUPABASE_URL`/`SUPABASE_ANON_KEY`/`SUPABASE_SERVICE_ROLE_KEY` exported from `.env`): `frontend/scripts/smoke-phase3.mjs` (scan flow), `smoke-phase4.mjs` (admin/bulk), `smoke-phase5.mjs` (announcements/analytics/status), `smoke-phase6.mjs` (Google profile linking). `verify-rls.mjs` checks RLS 12/12.
- DB sanity: `psql ... -c "SELECT event_id,event_name,status FROM public.events ORDER BY created_at DESC LIMIT 5;"`.
- Manual auth flow: register 7-digit ID → login → dashboard → assign an officer role as ADMIN001 via `/admin` → officer sees Events/Scan/Analytics.