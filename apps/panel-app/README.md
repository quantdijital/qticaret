# Quant Ticaret Panel (Capacitor)

The shop panel (`apps/panel`) bundled into an iOS and Android app (adr/0094, Ek 2026-12-11).
The app holds the panel's own build (`vite build --mode app` → `apps/panel/dist-app`); it never
loads a remote page (no `server.url`).

- App id: `com.quantdijital.panel` · name: "Quant Ticaret Panel"
- Capacitor 8.6.3 (9.x is younger than the workspace's 14-day `minimumReleaseAge`; move up once it
  is old enough) · tokens in the Keychain/Keystore via `capacitor-secure-storage-plugin` 0.14.2
- Origins the backend must allow (`STAFF_APP_ORIGINS`): `capacitor://localhost` (iOS),
  `https://localhost` (Android), Capacitor's defaults; do not set `server.hostname`/schemes.

## Build

```sh
# The control plane's entry gate (e-mail code → shop list); baked into the build
export VITE_APP_ENTRY_URL=https://cp.<platform>
pnpm --filter @qticaret/panel-app build:app   # panel app build + cap sync
pnpm --filter @qticaret/panel-app open:ios     # Xcode
pnpm --filter @qticaret/panel-app open:android # Android Studio
```

`build:app` is deliberately not called `build`: `turbo run build` (CI) must not run `cap sync`.
After a change to the panel, run `build:app` again; native projects only change with plugins.

Requirements: Node 22+, Xcode 26+ (iOS), Android Studio with SDK 36 and JDK 21 (Android).

### Debug builds from the command line

```sh
# iOS simulator, no signing
xcodebuild -project ios/App/App.xcodeproj -scheme App -configuration Debug \
  -sdk iphonesimulator -destination 'generic/platform=iOS Simulator' \
  CODE_SIGNING_ALLOWED=NO build
# Android
cd android && ./gradlew assembleDebug
```

Local development against a local backend: the app accepts `http://localhost` panel addresses
only in a development build (`import.meta.env.DEV`); release builds take https only.

## Signing and stores (owner's individual accounts)

- **Apple:** in Xcode, target `App` → Signing & Capabilities → Team = the owner's individual
  Apple Developer account; bundle id `com.quantdijital.panel` (register it under Identifiers).
  Archive (Product → Archive) and upload through the Organizer to App Store Connect. Review
  notes: one app for every shop, the shop is chosen at sign-in (guideline 4.2.6); give the
  reviewer a demo shop account with 2FA off.
- **Google:** create an upload keystore once and keep it outside the repository
  (`keytool -genkeypair -v -keystore upload.jks -alias upload -keyalg RSA -keysize 2048 -validity 10000`);
  Android Studio → Build → Generate Signed App Bundle, then upload the `.aab` to Play Console
  under the owner's account with Play App Signing on. Never commit the keystore or its passwords.
- Android backups are off (`android:allowBackup="false"`) so a reinstall never restores tokens
  the new install cannot decrypt.

## Later (separate PRs)

FCM/APNs push (`staff_push_device.kind = "fcm"`), camera barcode, Face ID unlock; downloads
through the native share sheet (today a file is fetched with the bearer and handed to the web
view as a blob, which WKWebView may not save).
