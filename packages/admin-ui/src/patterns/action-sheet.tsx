import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { ADMIN_UI_NS } from "../i18n"
import { Button } from "../ui/button"
import { Dialog, DialogClose, DialogContent, DialogTitle } from "../ui/dialog"

/**
 * The phone's "…" (spec §4, §8): the screen's further actions as a stack
 * of 50 px rows in a sheet from the bottom, "Vazgeç" apart under them. The
 * rows are the actions' own controls, drawn full width; one that opens a
 * window of its own opens it over the sheet. `title` names the sheet for
 * screen readers.
 */
export function ActionSheet({
  open,
  onOpenChange,
  title,
  children,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  children: ReactNode
}) {
  const { t } = useTranslation(ADMIN_UI_NS)
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        size="sm"
        showCloseButton={false}
        aria-describedby={undefined}
        className="[&_[data-slot=dialog-scroll]]:gap-3 [&_[data-slot=dialog-scroll]]:p-4 [&_[data-slot=dialog-scroll]]:pb-[max(1rem,var(--sab,0px))]"
      >
        <DialogTitle className="sr-only">{title}</DialogTitle>
        <div
          data-slot="action-sheet"
          className="flex flex-col gap-2 [&_[data-slot=button]]:h-12.5 [&_[data-slot=button]]:w-full [&_[data-slot=button]]:justify-start [&_[data-slot=button]]:rounded-xl [&_[data-slot=button]]:text-base"
        >
          {children}
        </div>
        <DialogClose asChild>
          <Button type="button" variant="cancel" className="h-12.5 w-full rounded-xl text-base">
            {t("common.cancel")}
          </Button>
        </DialogClose>
      </DialogContent>
    </Dialog>
  )
}
