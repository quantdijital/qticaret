import { Save, X } from "lucide-react"
import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { Button } from "@qticaret/admin-ui/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@qticaret/admin-ui/ui/dialog"
import { DeviceToggle } from "@/features/bulk-messages/editor/preview-card"
import type { PreviewDevice } from "@/features/bulk-messages/editor/frame-document"

const D = "bulkMessages.design.canvas"

// The standard dialog stretched over the whole screen, at every width
const WHOLE_SCREEN =
  "inset-0 flex h-dvh max-h-dvh w-screen max-w-none translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden rounded-none border-0 p-0 sm:inset-0 sm:top-0 sm:left-0 sm:h-dvh sm:max-h-dvh sm:w-screen sm:max-w-none sm:translate-x-0 sm:translate-y-0 sm:rounded-none sm:border-0 sm:p-0"

/**
 * The block editor over the whole screen (docs/27 M3): its top bar
 * carries the subject, the screen toggle, "Kaydet" and "Kapat"; Escape
 * first lets the selected block go, then closes. A dialog of its own, so
 * it opens above another (an order e-mail's layout dialog) as well.
 */
export function FullScreenEditor({
  subject,
  device,
  onDevice,
  selected,
  onDeselect,
  onSave,
  saving,
  onClose,
  children,
}: {
  subject: string
  device: PreviewDevice
  onDevice: (device: PreviewDevice) => void
  selected: boolean
  onDeselect: () => void
  onSave: (() => void) | undefined
  saving: boolean
  onClose: () => void
  children: ReactNode
}) {
  const { t } = useTranslation()
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) {
          onClose()
        }
      }}
    >
      <DialogContent
        placement="center"
        showCloseButton={false}
        className={WHOLE_SCREEN}
        // "Geri al" in a toast is outside the dialog: clicking it keeps the editor open
        onInteractOutside={(event) => {
          if ((event.target as Element | null)?.closest("[data-sonner-toaster]")) {
            event.preventDefault()
          }
        }}
        onEscapeKeyDown={(event) => {
          if (selected) {
            event.preventDefault()
            onDeselect()
          }
        }}
      >
        {/* Below the status bar in the store app (adr/0094): "Kapat" stays within reach */}
        <header className="flex flex-wrap items-center gap-3 border-b pt-[calc(0.625rem_+_var(--sat))] pr-[max(1rem,var(--sar))] pb-2.5 pl-[max(1rem,var(--sal))]">
          <div className="flex min-w-0 flex-1 flex-col">
            <DialogTitle className="text-sm font-semibold">{t(`${D}.fullTitle`)}</DialogTitle>
            <DialogDescription className="truncate text-xs text-muted-foreground">
              {subject.trim() === "" ? t("bulkMessages.preview.noSubject") : subject}
            </DialogDescription>
          </div>
          <DeviceToggle value={device} onChange={onDevice} />
          {onSave ? (
            <Button type="button" size="sm" disabled={saving} onClick={onSave}>
              <Save />
              {t(`${D}.save`)}
            </Button>
          ) : null}
          <Button type="button" variant="outline" size="sm" onClick={onClose}>
            <X />
            {t(`${D}.close`)}
          </Button>
        </header>
        {children}
      </DialogContent>
    </Dialog>
  )
}
