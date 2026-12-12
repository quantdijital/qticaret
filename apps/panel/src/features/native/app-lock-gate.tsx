import { Lock } from "lucide-react"
import { useCallback, useEffect } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { Button } from "@qticaret/admin-ui/ui/button"
import { startAppLock, unlockApp, useAppLock } from "./app-lock-store"
import { isNativeApp } from "./platform"

const L = "native.lock"

/**
 * The app lock's screen over the signed-in panel (adr/0094 §9): asks for
 * Face ID / fingerprint / passcode when the app comes back after the
 * chosen time, and hides the panel while away so the app switcher shows
 * no orders. Nothing in a browser.
 */
export function AppLockGate() {
  return isNativeApp() ? <NativeAppLock /> : null
}

function NativeAppLock() {
  const { t } = useTranslation()
  const { locked, covered, verifying, failed } = useAppLock()
  useEffect(() => {
    void startAppLock()
  }, [])
  const unlock = useCallback(() => {
    void unlockApp({ reason: t(`${L}.unlockReason`), cancel: t(`${L}.cancel`) }).then((outcome) => {
      if (outcome === "turned-off") {
        toast.info(t(`${L}.turnedOff`))
      }
    })
  }, [t])
  // Locked: the device asks at once; the button is for a closed or refused prompt
  useEffect(() => {
    if (locked) {
      unlock()
    }
  }, [locked, unlock])
  if (!locked && !covered) {
    return null
  }
  if (!locked) {
    return <div aria-hidden="true" className="fixed inset-0 z-(--z-lock) bg-background" />
  }
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="app-lock-title"
      className="fixed inset-0 z-(--z-lock) flex flex-col items-center justify-center gap-4 bg-background px-6 text-center"
    >
      <Lock className="size-10 text-muted-foreground" aria-hidden="true" />
      <div className="flex flex-col gap-1">
        <h2 id="app-lock-title" className="text-lg font-semibold">
          {t(`${L}.lockedTitle`)}
        </h2>
        <p className="text-sm text-muted-foreground">{t(`${L}.lockedHint`)}</p>
      </div>
      {failed ? (
        <p role="alert" className="text-sm text-destructive">
          {t(`${L}.failed`)}
        </p>
      ) : null}
      <Button type="button" disabled={verifying} onClick={unlock}>
        {t(`${L}.unlock`)}
      </Button>
    </div>
  )
}
