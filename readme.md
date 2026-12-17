# Atenza — DIGITS QR Attendance

**Open Atenza:** <https://digits-attendance.pages.dev/>

Atenza records attendance at DIGITS events. Students show an event QR code, officers scan it at arrival and departure, and the team reviews attendance before issuing sanctions.

[Event-day guide](#event-day-guide) · [Troubleshooting](#troubleshooting) · [Developer setup](#developer-setup)

## Event-day guide

### Students

1. Sign in and open **My QR code**. Choose the event you’re attending.
2. Download the QR code before leaving Wi-Fi. Each event has a different code.
3. Show the code when you arrive **and** when you leave. If the event has morning and afternoon sessions, repeat for each required session.
4. Check **Recent attendance** on your dashboard. If a scan is missing, tell the scanning officer which event and session you attended.

### Scanning officers

| When | What to do |
| --- | --- |
| Before the event | While online, sign in with your own account, open **Scan**, allow camera access and select the event. Check the event date in Philippine time. |
| At the entrance | Select the correct AM or PM **Time-in** session. Check the result after each scan. |
| At the exit | Switch to the matching **Time-out** session. Use the same event QR code. |
| Before leaving | Check **Scan Reviews → Queued scans** on each device. Upload pending scans and flag anything that needs review. |

### If the connection drops

**Queued** means the scan is saved on that device. It does not yet confirm attendance on the server.

1. Keep the scanner tab open. If you turn on **Offline Mode**, automatic uploads pause even after the connection returns.
2. Reconnect using the same device, browser, officer account and organization. Open **Scan Reviews** and select **Replay now**.
3. Check the result before clearing browser data or returning a shared device. A scan uploaded after an event closes needs review by a different administrator. Replay preserves the original scan time and officer.

### Administrators and finance officers

Resolve pending scans and review incomplete attendance **before generating sanctions**. DIGITS charges **₱50 per missed or incomplete event**, including a time-in without a time-out.

| Task | Where to go |
| --- | --- |
| Set up an event and its session times | **Officer hub → Create Event** |
| Review late uploads | **Scan Reviews** |
| Assign or remove officer roles | **Admin → Manage officers** |
| Generate sanctions or record payment | **Sanctions** |
| Compare assessed, collected and outstanding amounts by event | **Analytics → Sanctions** |

Administrators, the President, Treasurers, Auditors and their finance deputies can manage sanctions. Students can view their own obligations under **Sanctions**.

## Troubleshooting

| Problem | First step |
| --- | --- |
| Camera won’t start | Allow camera access for Atenza in the browser. Officers can also use **Manual entry**. |
| QR code is for another event | Compare the event selected on the scanner with the event shown under the student’s QR code. |
| A scan is marked as a duplicate | Check the student, event and session in scan history. For departure, confirm the scanner is set to **Time-out**. |
| Queued scans appear to be missing | Return to the original browser and officer account. Keep the site data intact while investigating. |
| A team member cannot see a tool | Ask an administrator to verify their active role in the selected organization. |

## Developer setup

> **Treat the existing [staging](https://atenza-staging.pages.dev/) site as production until the cutover below is verified.** Restrict access during the transition. Use only synthetic accounts in an isolated project for write tests.

### Run the web app locally

Install Node.js 22 and npm. Ask the project maintainer for an isolated Supabase project with the Atenza schema, a publishable key and a test account. From the repository root, run these commands in PowerShell:

```powershell
cd frontend
npm.cmd ci
$env:VITE_SUPABASE_URL = 'https://YOUR-TEST-PROJECT.supabase.co'
$env:VITE_SUPABASE_ANON_KEY = 'YOUR-PUBLISHABLE-KEY'
npm.cmd run dev
```

Open [localhost:4321](http://localhost:4321). For features that require the Worker, set `VITE_API_BASE` to the matching test API before starting the frontend. Keep service-role keys out of all `VITE_` variables.

### Find the code and run checks

| Area | Source | Checks from that folder |
| --- | --- | --- |
| Astro, React and TypeScript web app | [frontend](frontend/) | `npm.cmd run build` and `npm.cmd run test` |
| Hono API on Cloudflare Workers | [backend](backend/) | `npm.cmd ci`, `npm.cmd run typecheck` and `npm.cmd run test` |
| Supabase policies, attendance rules and indexes | [SQL migrations](frontend/supabase/migrations/) | Review the numbered SQL changes against the target schema before applying them. |

For scanner issues, start with the [offline queue](frontend/src/lib/offline.ts) and [scan reconciliation rules](frontend/supabase/migrations/021_scan_reconciliation.sql). The original Flask app is kept for reference.

### Deployment

### Release through staging

1. Push the release candidate to `staging`. In GitHub Actions, wait for **CI** to pass, including the Worker and Pages deployments. Pull requests run checks only.
2. Check sign-in, scanning, offline replay and report printing with synthetic accounts on staging.
3. Promote the same files to `main`. CI repeats the checks and requires a successful staging run for the current staging tip. A merge commit is fine if its file tree matches staging exactly.

If staging has moved, test the new candidate before promoting it. If the staging run was still in progress, wait for success and rerun the failed release check on `main`. The Worker deploys before Pages; a Pages failure does not roll the Worker back.

### Cloudflare environment cutover

Create protected GitHub environments `production` (main only) and `staging` (staging only). Configure `CLOUDFLARE_ACCOUNT_ID` in each. Use distinct Cloudflare tokens with Pages or Workers permissions limited to their task. Remove the previous shared token once cutover is verified.

| Environment | Pages project → Worker | Environment secrets |
| --- | --- | --- |
| production | `digits-attendance` → `atenza-api` | `PRODUCTION_PAGES_TOKEN`, `PRODUCTION_WORKER_TOKEN`, `PRODUCTION_SUPABASE_ANON_KEY` |
| staging | `atenza-staging` → `atenza-api-test` | `STAGING_PAGES_TOKEN`, `STAGING_WORKER_TOKEN`, `STAGING_SUPABASE_ANON_KEY` |

1. Provision a **new** test Supabase project and set the staging environment variable `STAGING_SUPABASE_URL` to its HTTPS project URL without a trailing slash. Replace the old staging publishable key. Use separate Auth redirect allowlists. Production stays on `wtipcfahcisbbifqtowl`.
2. Set each Worker's `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` directly on its matching Worker. Never put privileged keys in Pages. Verify the Worker URL and bindings before allowing Pages deployment. Use the existing Pages projects; CI does not create them.
3. Test staging first. Verify migrations 021–025 before switching production Pages. Keep `atenza-api-staging` pointed at its original project until existing clients migrate, then retire it and revoke obsolete credentials. Remove or protect historical staging previews still targeting production.

## Future plans

The current focus is DIGITS. The deferred [LNU university-wide pilot proposal](docs/LNU_UNIVERSITY_MVP.md) covers shared student accounts, multiple memberships and organization-specific sanctions.
