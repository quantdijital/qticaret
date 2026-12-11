import { isNativeApp } from "@/features/native/platform"
import { settleForgottenRecord } from "./app-push"
import { createShopChannel } from "./app-push-display"

/**
 * The store app's push as the app starts (adr/0094 §9): the shop's Android
 * channel made, and a record left marked by a sign-out or an ended session
 * whose token could not be dropped tried again now and each time the app
 * comes back to the front, signed in or not (security review of PR #758,
 * D2). Nothing on the web panel.
 */
export function startAppPush(): void {
  if (!isNativeApp()) {
    return
  }
  void createShopChannel()
  void settleForgottenRecord()
  void import("@capacitor/app")
    .then(({ App }) =>
      App.addListener("resume", () => {
        void settleForgottenRecord()
      })
    )
    .catch(() => {
      // No app plugin: the next start tries again
    })
}
