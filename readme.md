# Atenza — DIGITS QR Attendance

Atenza records attendance at DIGITS events. Students show an event QR code, officers scan it at arrival and departure, and the team reviews attendance before issuing sanctions.

**[Open Atenza](https://digits-attendance.pages.dev/)** · [Event-day guide](#event-day-guide) · [Troubleshooting](#troubleshooting) · [Developer setup](#developer-setup)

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

> **[Staging](https://atenza-staging.pages.dev/) and production share the same Supabase database and API.** Use an isolated project and synthetic accounts for write tests, migrations and load tests.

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

GitHub Actions publishes the web app to Cloudflare Pages from [staging](.github/workflows/staging-pages.yml) and [main](.github/workflows/deploy-cloudflare-pages.yml). Check the Worker’s Supabase target before deploying backend changes: the checked-in [Worker configuration](backend/wrangler.toml) points to a different project from the Pages workflows.

## Future plans

The current focus is DIGITS. The deferred [LNU university-wide pilot proposal](docs/LNU_UNIVERSITY_MVP.md) covers shared student accounts, multiple memberships and organization-specific sanctions.
