import { History, SquarePen } from "lucide-react"
import { useTranslation } from "react-i18next"
import { PageHeader } from "@qticaret/admin-ui/patterns/page-header"
import { Button } from "@qticaret/admin-ui/ui/button"

/**
 * The chat's place in the phone's top bar (spec §4, prototype 07): back
 * to Daha fazla, the conversation's name in the middle, its history (a
 * sheet from the bottom) and a new chat at the end. Wider screens keep
 * the thread's own header row.
 */
export function ChatPhoneBar({
  title,
  onHistory,
  onNew,
}: {
  title: string
  onHistory: () => void
  onNew: () => void
}) {
  const { t } = useTranslation()
  return (
    <PageHeader
      title={title}
      back={{ to: "/more", label: t("mobile.tabs.more") }}
      action={
        <>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={t("ai.chat.openList")}
            title={t("ai.chat.openList")}
            onClick={onHistory}
          >
            <History className="size-[22px]" aria-hidden="true" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={t("ai.chat.newChat")}
            title={t("ai.chat.newChat")}
            onClick={onNew}
          >
            <SquarePen className="size-[22px]" aria-hidden="true" />
          </Button>
        </>
      }
    />
  )
}
