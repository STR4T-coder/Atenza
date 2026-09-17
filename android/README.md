# DIGITS Android APK

This directory prepares a Trusted Web Activity (TWA) wrapper for the production Flask app at `https://digifox.onrender.com`.

## Prerequisites

- Node.js and npm
- JDK 17 or newer
- Android SDK with `platform-tools`, `build-tools`, and an installed Android platform
- `ANDROID_SHA256_CERT_FINGERPRINT` configured in Render after creating the release signing key
- Bubblewrap CLI: `npm.cmd install --global @bubblewrap/cli`

## Generate the Android project

From the repository root:

```powershell
bubblewrap init --manifest android/twa-manifest.json
bubblewrap build
```

The generated project and APK are created by Bubblewrap outside this tracked configuration. Do not commit signing keys, keystores, or generated secrets.

## Production release checklist

1. Configure the Android package name and signing key permanently.
2. Set `ANDROID_SHA256_CERT_FINGERPRINT` in Render using the release certificate SHA-256 fingerprint. Flask publishes `assetlinks.json` at the required path.
3. Run `bubblewrap validate` and install the debug APK on a physical Android device.
4. Test login, QR camera permissions, offline scan queue, report downloads, Supabase-backed flows, and external links.
5. Build the signed release APK/AAB only after the production domain and Digital Asset Links verification pass.

The APK is a web wrapper, so the Flask deployment and HTTPS domain must remain available for the app to function.