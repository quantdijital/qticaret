import { useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { SUPPORT_BODY_MAX } from "@qticaret/types/control-plane"
import { useFileDrop } from "@qticaret/admin-ui/hooks/use-file-drop"
import { cn } from "@qticaret/admin-ui/lib/utils"
import { AttachImagesButton, ImageDraftList } from "@qticaret/admin-ui/patterns/image-attachments"
import { Button } from "@qticaret/admin-ui/ui/button"
import { Label } from "@qticaret/admin-ui/ui/label"
import { Switch } from "@qticaret/admin-ui/ui/switch"
import { Textarea } from "@qticaret/admin-ui/ui/textarea"
import { useReply } from "@/features/support/api"
import {
  SUPPORT_IMAGE_ACCEPT,
  useSupportImages,
} from "@/features/support/components/use-support-images"
import { errorText } from "@/lib/errors"

/**
 * A reply to the shop under the staff member's name, or an internal note
 * the shop never sees (the switch), at the foot of the request's
 * conversation. Plain text up to the contract's length and up to five
 * images (picked, pasted or dropped on it), sent with the button or
 * Ctrl/⌘ + Enter; a blank one, or one whose images are still uploading or
 * failed, is not sent. Kept while it fails, emptied once sent.
 */
export function Composer({ id, onTyping }: { id: string; onTyping: (dirty: boolean) => void }) {
  const { t } = useTranslation()
  const reply = useReply(id)
  const images = useSupportImages(id)
  const [body, setBody] = useState("")
  const [internal, setInternal] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const ready = body.trim() !== "" && !reply.isPending && !images.uploading && !images.failed
  const addImages = (files: File[]) => {
    images.add(files)
    onTyping(true)
  }
  const { dragging, dropProps, onPaste } = useFileDrop(addImages, reply.isPending)
  const send = () => {
    if (!ready) {
      return
    }
    setFailure(null)
    reply.mutate(
      { body, internal, attachment_ids: images.ids },
      {
        onSuccess: () => {
          toast.success(t(internal ? "support.composer.noted" : "support.composer.sent"))
          setBody("")
          setInternal(false)
          images.clear()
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
      {...dropProps}
      className={cn(
        "flex flex-col gap-3 border-t px-4 py-3 sm:px-5",
        internal && "border-dashed border-t-warning bg-warning-soft/40",
        dragging && "outline-2 -outline-offset-4 outline-primary outline-dashed"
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
        onPaste={onPaste}
        onChange={(event) => {
          setBody(event.target.value)
          onTyping(event.target.value.trim() !== "" || images.drafts.length > 0)
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
            event.preventDefault()
            send()
          }
        }}
      />
      <ImageDraftList
        drafts={images.drafts}
        onRemove={(key) => {
          images.remove(key)
          onTyping(body.trim() !== "" || images.drafts.length > 1)
        }}
      />
      {failure ? (
        <p role="alert" className="text-sm text-destructive">
          {failure}
        </p>
      ) : null}
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-3">
          <AttachImagesButton
            accept={SUPPORT_IMAGE_ACCEPT}
            onFiles={addImages}
            disabled={reply.isPending}
          />
          <div className="flex items-center gap-2">
            <Switch id="support-internal" checked={internal} onCheckedChange={setInternal} />
            <Label htmlFor="support-internal" className="font-normal">
              {t("support.composer.internal")}
            </Label>
          </div>
        </div>
        <Button onClick={send} disabled={!ready}>
          {t(internal ? "support.composer.saveNote" : "support.composer.send")}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">{t("support.images.hint")}</p>
    </div>
  )
}
