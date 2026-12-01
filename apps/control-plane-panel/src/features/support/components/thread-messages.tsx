import { useTranslation } from "react-i18next"
import { formatDateTime } from "@qticaret/admin-ui/lib/format"
import { cn } from "@qticaret/admin-ui/lib/utils"
import type { SupportThreadMessage } from "@/features/support/api"
import { MessageImages } from "@/features/support/components/message-images"

// The shop's words on the left, ours on the right; a note dashed and amber, never the shop's
const BUBBLE = {
  shop: "mr-auto border bg-muted/60",
  staff: "ml-auto border border-primary/20 bg-primary/5",
  internal: "ml-auto border border-dashed border-warning bg-warning-soft",
} as const

function Message({ requestId, message }: { requestId: string; message: SupportThreadMessage }) {
  const { t } = useTranslation()
  const kind = message.internal ? "internal" : message.from
  const who =
    message.from === "shop"
      ? t("support.thread.fromShop", { name: message.author_name })
      : message.author_name
  return (
    <li
      data-kind={kind}
      className={cn(
        "flex w-full max-w-[42rem] flex-col gap-1.5 rounded-lg px-4 py-3",
        BUBBLE[kind]
      )}
    >
      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
        <span className="font-medium text-foreground">{who}</span>
        {message.internal ? (
          <span className="font-medium text-warning-text">{t("support.thread.internal")}</span>
        ) : null}
        <span className="tabular-nums">{formatDateTime(message.created_at)}</span>
      </div>
      {/* Plain text from the shop or staff: a text node, never markup */}
      <p className="text-sm break-words whitespace-pre-wrap">{message.body}</p>
      <MessageImages requestId={requestId} attachments={message.attachments} />
      {message.internal ? (
        <p className="text-xs text-warning-text">{t("support.thread.internalHint")}</p>
      ) : null}
    </li>
  )
}

/** A request's messages, oldest first, with their images: the shop's, our replies and our internal notes. */
export function ThreadMessages({
  requestId,
  messages,
}: {
  requestId: string
  messages: SupportThreadMessage[]
}) {
  const { t } = useTranslation()
  return (
    <ol aria-label={t("support.thread.messages")} className="flex flex-col gap-3">
      {messages.map((message) => (
        <Message key={message.id} requestId={requestId} message={message} />
      ))}
    </ol>
  )
}
