import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@qticaret/admin-ui/ui/sheet"
import { PlannedButton } from "./planned-dialog"

/**
 * The conversations when they are not docked beside the thread: a drawer
 * from the left on a tablet, a sheet rising from the bottom on a phone
 * (spec §17) with the planned actions in its head.
 */
export function ChatHistorySheet({
  open,
  onOpenChange,
  mobile,
  children,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  mobile: boolean
  /** The conversation list. */
  children: ReactNode
}) {
  const { t } = useTranslation()
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side={mobile ? "bottom" : "left"}
        className={
          mobile
            ? "h-[85dvh] gap-0 rounded-t-xl p-0 pt-2 pb-(--sab)"
            : "w-[85%] gap-0 p-0 pt-12 sm:max-w-80"
        }
      >
        {/* On a phone the sheet's head is one row: its name, the planned actions, the close
            button's room (it stood alone over the list, under the close button; 2026-12-12) */}
        {mobile ? (
          <div className="flex h-12 shrink-0 items-center gap-2 pr-12 pl-4">
            <SheetTitle className="min-w-0 flex-1 truncate text-base font-semibold">
              {t("ai.chat.list")}
            </SheetTitle>
            <PlannedButton compact={false} />
          </div>
        ) : (
          <SheetTitle className="sr-only">{t("ai.chat.list")}</SheetTitle>
        )}
        <SheetDescription className="sr-only">{t("ai.chat.greetingText")}</SheetDescription>
        {children}
      </SheetContent>
    </Sheet>
  )
}
