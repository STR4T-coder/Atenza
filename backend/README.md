# atenza-api — Hono backend on Cloudflare Workers

Replaces the Flask API surface with a small, auditable Worker. The React app
talks to Supabase directly for normal reads/writes (Auth, PostgREST, RLS, RPCs);
this Worker handles the few jobs that need a trusted server:

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/health` | Liveness probe |
| `GET` | `/.well-known/assetlinks.json` | Android App Links (TWA) verification |
| `GET` | `/api/me` | Returns the caller's Auth user + `isAdmin` |
| `POST` | `/api/scan-qr` | Legacy-compatible single scan → `record_scan` RPC |
| `POST` | `/api/scan-qr/batch` | Offline queue replay → `record_scan` RPC |
| `POST` | `/api/admin/users/:id/delete` | Delete profile **and** its Supabase Auth identity |

Scan writes always go through the database's audited `record_scan` RPC. The
Worker never inserts into `attendance` directly, so the two-write-lane freeze
documented in migration `010` still holds.

## Security model

- Every `/api/*` route except health/assetlinks requires `Authorization: Bearer <supabase-access-token>`.
- The Worker resolves the token with Supabase Auth, then re-checks permissions in
  the database (`current_is_admin()`); RLS still applies to RPCs called with the
  caller's token.
- `SUPABASE_SERVICE_ROLE_KEY` is used only inside the Worker (user lookup +
  Auth identity deletion) and never returned to the client.
- CORS allows only exact `ALLOWED_ORIGINS` entries. Set local origins explicitly in `.dev.vars`; production and staging each allow only their own Pages site.
  Since requests are JWT-authenticated, CORS is a browser convenience, not the
  security boundary.

## Local development

```powershell
cd backend
npm.cmd install
Copy-Item .dev.vars.example .dev.vars   # fill in the two Supabase keys
npm.cmd run dev                         # http://localhost:8787
```

Point the frontend at it by setting `VITE_API_BASE=http://localhost:8787` in
`frontend/.env.local`, then restart `npm run dev` in `frontend/`.

## Deploy

```powershell
cd backend
npx wrangler login
npx wrangler secret put SUPABASE_ANON_KEY
npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY
npx wrangler secret put ANDROID_SHA256_CERT_FINGERPRINT   # optional, comma-separated
npm.cmd run deploy
```

`SUPABASE_URL` and `ANDROID_PACKAGE_NAME` are non-secret and live in
`wrangler.toml`. After the first deploy, note the Worker URL
(`https://atenza-api.<subdomain>.workers.dev`) and set it as `VITE_API_BASE`
for the Pages build (Cloudflare Pages env var or the `VITE_API_BASE` GitHub
secret used by the deploy workflow).

CI: `.github/workflows/ci.yml` runs typecheck + tests; `deploy-cloudflare-worker.yml`
deploys on pushes to `main` that touch `backend/`.

The `CLOUDFLARE_API_TOKEN` used by GitHub Actions needs both
**Account → Cloudflare Pages → Edit** (for the frontend workflow) and
**Account → Workers Scripts → Edit** (for this Worker).

## Tests

```powershell
npm.cmd run typecheck
npm.cmd run test
```

The suite covers payload validation, CORS/origin rules, assetlinks generation,
scan success/duplicate/batch behaviour, and admin deletion against a mocked
`fetch`, so it needs no network or Supabase project.
