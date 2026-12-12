import { PanelLeft, SquarePen } from "lucide-react"
import { useTranslation } from "react-i18next"
import { Button } from "@qticaret/admin-ui/ui/button"
import type { useHistoryOpen } from "../use-history-open"
import { PlannedButton } from "./planned-dialog"

/**
 * The chat's one quiet row from a tablet up, as ChatGPT and Claude keep
 * it: the history's toggle, then the planned actions and a new chat as
 * icons. No bar, no line under it, no title (the top bar's trail names
 * the conversation). A phone's top bar holds these (ChatPhoneBar).
 */
export function ChatHeader({
  history,
  showNew,
  onDrawer,
  onNew,
}: {
  history: ReturnType<typeof useHistoryOpen>
  /** The new-chat button: not on a new chat. */
  showNew: boolean
  onDrawer: () => void
  onNew: () => void
}) {
  const { t } = useTranslation()
  return (
    // Hidden by CSS on a phone too, before its width is known
    <header className="flex h-12 shrink-0 items-center gap-1 px-2 max-md:hidden md:px-3">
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
      <span aria-hidden="true" className="flex-1" />
      <PlannedButton compact />
      {showNew ? (
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="text-muted-foreground"
          aria-label={t("ai.chat.newChat")}
          title={t("ai.chat.newChat")}
          onClick={onNew}
        >
          <SquarePen aria-hidden="true" />
        </Button>
      ) : null}
    </header>
  )
}
