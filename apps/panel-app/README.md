# Quant Ticaret Panel (Capacitor)

The shop panel (`apps/panel`) bundled into an iOS and Android app (adr/0094, Ek 2026-12-11).
The app holds the panel's own build (`vite build --mode app` → `apps/panel/dist-app`); it never
loads a remote page (no `server.url`).

- App id: `com.quantdijital.panel` · name: "Quant Ticaret Panel"
- Capacitor 8.6.3 (9.x is younger than the workspace's 14-day `minimumReleaseAge`; stay on 8:
  `@aparajita/capacitor-biometric-auth` 10 wants Capacitor 8) · tokens in the Keychain/Keystore
  via `capacitor-secure-storage-plugin` 0.14.2
- Native plugins (the panel's code calls them only in the app build): camera barcodes
  `@capacitor-mlkit/barcode-scanning` 8.2.2, Face ID / fingerprint app lock
  `@aparajita/capacitor-biometric-auth` 10.0.0, `@capacitor/app` 8.1.2, `@capacitor/preferences`
  8.0.1.
- Origins the backend must allow (`STAFF_APP_ORIGINS`): `capacitor://localhost` (iOS),
  `https://localhost` (Android), Capacitor's defaults; do not set `server.hostname`/schemes.

## Distribution

- **Turkey only.** In App Store Connect (Pricing and Availability) and Play Console (Countries /
  regions) the app is offered in Turkey alone; the platform's shops, contracts and KVKK texts are
  Turkish.
- **iPhone only at launch** (`TARGETED_DEVICE_FAMILY = 1`; no iPad screenshots or review). The
  iPad build is a later, separate decision.
- iOS 15.5 or newer: Google ML Kit (barcodes) asks for it.

## Push notifications (rules for the FCM/APNs PR)

- **Never subscribe to an FCM topic.** A topic is a broadcast anyone with the server key can
  reach; each message goes to one device token the shop backend holds for one staff member
  (`staff_push_device`), so a member removed from the team stops getting them.
- **A tap opens a panel path only.** `data.url` is taken only when it is a path in the panel:
  it starts with a single `/`, and is refused when it starts with `//`, holds a backslash (`\`),
  or is an absolute URL (any `scheme:`); a refused value opens the panel's home. Nothing from a
  notification is ever handed to the system browser or loaded as a remote page.
- The notification carries no personal data (order number and a short line at most), as on the
  web push of adr/0094 stage 1.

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

Requirements: Node 22+, Xcode 26+ and CocoaPods (iOS), Android Studio with SDK 36 and JDK 21
(Android).

The iOS project uses **CocoaPods**, not Swift Package Manager: Google ML Kit (barcodes) ships no
Swift package. `cap sync` runs `pod install`; open `ios/App/App.xcworkspace`, not the
`.xcodeproj`. `Podfile.lock` is committed; `Pods/` is not.

### Debug builds from the command line

```sh
# iOS simulator, no signing
xcodebuild -workspace ios/App/App.xcworkspace -scheme App -configuration Debug \
  -sdk iphonesimulator -destination 'generic/platform=iOS Simulator' \
  CODE_SIGNING_ALLOWED=NO build
# Android: JDK 21. Android Studio's bundled JDK is 25 now, which Gradle 8.14 cannot run
# ("Unsupported class file major version 69"); Homebrew's openjdk@21 works.
cd android && JAVA_HOME=/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home \
  ./gradlew assembleDebug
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

FCM/APNs push (`staff_push_device.kind = "fcm"`, rules above); the barcode and app-lock screens
(the plugins are installed here, their panel code comes with its own PR); downloads through the
native share sheet (today a file is fetched with the bearer and handed to the web view as a blob,
which WKWebView may not save). Not in the app yet: Google connections (Search Console, Merchant
Center) and the password reset / invitation pages; those are done on the web panel.
