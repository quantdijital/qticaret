import { ScanBarcode } from "lucide-react"
import { useState } from "react"
import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { Button } from "@qticaret/admin-ui/ui/button"
import { cn } from "@qticaret/admin-ui/lib/utils"
import { ScanError, openAppSettings, scanBarcode } from "./barcode"
import { isNativeApp } from "./platform"

const S = "native.scan"

/** Reads a barcode with the camera and hands its code over; the reasons it could not, said. */
export function ScanBarcodeButton({ onScan }: { onScan: (code: string) => void }) {
  const { t } = useTranslation()
  const [busy, setBusy] = useState(false)
  const scan = async () => {
    setBusy(true)
    try {
      const code = await scanBarcode({
        cancel: t(`${S}.cancel`),
        torch: t(`${S}.torch`),
        hint: t(`${S}.hint`),
      })
      if (code) {
        onScan(code)
      }
    } catch (error) {
      const reason = error instanceof ScanError ? error.reason : "failed"
      if (reason === "permission") {
        toast.error(t(`${S}.permission`), {
          action: {
            label: t(`${S}.openSettings`),
            onClick: () => {
              void openAppSettings()
            },
          },
        })
      } else if (reason === "installing") {
        toast.info(t(`${S}.installing`))
      } else {
        toast.error(t(`${S}.failed`))
      }
    } finally {
      setBusy(false)
    }
  }
  return (
    <Button
      type="button"
      variant="outline"
      size="icon"
      className="shrink-0"
      aria-label={t(`${S}.button`)}
      title={t(`${S}.button`)}
      disabled={busy}
      onClick={() => {
        void scan()
      }}
    >
      <ScanBarcode />
    </Button>
  )
}

/**
 * A list's search box with a scan button beside it, in the store app
 * (adr/0094 §9): the scanned code becomes the search. In a browser the
 * box alone, as it was.
 */
export function SearchWithScan({
  children,
  onScan,
  className,
}: {
  children: ReactNode
  onScan: (code: string) => void
  className?: string
}) {
  if (!isNativeApp()) {
    return <>{children}</>
  }
  return (
    <div className={cn("flex w-full min-w-0 items-center gap-2", className)}>
      {children}
      <ScanBarcodeButton onScan={onScan} />
    </div>
  )
}
