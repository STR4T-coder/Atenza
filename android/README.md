# DIGITS Android APK

## Current Architecture

The current APK is a Trusted Web Activity (TWA), not a native rewrite and not a standalone local server. It is a small Android shell that opens the production Flask web app at:

`https://digifox.onrender.com/login`

Runtime flow:

```text
Android APK
	-> Chrome Trusted Web Activity
	-> Flask app on Render
	-> PostgreSQL database hosted by Supabase
```

The APK does not contain the Flask server, database, service-role key, or application data. The web UI, authentication, permissions, QR workflows, reports, and admin tools continue to be controlled by the Flask deployment.

### Supabase relationship

The APK does not connect directly to Supabase. Flask connects to the Supabase PostgreSQL database through `DATABASE_URL` and uses the server environment for protected operations. This preserves the current production permission model and keeps the Supabase service-role key out of the Android package.

Do not add `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL`, SMTP credentials, or any other server secret to Android resources, Java code, or frontend assets.

### Offline behavior

The APK inherits the Flask site's service worker and browser storage behavior. After the app has been opened online, the cached shell can load and officer scans can be queued in IndexedDB while offline. Queued scans are replayed when connectivity returns.

Offline mode does not make the whole system autonomous. These operations still require the Render/Supabase services:

- First launch and login/session validation
- Attendance submission and server-side validation
- Reports, analytics, announcements, and cloud sync
- Profile updates, uploads, and administrative actions

The server remains the source of truth for attendance status, event rules, permissions, and deduplication.

### Android-specific behavior

- Package ID: `ph.edu.digits.attendance`
- Launch path: `/login`
- Display mode: `standalone`
- Orientation: `any`
- Status bar color: `#800020`
- Fallback: Custom Tabs when a verified TWA relationship is unavailable
- Camera access is requested by the web QR scanner when an officer starts scanning

The APK can display the web app even before Digital Asset Links verification, but it may use the browser/custom-tab fallback instead of the full trusted presentation.

## Prerequisites

- Node.js and npm
- JDK 17 or newer
- Android SDK with `platform-tools`, `build-tools`, and an installed Android platform
- `ANDROID_SHA256_CERT_FINGERPRINT` configured in Render after creating the release signing key
- Bubblewrap CLI: `npm.cmd install --global @bubblewrap/cli`

## Build For Testing

The generated Android project lives at the repository root. Build the debug APK from there:

```powershell
gradlew.bat assembleDebug --no-daemon --console=plain
```

The test APK is written to:

`app/build/outputs/apk/debug/app-debug.apk`

The APK, Gradle output, `local.properties`, and signing files are ignored by Git. A debug APK is suitable for device testing only; it is not a Play Store release.

To regenerate the Android project after changing the web manifest:

```powershell
bubblewrap init --manifest https://digifox.onrender.com/static/manifest.json
```

Review the generated `twa-manifest.json` and do not commit machine-specific signing paths or passwords.

## Updating The App

Most application changes belong in the Flask app, templates, and static files. Deploy those changes to Render first, then launch the APK against the same production domain. A new APK is usually unnecessary for web UI or backend changes.

Create a new APK only when changing Android-specific configuration, such as:

- Package ID or app name
- Launch path or display mode
- Android permissions
- Launcher/splash resources
- TWA or signing configuration

The production URL is compiled into the generated Android project. If the domain changes, regenerate the project and rebuild the APK.

## Production release checklist

1. Configure the Android package name and signing key permanently.
2. Set `ANDROID_SHA256_CERT_FINGERPRINT` in Render using the release certificate SHA-256 fingerprint. Flask publishes `assetlinks.json` at the required path.
3. Run `bubblewrap validate` and install the debug APK on a physical Android device.
4. Test login, QR camera permissions, offline scan queue, report downloads, Supabase-backed flows, and external links.
5. Build the signed release APK/AAB only after the production domain and Digital Asset Links verification pass.

The release APK/AAB must be signed with a persistent keystore. Losing or replacing that keystore prevents updates from installing over the existing app. Keep it outside Git and back it up securely.

## Troubleshooting

- Blank or unavailable app: check whether `https://digifox.onrender.com` is awake and reachable.
- Browser/custom-tab appearance: configure `ANDROID_SHA256_CERT_FINGERPRINT` in Render and publish the release certificate fingerprint through `/.well-known/assetlinks.json`.
- QR scanner cannot start: grant camera permission to Chrome or the Android app and test on a physical device.
- Offline scans do not sync: restore connectivity and confirm the Flask batch endpoint is reachable; review the app's offline queue page.
- APK build cannot find the SDK: create `local.properties` with the local SDK path, for example `sdk.dir=C:\\Android`.

The APK is a web wrapper, so the Flask deployment and HTTPS domain must remain available for normal operation.