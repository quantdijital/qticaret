import { Loader2, SendHorizontal } from "lucide-react"
import { useTranslation } from "react-i18next"
import { SUPPORT_BODY_MAX } from "@qticaret/types/control-plane"
import { useFileDrop } from "@qticaret/admin-ui/hooks/use-file-drop"
import { CountedField } from "@qticaret/admin-ui/patterns/field-counter"
import { AttachImagesButton, ImageDraftList } from "@qticaret/admin-ui/patterns/image-attachments"
import { cn } from "@qticaret/admin-ui/lib/utils"
import { Button } from "@qticaret/admin-ui/ui/button"
import { Textarea } from "@qticaret/admin-ui/ui/textarea"
import { SUPPORT_IMAGE_ACCEPT } from "./use-support-images"
import type { useSupportImages } from "./use-support-images"

const S = "supportDesk"

interface ReplyComposerProps {
  value: string
  onChange: (value: string) => void
  onSend: () => void
  sending: boolean
  images: ReturnType<typeof useSupportImages>
}

/**
 * The answer box at the foot of a request's conversation: plain text up to
 * the contract's length and up to five images (picked, pasted or dropped
 * on it), sent with the button or Ctrl/⌘ + Enter. A blank answer, or one
 * whose images are still uploading or failed, is not sent. The page keeps
 * the words and images (its leave guard asks first).
 */
export function ReplyComposer({ value, onChange, onSend, sending, images }: ReplyComposerProps) {
  const { t } = useTranslation()
  const text = value.trim()
  const ready =
    !sending &&
    text !== "" &&
    text.length <= SUPPORT_BODY_MAX &&
    !images.uploading &&
    !images.failed
  const { dragging, dropProps, onPaste } = useFileDrop(images.add, sending)
  return (
    <form
      noValidate
      {...dropProps}
      className={cn(
        "flex flex-col gap-2 rounded-md",
        dragging && "outline-2 outline-offset-4 outline-primary outline-dashed"
      )}
      onSubmit={(event) => {
        event.preventDefault()
        if (ready) {
          onSend()
        }
      }}
    >
      <label htmlFor="support-reply" className="sr-only">
        {t(`${S}.thread.reply`)}
      </label>
      <CountedField count={value.length} max={SUPPORT_BODY_MAX}>
        <Textarea
          id="support-reply"
          rows={3}
          value={value}
          maxLength={SUPPORT_BODY_MAX}
          placeholder={t(`${S}.thread.replyPlaceholder`)}
          className="max-h-60 min-h-20 resize-y"
          onPaste={onPaste}
          onChange={(event) => {
            onChange(event.target.value)
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" && (event.ctrlKey || event.metaKey) && ready) {
              event.preventDefault()
              onSend()
            }
          }}
        />
      </CountedField>
      <ImageDraftList drafts={images.drafts} onRemove={images.remove} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
          <AttachImagesButton
            accept={SUPPORT_IMAGE_ACCEPT}
            onFiles={images.add}
            disabled={sending}
          />
          {/* What the button takes, beside it rather than alone at the form's foot */}
          <p className="min-w-0 text-xs text-muted-foreground">{t(`${S}.images.hint`)}</p>
        </div>
        <Button type="submit" disabled={!ready}>
          {sending ? <Loader2 className="animate-spin" /> : <SendHorizontal />}
          {t(`${S}.thread.send`)}
        </Button>
      </div>
    </form>
  )
}
