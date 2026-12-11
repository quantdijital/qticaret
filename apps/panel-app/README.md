# Quant Ticaret Panel (Capacitor)

The shop panel (`apps/panel`) bundled into an iOS and Android app (adr/0094, Ek 2026-12-11).
The app holds the panel's own build (`vite build --mode app` → `apps/panel/dist-app`); it never
loads a remote page (no `server.url`).

- App id: `com.quantdijital.panel` · name: "Quant Ticaret Panel"
- Capacitor 8.6.3 (9.x is younger than the workspace's 14-day `minimumReleaseAge`; stay on 8:
  `@aparajita/capacitor-biometric-auth` 10 wants Capacitor 8) · tokens in the Keychain/Keystore
  via `capacitor-secure-storage-plugin` 0.14.2
- Native plugins (the panel's code calls them only in the app build): camera barcodes on
  Android `@capacitor-mlkit/barcode-scanning` 8.2.2 (Google's code scanner), on iPhone the app's
  own `CameraBarcode` plugin (see "Barcodes" below), Face ID / fingerprint app lock
  `@aparajita/capacitor-biometric-auth` 10.0.0, push `@capacitor-firebase/messaging` 8.6.0
  (8.7.0 is younger than `minimumReleaseAge`), an open app's push on Android
  `@capacitor/local-notifications` 8.3.1 (9.x wants Capacitor 9), `@capacitor/app` 8.1.2,
  `@capacitor/preferences` 8.0.1.
- **iOS takes an allowlist of npm plugins** (`ios.includePlugins` in `capacitor.config.ts`):
  everything but ML Kit and local notifications (Android only). A plugin added to `package.json` must be added there too, or `cap sync`
  leaves it out of the iPhone app.
- Origins the backend must allow (`STAFF_APP_ORIGINS`): `capacitor://localhost` (iOS),
  `https://localhost` (Android), Capacitor's defaults; do not set `server.hostname`/schemes.

## Distribution

- **Turkey only.** In App Store Connect (Pricing and Availability) and Play Console (Countries /
  regions) the app is offered in Turkey alone; the platform's shops, contracts and KVKK texts are
  Turkish.
- **iPhone only at launch** (`TARGETED_DEVICE_FAMILY = 1`; no iPad screenshots or review). The
  iPad build is a later, separate decision.
- iOS 15.0 or newer (Capacitor 8's and Firebase 12's minimum).

## Barcodes

The list searches' scan button (`apps/panel/src/features/native/barcode.ts`) reads EAN-13,
EAN-8, UPC-A, UPC-E, Code 128, Code 39, ITF and QR.

- **Android:** ML Kit's Google code scanner (Google's own screen, no camera permission of ours;
  the first scan on a phone downloads the module).
- **iPhone:** the app's own plugin on AVFoundation, in the App target
  (`ios/App/App/CameraBarcodePlugin.swift`, `BarcodeScannerViewController.swift`; registered in
  `PanelBridgeViewController.swift`). A full-screen camera with a frame, a hint, a red "Vazgeç"
  and a flashlight button; the texts come from the panel's translations (`native.scan.*`). It
  asks for the camera (`NSCameraUsageDescription`); after a refusal the panel offers the Settings
  app. Apple reads a UPC-A as an EAN-13 with a leading 0; the panel turns it back into 12 digits,
  as ML Kit gives it on Android. Without a camera (the simulator) a scan says it failed.
- ML Kit stays out of the iPhone build because Google ML Kit ships no arm64 simulator build:
  with it the app built for x86_64 only and the iOS 26 simulator on Apple Silicon refused it.

## Push notifications

The app gets staff pushes through FCM on both phones (`@capacitor-firebase/messaging`; an
iPhone's arrive over APNs, but the app registers its **FCM** token, since the shop backend talks
to FCM only). Settings › My account › Notifications ("Bu telefonda bildirim al") asks the phone's
permission on the tap and saves the token as a `kind: "fcm"` device
(`POST /admin/staff/me/push-devices`); the device list, alert groups and test push are the web
panel's. The token is saved again as the app opens and whenever FCM hands out a new one; signing
out removes the device and drops the token at FCM. Panel code: `apps/panel/src/features/push/app-*.ts`.

### What the owner provides (never committed: both files are in `.gitignore`)

1. A Firebase project (console.firebase.google.com) with two apps: iOS bundle id and Android
   package `com.quantdijital.panel`.
2. **iOS:** download `GoogleService-Info.plist` and put it at
   `apps/panel-app/ios/App/App/GoogleService-Info.plist`. Do not add it to the Xcode project: the
   build phase "Copy Firebase config if present" bundles it when it is there.
3. **Android:** download `google-services.json` and put it at
   `apps/panel-app/android/app/google-services.json`. `app/build.gradle` applies the
   google-services plugin only when the file is there.
4. **APNs key:** in the Apple Developer account, Keys › create a key with "Apple Push
   Notifications service (APNs)" and download the `.p8` (once). Upload it in Firebase Console ›
   Project settings › Cloud Messaging › Apple app configuration › APNs Authentication Key, with
   its Key ID and the Team ID. Nothing of it goes into this repository.
5. The shop backend's FCM service account (`fcm_enabled` in `GET /admin/staff/me/push-devices`)
   must belong to the same Firebase project.

Without the files the app builds and runs; push stays off and the setting says it is not set up
in this version. iOS: the app's `Push Notifications` capability is the `aps-environment`
entitlement (`App/App.entitlements`; Xcode signs it as `production` for App Store builds), and
`remote-notification` is in Info.plist's background modes. `FirebaseApp.configure()` runs only
when the plist is in the bundle. Android 13+ asks `POST_NOTIFICATIONS` on the tap.

- **Android channel:** the app makes `shop_alerts` ("Mağaza bildirimleri", high importance: a
  heads-up banner) as it starts, and the backend sends every push to it
  (`android.notification.channel_id`, `apps/backend/src/lib/clients/fcm.ts`). An app that has not
  made it yet gets FCM's default channel.
- **While the app is open:** iOS shows the push itself (`presentationOptions` in
  `capacitor.config.ts`). Android's FCM shows nothing then, so the app posts it as a local
  notification on the same channel, its page kept for the tap (`app-push-display.ts`). In the
  background the phone shows the push and the app is not told, so nothing shows twice. The local
  notification's small icon is the plugin's default until a monochrome notification icon lands
  (then set it for both: `LocalNotifications.smallIcon` and FCM's
  `default_notification_icon` meta-data). It shows only while this phone's push record is a
  member's and on (not after a sign-out or an ended session). The plugin's alarm and boot-restore
  receivers and `RECEIVE_BOOT_COMPLETED`/`SCHEDULE_EXACT_ALARM` are removed in
  `AndroidManifest.xml` (`tools:node="remove"`): nothing is ever scheduled.
- **A session that ends without a sign-out** (a 401, or a 403 saying 2FA is asked again or the
  member was removed; any other 403 keeps it) drops the FCM token too (`forgetSession` →
  `forgetEndedAppSession`); there is no session left to remove the server's record with, so the
  server's next send fails and removes it. A token that could not be dropped is tried again as
  the app starts and comes back to the front, signed in or not (`app-push-start.ts`).

### Rules

- **Never subscribe to an FCM topic.** A topic is a broadcast anyone with the server key can
  reach; each message goes to one device token the shop backend holds for one staff member
  (`staff_push_device`), so a member removed from the team stops getting them.
- **A tap opens a panel path only.** `data.url` is taken only when it is a path in the panel:
  it starts with a single `/`, and is refused when it starts with `//`, holds a backslash (`\`),
  or is an absolute URL (any `scheme:`); it is then resolved, and refused when its dot segments
  (`/.//x`, `/a/..//x`, `/%2e%2e//x`) fold into `//`, or it holds an encoded slash (`%2F`); the
  resolved path is the one opened (`panel-path.ts`). A refused value opens the panel's home. Nothing from a
  notification is ever handed to the system browser or loaded as a remote page.
- The notification carries no personal data (order number and a short line at most), as on the
  web push of adr/0094 stage 1.

## Build

```sh
# The control plane's entry gate (e-mail + password → the shops it opens); baked into the build
export VITE_APP_ENTRY_URL=https://cp.<platform>
pnpm --filter @qticaret/panel-app build:app   # panel app build + cap sync
pnpm --filter @qticaret/panel-app open:ios     # Xcode
pnpm --filter @qticaret/panel-app open:android # Android Studio
```

`build:app` is deliberately not called `build`: `turbo run build` (CI) must not run `cap sync`.
After a change to the panel, run `build:app` again; native projects only change with plugins.

Requirements: Node 22+, Xcode 26+ and CocoaPods (iOS), Android Studio with SDK 36 and JDK 21
(Android).

The iOS project uses **CocoaPods** (set up first for Google ML Kit, which ships no Swift package;
moving to Swift Package Manager is a separate change). `cap sync` runs `pod install`; open
`ios/App/App.xcworkspace`, not the `.xcodeproj`. `Podfile.lock` is committed; `Pods/` is not.

### Debug builds from the command line

The app runs on the iOS simulator on Apple Silicon (arm64; for development and App Store
screenshots). The simulator has no camera: the scan button says the barcode could not be read.

```sh
# iOS simulator, no signing; then boot a simulator, install and launch
xcodebuild -workspace ios/App/App.xcworkspace -scheme App -configuration Debug \
  -destination 'platform=iOS Simulator,name=iPhone 17' -derivedDataPath ios/App/build/sim \
  CODE_SIGNING_ALLOWED=NO build
xcrun simctl boot 'iPhone 17'
xcrun simctl install booted ios/App/build/sim/Build/Products/Debug-iphonesimulator/App.app
xcrun simctl launch booted com.quantdijital.panel
# iPhone build check, no signing
xcodebuild -workspace ios/App/App.xcworkspace -scheme App -configuration Debug \
  -sdk iphoneos -destination 'generic/platform=iOS' CODE_SIGNING_ALLOWED=NO build
# Android: JDK 21. Android Studio's bundled JDK is 25 now, which Gradle 8.14 cannot run
# ("Unsupported class file major version 69"); Homebrew's openjdk@21 works.
cd android && JAVA_HOME=/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home \
  ./gradlew assembleDebug
```

Local development against a local backend: the app accepts `http://localhost` panel addresses
only in a development build (`import.meta.env.DEV`); release builds take https only.

## App icon and splash

The mark is "Q/": a near-black Q (#131311) and the brand's orange slash (#EE4E29) on white,
outlined from Hanken Grotesk ExtraBold (SIL OFL 1.1; brand note and wordmarks in `docs/marka/`).
The sources are in `assets/` (outlined SVG, no font needed):

| Source | Becomes |
|---|---|
| `icon.svg` (1024, opaque white, mark 65 % wide) | iOS `AppIcon` (one 1024 universal image, no alpha); Android legacy `ic_launcher` / `ic_launcher_round` (Android 7.x) |
| `icon-foreground.svg` (1024 = 108dp, transparent, every point inside the 66dp circle) | Android adaptive `ic_launcher_foreground` on the white `@color/ic_launcher_background`, and the themed (Android 13+) `ic_launcher_monochrome` |
| `splash.svg` (2732, white, mark 16 % wide) | iOS `Splash.imageset` (launch screen, aspect fill); Android `drawable*/splash.png` (cropped per size) |
| `notification.svg` (96 = 24dp, white on transparent) | Android `drawable-*/ic_stat_qt.png` (24–96 px), FCM's default notification icon; the shade tints it `@color/notification_accent` (#EE4E29) |

After changing a source, regenerate every native file and commit them with it:

```sh
pnpm --filter @qticaret/panel-app assets   # node assets/generate.mjs (sharp)
```

`assets/icon.png` and `assets/icon-foreground.png` are the 1024 renders of the sources (for the
store listings). Android 12+ shows the adaptive icon on white as its splash
(`windowSplashScreenBackground`); iOS shows `Splash` from `LaunchScreen.storyboard`.

**Opening animation.** On a cold start the panel plays a short opening (~1.4 s): the splash's
"Q/" opens into "QUANT / TİCARET", then lifts away into the app
(`apps/panel/src/features/native/intro/`). Its overlay is written into the app build's
`index.html` (`vite build --mode app` only), and its first frame is the splash itself: the same
white, the Q/ at the same size and place (iOS: the aspect-filled 2732 square; Android 12+: the
adaptive icon measured at 285dp). The shell keeps its splash over the web view until the page says
the overlay is on screen (`AppIntro.shown()`, a plugin in `PanelBridgeViewController.swift` and
`AppIntroPlugin.java`; 3 s at most), so no blank page shows in between. Not on resume, not on a
reload in the same session; with reduced motion the still mark simply fades once the app is ready.
If the splash's mark changes (size or place in `splash.svg` / `icon-foreground.svg`), change the
first-frame numbers in `intro-markup.ts` with it.

## Signing and stores (owner's individual accounts)

- **Apple:** in Xcode, target `App` → Signing & Capabilities → Team = the owner's individual
  Apple Developer account; bundle id `com.quantdijital.panel` (register it under Identifiers).
  Archive (Product → Archive) and upload through the Organizer to App Store Connect. Review
  notes: one app for every shop, the shop is chosen at sign-in (guideline 4.2.6); give the
  reviewer a demo shop account with 2FA off.
- **App Review sign-in (adr/0094 Ek 2026-12-11 §8):** the reviewer cannot read the mailed entry
  code, so the control plane takes a fixed code for one address. Make a staff member in the demo
  shop only (no real data there, 2FA off, its own password), wait for the shop's next staff
  report (at most an hour), then where the control plane runs:
  `pnpm --filter control-plane cp:app-review-code email=<demo address>` and put the two printed
  lines (`APP_REVIEW_EMAIL`, `APP_REVIEW_CODE_HASH`) in its env, restart it. In App Store Connect →
  App Review Information → "Sign-in required": **User name** = the demo address, **Password** =
  the demo staff member's password. In **Notes**: "1. Enter the user name as the e-mail and tap
  Continue. 2. When asked for the 6-digit e-mail code, enter `<the printed code>` (no e-mail is
  sent to this review address). 3. Choose the shop `<demo shop name>`. 4. Sign in with the same
  user name and the password above." Remove both variables once the review is over; a new review
  gets a new code.
- **Google:** create an upload keystore once and keep it outside the repository
  (`keytool -genkeypair -v -keystore upload.jks -alias upload -keyalg RSA -keysize 2048 -validity 10000`);
  Android Studio → Build → Generate Signed App Bundle, then upload the `.aab` to Play Console
  under the owner's account with Play App Signing on. Never commit the keystore or its passwords.
- Android backups are off (`android:allowBackup="false"`) so a reinstall never restores tokens
  the new install cannot decrypt.

## Later (separate PRs)

The barcode and app-lock screens
(the plugins are installed here, their panel code comes with its own PR); downloads through the
native share sheet (today a file is fetched with the bearer and handed to the web view as a blob,
which WKWebView may not save). Not in the app yet: Google connections (Search Console, Merchant
Center) and the password reset / invitation pages; those are done on the web panel.
