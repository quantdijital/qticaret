import { Megaphone, Newspaper, ShoppingBag, TicketPercent } from "lucide-react"
import type { LucideIcon } from "lucide-react"
import { useTranslation } from "react-i18next"
import { Button } from "@qticaret/admin-ui/ui/button"
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@qticaret/admin-ui/ui/dialog"
import { STARTERS } from "./templates"
import type { Starter } from "./templates"

const S = "bulkMessages.design.starters"

const ICONS: Record<Starter, LucideIcon> = {
  announcement: Megaphone,
  products: ShoppingBag,
  coupon: TicketPercent,
  newsletter: Newspaper,
}

/**
 * The starter layouts to begin a block e-mail from (docs/27 M3). Picking
 * one replaces what the body holds, and says so when it holds something.
 */
export function StarterGallery({
  open,
  onOpenChange,
  replaces,
  onPick,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** The body has words of its own that the layout would replace. */
  replaces: boolean
  onPick: (starter: Starter) => void
}) {
  const { t } = useTranslation()
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>{t(`${S}.title`)}</DialogTitle>
          <DialogDescription>{t(`${S}.hint`)}</DialogDescription>
        </DialogHeader>
        <DialogBody>
          {replaces ? (
            <p role="alert" className="mb-3 text-[13px] text-warning-text">
              {t(`${S}.replaces`)}
            </p>
          ) : null}
          <ul className="grid gap-3 sm:grid-cols-2">
            {STARTERS.map((starter) => {
              const Icon = ICONS[starter]
              return (
                <li key={starter}>
                  <button
                    type="button"
                    className="flex h-full w-full flex-col items-start gap-1.5 rounded-lg border p-4 text-left transition-colors hover:border-primary hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                    onClick={() => {
                      onPick(starter)
                      onOpenChange(false)
                    }}
                  >
                    <Icon className="size-5 text-muted-foreground" aria-hidden="true" />
                    <span className="text-sm font-semibold">{t(`${S}.${starter}.name`)}</span>
                    <span className="text-xs text-muted-foreground">
                      {t(`${S}.${starter}.about`)}
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        </DialogBody>
        <DialogFooter>
          <Button
            type="button"
            variant="cancel"
            onClick={() => {
              onOpenChange(false)
            }}
          >
            {t("common.cancel")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
