# DIGITS Android Co-Developer Guide

This guide explains how to work on the current DIGITS Android APK.

## What The APK Is

The APK is a Trusted Web Activity (TWA). It opens the production Flask application instead of containing a separate native implementation.

```text
Android APK -> Chrome TWA -> Flask on Render -> Supabase PostgreSQL
```

The current launch URL is:

```text
https://digifox.onrender.com/login
```

Do not put database credentials, Supabase service-role keys, SMTP passwords, or Flask secrets in the Android project. The APK must never contain server secrets.

## First-Time Setup On Windows

1. Clone the repository and open the repository root in VS Code.
2. Install Node.js, JDK 17+, and the Android SDK.
3. Install frontend dependencies:

```powershell
cd frontend
npm.cmd install
cd ..
```

4. Create `local.properties` in the repository root with the Android SDK path. This file is intentionally ignored by Git:

```properties
sdk.dir=C:\\Android
```

Use the actual SDK path on the machine. Do not commit this file.

5. Confirm the Java and Android tools are available:

```powershell
java -version
adb version
```

## Build The Frontend

The production app is Flask, but the in-repository React SPA can still be checked independently:

```powershell
cd frontend
npm.cmd run build
cd ..
```

The frontend build output is ignored and should not be committed.

## Build The Debug APK

From the repository root:

```powershell
gradlew.bat assembleDebug --no-daemon --console=plain
```

The APK is created at:

```text
app/build/outputs/apk/debug/app-debug.apk
```

The APK is ignored by Git. Send it to a tester through an approved file-sharing method rather than committing it.

Install it on a connected device with:

```powershell
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

The device must have USB debugging enabled. If no device is connected, install the APK manually on a test phone.

## What To Test

- App launches to the login page.
- Login and logout work.
- Student QR generation works.
- Officer QR scanning can request camera permission.
- Attendance scans are recorded online.
- Offline scans are queued locally and replayed after reconnecting.
- Reports and downloads work.
- Admin and officer permissions match the web app.
- The debug modal is restricted as intended.
- External links return to the expected browser behavior.

The APK is not fully standalone. Login, server validation, database writes, reports, analytics, announcements, and uploads require the Render/Supabase services. Offline support is primarily for cached app loading and queued attendance scans.

## Files To Commit

These are project files and should remain available to the team:

- `app/`
- `gradle/`
- `gradlew`
- `gradlew.bat`
- `build.gradle`
- `settings.gradle`
- `gradle.properties`
- `android/twa-manifest.json`
- `android/README.md`
- `android/CO-DEVELOPER-GUIDE.md`
- Flask templates, static files, and backend changes

## Files Not To Commit

These are machine-specific, generated, or secret files:

- `local.properties`
- `.gradle/`
- `build/`
- `app/build/`
- `frontend/node_modules/`
- `frontend/dist/`
- `*.apk` and `*.aab`
- `*.keystore` and `*.jks`
- `.env` and other environment files
- Gradle logs and temporary build logs

The repository `.gitignore` already excludes these categories. Verify before committing:

```powershell
git status --short --ignored
```

## Environment And Secrets

Ask the project owner for development environment values through a secure channel. Never paste secrets into source files, issue comments, commits, APK resources, or JavaScript bundles.

The production Flask deployment needs its server-side environment variables in Render. A co-developer normally does not need the production service-role key to build the APK.

## TWA And Release Changes

Most UI or backend changes do not require an APK rebuild. Deploy Flask changes to Render and test the same APK against the production URL.

A new APK is needed when changing:

- Package ID
- App name or launcher name
- Start URL
- TWA display mode or orientation
- Android permissions
- Launcher or splash resources
- Signing configuration

Release APK/AAB builds require the permanent release keystore. The keystore must be backed up securely and must never be committed. Replacing it later can prevent users from installing updates over the existing app.

For trusted full-screen TWA behavior, configure the release certificate fingerprint in Render with `ANDROID_SHA256_CERT_FINGERPRINT`. The Flask app publishes the Digital Asset Links response at:

```text
https://digifox.onrender.com/.well-known/assetlinks.json
```

## Common Problems

### SDK location not found

Create or update root `local.properties`:

```properties
sdk.dir=C:\\Android
```

Use the correct local SDK path.

### App opens in a browser or custom tab

The APK can fall back to Custom Tabs when Digital Asset Links verification is not configured. Confirm the package ID, release certificate fingerprint, Render environment variable, and HTTPS endpoint.

### Camera does not open

Grant camera permission on the Android device and test on a physical device. Browser permission and Android permission are separate.

### Offline scans do not sync

Restore network access, keep the app open long enough for replay, and check the app's offline queue page. Server-side attendance rules still apply when queued scans are submitted.

### Build output appears in Git

Do not force-add generated files. Check `.gitignore` and run:

```powershell
git check-ignore -v local.properties app/build/outputs/apk/debug/app-debug.apk frontend/node_modules
```
