import { useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { SUPPORT_BODY_MAX } from "@qticaret/types/control-plane"
import { cn } from "@qticaret/admin-ui/lib/utils"
import { Button } from "@qticaret/admin-ui/ui/button"
import { Label } from "@qticaret/admin-ui/ui/label"
import { Switch } from "@qticaret/admin-ui/ui/switch"
import { Textarea } from "@qticaret/admin-ui/ui/textarea"
import { useReply } from "@/features/support/api"
import { errorText } from "@/lib/errors"

/**
 * A reply to the shop under the staff member's name, or an internal note
 * the shop never sees (the switch). Plain text, up to the contract's
 * length; a blank one is not sent. Kept while it fails, emptied once sent.
 */
export function Composer({ id, onTyping }: { id: string; onTyping: (dirty: boolean) => void }) {
  const { t } = useTranslation()
  const reply = useReply(id)
  const [body, setBody] = useState("")
  const [internal, setInternal] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const blank = body.trim() === ""
  const send = () => {
    if (blank || reply.isPending) {
      return
    }
    setFailure(null)
    reply.mutate(
      { body, internal },
      {
        onSuccess: () => {
          toast.success(t(internal ? "support.composer.noted" : "support.composer.sent"))
          setBody("")
          setInternal(false)
          onTyping(false)
        },
        onError: (error) => {
          setFailure(errorText(t, error))
        },
      }
    )
  }
  return (
    <div
      className={cn(
        "flex flex-col gap-3 border-t px-4 py-3 sm:px-5",
        internal && "border-dashed border-t-warning bg-warning-soft/40"
      )}
    >
      <Label htmlFor="support-reply" className="sr-only">
        {t(internal ? "support.composer.noteLabel" : "support.composer.label")}
      </Label>
      <Textarea
        id="support-reply"
        rows={3}
        maxLength={SUPPORT_BODY_MAX}
        value={body}
        placeholder={t(
          internal ? "support.composer.notePlaceholder" : "support.composer.placeholder"
        )}
        className="max-h-60 min-h-20 resize-y"
        onChange={(event) => {
          setBody(event.target.value)
          onTyping(event.target.value.trim() !== "")
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
            event.preventDefault()
            send()
          }
        }}
      />
      {failure ? (
        <p role="alert" className="text-sm text-destructive">
          {failure}
        </p>
      ) : null}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2">
          <Switch id="support-internal" checked={internal} onCheckedChange={setInternal} />
          <Label htmlFor="support-internal" className="font-normal">
            {t("support.composer.internal")}
          </Label>
        </div>
        <Button onClick={send} disabled={blank || reply.isPending}>
          {t(internal ? "support.composer.saveNote" : "support.composer.send")}
        </Button>
      </div>
    </div>
  )
}
