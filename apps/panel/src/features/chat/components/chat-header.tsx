import { PanelLeft, SquarePen } from "lucide-react"
import { useTranslation } from "react-i18next"
import { Button } from "@qticaret/admin-ui/ui/button"
import type { useHistoryOpen } from "../use-history-open"
import { PlannedButton } from "./planned-dialog"

/**
 * The thread's own header from a tablet up: the history's toggle (docked
 * beside the thread, or a drawer), the conversation's title, the planned
 * actions and a new chat. A phone's top bar holds these (ChatPhoneBar).
 */
export function ChatHeader({
  title,
  history,
  showNew,
  onDrawer,
  onNew,
}: {
  title: string
  history: ReturnType<typeof useHistoryOpen>
  /** The new-chat button: not while the docked list shows its own, nor on a new chat. */
  showNew: boolean
  onDrawer: () => void
  onNew: () => void
}) {
  const { t } = useTranslation()
  return (
    // Hidden by CSS on a phone too, before its width is known
    <header className="flex h-12 shrink-0 items-center gap-1 border-b px-2 max-md:hidden md:px-3">
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        className="text-muted-foreground"
        aria-label={
          history.docked
            ? t(history.open ? "ai.chat.history.hide" : "ai.chat.history.show")
            : t("ai.chat.openList")
        }
        aria-expanded={history.docked ? history.open : undefined}
        onClick={() => {
          if (history.docked) {
            history.setOpen(!history.open)
          } else {
            onDrawer()
          }
        }}
      >
        <PanelLeft aria-hidden="true" />
      </Button>
      <h2 className="min-w-0 flex-1 truncate px-1 text-sm font-medium">{title}</h2>
      <PlannedButton compact={false} />
      {showNew ? (
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={t("ai.chat.newChat")}
          onClick={onNew}
        >
          <SquarePen aria-hidden="true" />
        </Button>
      ) : null}
    </header>
  )
}
