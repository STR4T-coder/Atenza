# AGENTS.md - DIGITS Attendance System

## Stack & Layout
- **Primary UI is the Astro app** (`frontend/`, Astro 5 + React 19 islands + TS), deployed to Cloudflare Pages. The React app is rendered client-side via a single `client:only` island root. It talks to Supabase directly (Auth + PostgREST + RLS + SECURITY DEFINER RPCs) and to the Hono API (`backend/`) for privileged account operations + Android App Links. Super-admin console is at `/super-admin` (gated by `isSuperAdmin`).
- **Backend is Hono on Cloudflare Workers** (`backend/`). It replaces Flask as the API: `/health`, `/.well-known/assetlinks.json`, scan proxy (`POST /api/scan-qr`, `/api/scan-qr/batch` through the audited `record_scan` RPC), and admin profile+Auth-identity deletion (`POST /api/admin/users/:id/delete`). It verifies the caller's Supabase JWT and re-checks `current_is_admin()` in the DB; the service-role key stays server-side.
- **Legacy Flask (`app.py`) is reference-only**: it still serves the old Jinja UI at `/legacy` and keeps direct `DATABASE_URL` access, but it is no longer the frontend or the target deploy. Do not add new features there.
- `app/` is the Android Gradle module, NOT the Flask app.
- **Deploy model**: Cloudflare Pages builds `frontend/` (`npm run build`, output `dist`) with `VITE_SUPABASE_URL`/`VITE_SUPABASE_ANON_KEY`/optional `VITE_API_BASE`; `.github/workflows/deploy-cloudflare-pages.yml` handles it. Cloudflare Workers deploys `backend/` (`wrangler deploy`); `.github/workflows/deploy-cloudflare-worker.yml` handles it. The anon key is public; the service-role key must never reach the browser. `render.yaml` and `build.sh` are legacy references only.
- Worker runtime secrets: `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, optional `ANDROID_SHA256_CERT_FINGERPRINT` (set with `wrangler secret put`); `SUPABASE_URL`/`ANDROID_PACKAGE_NAME` live in `backend/wrangler.toml`.
- Frontend key files: `frontend/src/lib/{supabase,api,types,qr,csv,offline,ui}.ts`, `context/AuthContext.tsx`, `views/*` (React pages), `components/{Layout,RouteGuard,RouteTitle,SignInCard}.tsx`.
- **Styling (Tailwind v4)**: `@tailwindcss/vite`, imported from `frontend/src/index.css`. Preflight is deliberately OFF; `utilities.css` is imported UNLAYERED (unlayered author CSS beats `@layer`, which previously killed `p-*`/`m-*`/`font-*`). Reuse presets in `frontend/src/lib/ui.ts`; never compose utilities setting the same property. Colour roles: `brand` fill only, `brand-hover` hover fill, `brand-soft` text/links only. `muted` = `#94a3b8`. Every `<table>` must be wrapped in the `tableWrap` preset (<=760px rule pins `min-width: 34rem`; without a scrolling ancestor columns are clipped by `overflow-x: hidden`).
- DB source of truth: `frontend/supabase/migrations/`. Supabase project: `https://fhlnfuypgylfabfjjjmz.supabase.co` (`fhlnfuypgylfabfjjjmz`). `frontend/.env.local` and root `.env` (gitignored) hold `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_ACCESS_TOKEN`, `DATABASE_URL`.

## Setup & Run (Windows)
```powershell
cd frontend
npm.cmd install
$env:VITE_SUPABASE_URL="https://fhlnfuypgylfabfjjjmz.supabase.co"
$env:VITE_SUPABASE_ANON_KEY="<anon key from root .env>"
npm.cmd run dev        # http://localhost:4321
npm.cmd run build      # astro build (emits sw.js + manifest)
npm.cmd run preview    # serve dist/ locally
npm.cmd run test       # vitest
```
- Backend (Hono Worker):
```powershell
cd backend
npm.cmd install
Copy-Item .dev.vars.example .dev.vars   # fill SUPABASE_ANON_KEY + SUPABASE_SERVICE_ROLE_KEY
npm.cmd run dev        # wrangler dev (http://localhost:8787)
npm.cmd run typecheck
npm.cmd run test
npm.cmd run deploy     # wrangler deploy
```
- `npm.ps1` is blocked by AppControl on this machine - always use `npm.cmd`; `npx.cmd` for CLIs.
- Node pinned to 22 (`frontend/.node-version`, root `.node-version`).
- Auth is Supabase Auth + `public.users` (linked via `users.auth_user_id`). No local password storage (`password_hash` nullable). Unique index `idx_users_auth_user_id`: one auth identity owns at most one profile.
- **Email verification is ON** in the Supabase Dashboard. The redirect base comes from Dashboard URL Configuration (`Site URL` + `Redirect URLs`), which must include every origin (deployed site and `http://localhost:5173`); otherwise GoTrue falls back to a broken `localhost` link. Code pins `emailRedirectTo = window.location.origin + /login` on signUp/resend, but GoTrue ignores it when the origin is not whitelisted. GoTrue also omits `email_confirmed_at` from JWTs of admin/service-role-created users - never read it from `auth.jwt()`; SECURITY DEFINER RPCs query `auth.users`.

## Default Credentials & Auth
- Admin: Supabase Auth user `admin@digits.edu.ph` (default password is NOT published — reset it on first login via the Supabase Dashboard or `seed-admin.mjs`), linked to `public.users` id 772, `student_id ADMIN001`, `is_admin=1`.
- Registration validates a 7-digit numeric `student_id`, matches `year_level`/`section`, stores the photo as a base64 data URI, then inserts via `bulk_import_profiles`/`claim_profile` or a plain insert. New sign-ups call `admin.create_user(email_confirm=True)` - free tier does not email (rate-limited) but still creates the Auth identity.
- **Google OAuth shipped but provider not enabled in Dashboard**: `/login` "Continue with Google" -> `AuthContext.googleSignIn()` (`signInWithOAuth` redirect) -> `RouteGuard` bounces `profile===null` to `/link-profile` -> `LinkProfilePage` posts `link_google_identity(p_student_id, p_email)` -> `/`. Activating requires a Google Cloud OAuth client ID (authorized JS origin `https://fhlnfuypgylfabfjjjmz.supabase.co`, redirect URI `.../auth/v1/callback`) in Authentication -> Providers. RPC rules: unauthenticated/JWT-email-mismatch/unconfirmed-email refused; profile must be unclaimed or caller's; email must equal profile email or share its domain; one identity holds exactly one profile.
- Session state lives in the Supabase JWT; `loadProfile()` refreshes `profile` + `roles` on mount and on every auth event. Right-nav unread badge polls `/notifications` every 5s.
- Route guards: `RouteGuard` (login) + `AdminGuard` (`/admin`, gated by `canAccessAdminPanel`).

## Roles & Permissions (four access tiers)
- Tier logic lives in two places that must stay in sync: `app.py` `access_level()` (~line 871) and `frontend/src/lib/types.ts` helpers. Prose spec: `BRANCH_CHANGES.md`.
  - **admin**: `is_admin` OR roles `President`/`Vice President`/`PIO`/`Deputy PIO` (`ADMIN_PANEL_ROLES`). Admin panel, event management, analytics, announcements.
  - **officer**: `Secretary`/`Deputy Secretary`/`Treasurer`/`Deputy Treasurer`/`Auditor`/`Deputy Auditor` (`DIGITS_OFFICER_ROLES`). Scan, analytics, officer dashboard; no event management or `/admin`.
  - **representative**: `Year Representative`/`Class Representative`. Scanner only (`isRepresentativeOnly`; `OfficerPage` redirects to `/scan`).
  - **student**: everything else.
- Valid `officer_roles.role` values (12): four admin-tier, six officer-tier, plus the two reps.
- Admin-only: `/admin` page (users search/filter/verify/toggle/delete), assign/remove officer (`assign_officer`, `remove_officer`), bulk import (`bulk_import_profiles`).
- **Gate drift**: `can_create_events()` now matches the app tier (migration `018`: admin-tier roles only). `can_post_announcements()` (migration `004`/`016b`) still allows any role except Class Rep, while the SPA `canPostAnnouncements` also excludes Year Reps (intentional UI-only restriction). RLS uses the DB versions - raw RPC success does not mean the UI allows it.
- RLS is the enforcement boundary; RPCs are SECURITY DEFINER and re-check perms. Policies in `001`. `verify-rls.mjs` smoke-tests them.
- **Multi-tenant (Flask)**: `super_admin_required` gate + `is_super_admin()`/`active_org_id()` helpers (`app.py` ~767+). Consoles at `/super-admin` and `/super-admin/org/<id>`; APIs under `/api/super-admin/*` (create-org, create-admin, add-member, set-admin, remove-member, set-org-active). `create-admin` mints a new professor/officer account with an auto `ADMINnnn` login id + org-admin membership; `add-member` refuses non-admin members until the org has >=1 admin. `POST /switch-org` changes the active org (membership-checked). Flask connects as DB owner, so RLS does not apply to it - every Flask query against an org-owned table must filter `org_id = active_org_id()` and every insert must stamp it. `default_org_id()` stays the DIGITS constant; public self-registration and the legacy `init_db()` admin seed fall back to DIGITS. `super_admin_required` refreshes the session before checking the flag.

## Routes (SPA)
`/` (Dashboard) `/login` `/signin` `/register` `/link-profile` `/settings` `/officer` `/dashboard-picker` `/events` `/events/:eventId` `/scan` `/my-qr` `/announcements` `/notifications` `/analytics` `/offline` `/archive` `/sanctions` `/bulk-import` `/admin` `/super-admin` + catch-all -> `/`. PWA files referenced from `index.html`; `sw.js`/`manifest.webmanifest` generated at build.

## QR & Attendance Flow
- QR payload (matches legacy Python format): JSON `{studentId, name: "Last, First", section, eventId, eventName, timestamp}`. Generated client-side (`lib/qr.ts`) with maroon `#800020` on gold `#FFD700` via `qrcode`.
- **Exactly two attendance write lanes** (freeze documented in the `010` migration header - do not add new SECURITY DEFINER attendance-INSERT functions): SPA `ScanPage`/offline replay -> `record_scan(p_student_id, p_event_id, p_session_type, p_scan_time?)` RPC; Flask UI -> `POST /api/scan-qr` and `/api/scan-qr/batch` (`static/js/offline-db.js`). Every row must carry an owner: `attendance.scanned_by` is `NOT NULL` since migration `011`.
- Server re-derives session + cutoff from the scan time (default now), sets `Present`/`Late`, dedupes on `student_id+event_id+session_type+attendance_date` (unique index, migration `009_attendance_scan_unique`), rejects if the event is closed (`completed`/`cancelled`) or the scan is outside the Philippine-local event date (migration `009_scan_local_timezone`), then `update_attendance_summary()` aggregates the 4 session types into `am_status`/`pm_status`/`overall_status` (session-aware; AM-only events do not mark everyone Absent).
- **Per-officer scan history**: non-admins only ever see their own scans - `ScanPage.loadRecent` filters `.eq('scanned_by', profile.id)` and Flask scopes Class/Year Rep history the same way; admins keep the full feed. Queries here must never reject (errors are swallowed into the flash lane on purpose).
- **Offline**: `ScanPage` queues scans into IndexedDB (`lib/offline.ts`, `digits-offline` DB) when offline or on fetch failure, replaying them with the original offline timestamp on reconnect (`/offline` page to review/replay); Flask side replays via `/api/scan-qr/batch`. Duplicates surface in the `duplicate_scan_reviews` queue (`010`). Service worker caches the app shell (navigateFallback) + network-first for the Supabase REST origin.
- `record_id` stays `ATT-<YYYYMMDDHHMMSS>-<studentId>-<random2>`.

## Database
- 14 tables: `users`, `officer_roles` (UNIQUE user_id+role), `events` (`event_id` `EVT-YYYYMMDD-XXXXXX`), `attendance` (`record_id` UNIQUE `ATT-...`), `attendance_summary` (UNIQUE student_id+event_id), `announcements`, `notifications`, `audit_logs`, `report_exports`, `sanctions`, plus `attendance_sync_attempts`, `duplicate_scan_reviews`, `organizations`, `memberships`.
- **Schema/RPC changes**: add or edit a numbered file under `frontend/supabase/migrations/` and apply against the Supabase DB. Inventory: `001` RLS + core RPCs; `002` admin/bulk/claim + Deputy PIO; `003`; `004` announcements; `005` analytics; `006` Google link; `007` admin-tier `current_is_admin`; `008` one active role per user; `009_attendance_scan_unique` + `009_scan_local_timezone` (two files share 009, both applied); `010` offline sync ledger + duplicate review; `011` `scanned_by NOT NULL`; `012` admin `delete_all_members`/`delete_all_roles`; `013` `delete_event`; `014` org foundations; `015` memberships; `016_org_scoped_rls` isolation boundary; `016b_org_scope_rpcs` RPC org-scoping; `017` provisioning; `018` event gate restricted to admin tier; `019` sanctions (50-peso penalty for missed/incomplete attendance). No migration runner - migrations must be idempotent and hand-applied.
- Function bodies use `$$` (safe via `psql -f`; never pass dollar-quoting through `psql -c` on Windows PowerShell).
- DB admin (Windows, psycopg2 is AppControl-blocked): `C:\Program Files\PostgreSQL\18\bin\psql.exe -h aws-0-ap-southeast-1.pooler.supabase.com -p 5432 -U postgres.fhlnfuypgylfabfjjjmz -d postgres` with `PGPASSWORD` from root `.env`. Write SQL to a temp file and use `psql -f` (avoid `-c` with `$`/backticks).
- Local Postgres service `postgresql-x64-18` (`digits_attendance`) is not the canonical DB. Supabase project `fhlnfuypgylfabfjjjmz` is canonical. Free projects pause after ~1 week of inactivity - keep warm.
- Legacy Flask `init_db()` is out of scope for schema. Edit migrations and apply them.

## Android APK (TWA at repo root)
- Repo root is the generated Bubblewrap/TWA project: `gradlew.bat`, `build.gradle`, `app/` (Java: `ph.edu.digits.attendance`). `android/` holds only docs + `twa-manifest.json`. The APK wraps `https://digifox.onrender.com/login`; it has no server, DB, or secrets, and most changes need no APK rebuild.
- Build debug APK: `gradlew.bat assembleDebug --no-daemon --console=plain` -> `app/build/outputs/apk/debug/app-debug.apk` (needs JDK 17+, Android SDK, `local.properties` with `sdk.dir=`). Regenerate after a web-manifest change: `bubblewrap init --manifest https://digifox.onrender.com/static/manifest.json`.
- Never put `DATABASE_URL`/`SUPABASE_SERVICE_ROLE_KEY`/SMTP secrets in Android resources or frontend assets. TWA verification: `ANDROID_SHA256_CERT_FINGERPRINT` env in Render + Flask-served `/.well-known/assetlinks.json` (`app.py`). Details: `android/README.md`, `android/TESTING.md`.

## Gotchas
- Encoding: `app.py` and legacy `check_db.py` contain emoji - read/write UTF-8. Running `check_db.py` needs `$env:PYTHONIOENCODING="utf-8"`.
- Free-tier email rate limit: real confirmation/reset emails cap out; app falls back to `email_confirm=True`. Raise quota via custom SMTP in Supabase Dashboard -> Authentication -> SMTP.
- `delete_user_local` alone removes local `users` rows but not the Supabase Auth identity. The Hono `POST /api/admin/users/:id/delete` wraps it and deletes the Auth identity; the SPA uses that route when `VITE_API_BASE` is set, otherwise it falls back to the RPC and can still leave orphans.
- GoTrue JWT claims: `email_confirmed_at` is not in JWTs for identities created via `admin.createUser({ email_confirm: true })` (only `user_metadata.email_verified`). `claim_profile`/`bulk_import` still gate on JWT claims; `link_google_identity` queries `auth.users` instead.
- Verification: `npm.cmd run build`, `npm.cmd run lint`, `npm.cmd run test`. Node smoke scripts + manual flows. `npm run lint` = oxlint (only-export-components/set-state-in-effect warnings are normal repo-wide). CI now runs in `.github/workflows/ci.yml`.
- Do not commit: `venv/`, `.env`, `frontend/.env.local`, `dist/`, APK/keystore files (`*.apk`, `*.keystore`, `*.jks`, `local.properties` - all gitignored). Secrets stay in root `.env`.
- Bundle size: main chunk ~487KB after route-level code-splitting; `html5-qrcode` is isolated in the lazy ScanPage chunk. Further splitting is optional.
- Sync tooling: `@supabase/supabase-js` v2+. `vite-plugin-pwa` generates the SW - do not hand-edit `dist/sw.js`.

## Verification
- After frontend changes: `npm.cmd run build`, then `npm.cmd run test` (in `frontend/`).
- After backend changes: `npm.cmd run typecheck`, then `npm.cmd run test` (in `backend/`); `wrangler dev` for a live smoke check.
- Smoke tests (Node, run from repo root with `SUPABASE_URL`/`SUPABASE_ANON_KEY`/`SUPABASE_SERVICE_ROLE_KEY` exported from `.env`): `frontend/scripts/smoke-phase3.mjs` (scan flow), `smoke-phase4.mjs` (admin/bulk), `smoke-phase5.mjs` (announcements/analytics/status), `smoke-phase6.mjs` (Google profile linking), `smoke-offline10.mjs` (sync idempotency + duplicate-review queue), `verify-rls.mjs` (RLS/RPC behavior), `verify-tenant-isolation.mjs` (cross-org isolation, migration `016`). `seed-admin.mjs` recreates the admin login. Exit 0 = green. Smoke runs create real rows - use `SMOKE-TEST-` prefixed names when cleaning up.
- DB sanity: `psql ... -c "SELECT event_id,event_name,status FROM public.events ORDER BY created_at DESC LIMIT 5;"`.
- Manual auth flow: register 7-digit ID -> login -> dashboard -> assign an officer role as ADMIN001 via `/admin` -> officer sees Events/Scan/Analytics.
