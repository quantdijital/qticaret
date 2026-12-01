import { useTranslation } from "react-i18next"
import { formatDateTime } from "@qticaret/admin-ui/lib/format"
import { cn } from "@qticaret/admin-ui/lib/utils"
import type { SupportMessage } from "./api"
import { MessageImages } from "./message-images"

const S = "supportDesk"

/** One message: the platform's on the left in a tinted box, the shop's on the right. */
function Message({ requestId, message }: { requestId: string; message: SupportMessage }) {
  const { t } = useTranslation()
  const staff = message.from === "staff"
  return (
    <li className={cn("flex flex-col gap-1", staff ? "items-start" : "items-end")}>
      <p className="text-xs text-muted-foreground">
        {staff ? t(`${S}.thread.fromStaff`, { name: message.author_name }) : message.author_name}
        {" · "}
        <time dateTime={message.created_at}>{formatDateTime(message.created_at)}</time>
      </p>
      {/* Plain text from both sides, drawn as text: never markup */}
      <p
        data-from={message.from}
        className={cn(
          "max-w-[min(42rem,90%)] rounded-lg border px-3 py-2 text-sm break-words whitespace-pre-wrap",
          staff ? "bg-info-soft/60" : "bg-muted/50"
        )}
      >
        {message.body}
      </p>
      <MessageImages requestId={requestId} attachments={message.attachments} />
    </li>
  )
}

/** A request's messages, oldest first, each with its images. */
export function ThreadMessages({
  requestId,
  messages,
}: {
  requestId: string
  messages: SupportMessage[]
}) {
  const { t } = useTranslation()
  return (
    <ol className="flex flex-col gap-4" aria-label={t(`${S}.thread.messages`)}>
      {messages.map((message) => (
        <Message key={message.id} requestId={requestId} message={message} />
      ))}
    </ol>
  )
}
