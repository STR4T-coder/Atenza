# DIGITS Testing Guide

Run these checks from the repository root. Use test accounts and test student records only. Keep all environment values private.

## 1. Local checks

Use `npm.cmd` on Windows:

```powershell
cd frontend
npm.cmd run lint
npm.cmd run build
cd ..
```

Compile the Flask sources and build the Android package:

```powershell
.\.venv-1\Scripts\python.exe -m compileall -q app.py check_db_simple.py check_db.py migrate_sqlite_to_pg.py
gradlew.bat test lint --no-daemon --console=plain
gradlew.bat assembleDebug --no-daemon --console=plain
```

Pass criteria:

- Frontend lint and build exit successfully.
- Python reports no syntax errors.
- Android `test`, `lint`, and `assembleDebug` complete successfully.
- `app/build/outputs/apk/debug/app-debug.apk` exists.

## 2. Supabase smoke tests

These tests need the canonical Supabase URL, anon key, and service-role key. Set them only in the current PowerShell session or load them from an ignored local file. Never put them in Android resources, frontend source, or Git.

```powershell
$env:SUPABASE_URL = "https://your-project.supabase.co"
$env:SUPABASE_ANON_KEY = "your-anon-key"
$env:SUPABASE_SERVICE_ROLE_KEY = "your-service-role-key"
```

Run the scripts sequentially:

```powershell
node frontend/scripts/smoke-phase3.mjs
node frontend/scripts/smoke-phase4.mjs
node frontend/scripts/smoke-phase5.mjs
node frontend/scripts/smoke-phase6.mjs
node frontend/scripts/verify-rls.mjs
```

Expected coverage:

- Phase 3: event creation, AM scans, duplicate rejection, and attendance summaries.
- Phase 4: bulk import, user activation, officer roles, profile claiming, and cleanup.
- Phase 5: announcements, notifications, analytics, and closed-event scan rejection.
- Phase 6: Google-profile linking rules and cleanup.
- `verify-rls.mjs`: row-level security behavior.

Every check should print `PASS` and each script should exit with code 0. The scripts create temporary records. Confirm cleanup completed before repeating a run. Phase 3 prints its event ID for manual cleanup if needed.

## 3. Production web checks

Before testing the APK, check the deployed service:

```powershell
Invoke-WebRequest https://digifox.onrender.com/login -UseBasicParsing
Invoke-WebRequest https://digifox.onrender.com/static/manifest.json -UseBasicParsing
Invoke-WebRequest https://digifox.onrender.com/.well-known/assetlinks.json -UseBasicParsing
```

The login page and manifest should return HTTP 200. The asset-links endpoint should return HTTP 200 after `ANDROID_SHA256_CERT_FINGERPRINT` is configured in Render. Without that setting, the APK may use the Custom Tabs fallback.

## 4. Install and test the APK

Connect a physical Android device with USB debugging enabled:

```powershell
adb devices
adb install -r app\build\outputs\apk\debug\app-debug.apk
```

Record pass or fail for each workflow:

1. Launch the app and confirm it opens `/login`.
2. Sign in with a test account and confirm the dashboard loads.
3. Sign out, relaunch, and confirm session behavior.
4. As a student, open the personal QR page and verify the QR is readable.
5. As an admin, create an event and assign an officer role to a test profile.
6. As an officer, open the scanner, grant camera permission, scan a student QR, and confirm the attendance result.
7. Scan the same student and session again; confirm the duplicate is rejected.
8. Open attendance, reports, analytics, announcements, notifications, and settings.
9. Test an external link and confirm the expected browser behavior.

## 5. Offline scan test

Complete one online scan first so the app shell and service worker are cached:

1. Open the offline queue page and confirm it is available.
2. Disable network connectivity on the device.
3. Scan a valid student QR or enter the student ID manually.
4. Confirm the scan is queued, not falsely reported as synced.
5. Restore connectivity.
6. Confirm the queue replays and the attendance record appears once online.
7. Repeat the scan and confirm server-side deduplication still applies.

Login, permissions, server validation, reports, analytics, uploads, and final attendance state still require Render and Supabase while offline.

## 6. Q&A acceptance testing

Use these questions during a live QA review. The answer is the expected result. Mark each item `Pass` or `Fail` in the test record.

### Access and authentication

**Q: Does the app open the production login page?**  
**A:** The app opens `/login` over HTTPS without a blank page, redirect loop, or certificate warning.

**Q: Can a valid test user sign in and sign out?**  
**A:** Sign-in opens the correct dashboard for that user, and sign-out returns to the login page and removes protected access.

**Q: Can an unauthenticated user open an attendance or admin page directly?**  
**A:** The route guard redirects the user to login and no protected data is displayed.

### Roles and permissions

**Q: Can an administrator create an event and assign an officer role?**  
**A:** The event is created, the role appears on the test profile, and the officer sees the permitted Events, Scan, and Analytics features.

**Q: Can a regular student create events or access admin tools?**  
**A:** The controls are hidden or denied, and direct requests are rejected by the server.

**Q: Can a class or year representative perform only the actions allowed for that role?**  
**A:** Officer-only visibility is present, but restricted event-management actions remain unavailable.

### QR and attendance

**Q: Does a student QR contain the expected student and event information?**  
**A:** The QR is readable and the scanner identifies the correct student and event.

**Q: Does a valid officer scan record attendance?**  
**A:** The scan returns the expected Present or Late result and the attendance summary updates.

**Q: What happens when the same student and session are scanned twice?**  
**A:** The second scan is rejected as a duplicate and does not create a second attendance record.

**Q: What happens when scanning a disabled, unknown, or invalid student ID?**  
**A:** The scan is rejected with a clear error and no attendance record is created.

**Q: What happens when scanning a completed or cancelled event?**  
**A:** The server rejects the scan even if the scanner screen is still open.

### Offline and recovery

**Q: What happens when the network is disabled after the app has been opened online?**  
**A:** A valid scan is placed in the offline queue and is not falsely shown as synchronized.

**Q: What happens after connectivity returns?**  
**A:** The queued scan is replayed once, receives the server result, and remains visible in the attendance history.

**Q: Does offline mode allow login, permissions, or final attendance validation without the server?**  
**A:** No. Those operations remain dependent on Render and Supabase.

### Data and security

**Q: Can the Android package reveal database or server credentials?**  
**A:** No. The APK contains the TWA configuration only; service-role keys, database URLs, SMTP credentials, and passwords are absent.

**Q: Are reports, analytics, announcements, and notifications available to the correct roles?**  
**A:** Authorized users can load the appropriate data, while unauthorized users receive no protected data.

## 7. Test record

For each run, record the date, commit or APK version, device and Android version, network state, test role, result, and any event or attendance ID needed for cleanup.

A release candidate is ready only when the local checks, Supabase smoke tests, production web checks, online device workflows, and offline replay all pass.
