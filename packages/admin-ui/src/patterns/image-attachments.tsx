import { AlertCircle, ImagePlus, Loader2, X } from "lucide-react"
import { useRef } from "react"
import { useTranslation } from "react-i18next"
import type { ImageDraft } from "../hooks/use-image-drafts"
import { ADMIN_UI_NS } from "../i18n"
import { cn } from "../lib/utils"
import { Button } from "../ui/button"

/** "Görsel ekle": the file picker, several images at once, the offered types only. */
export function AttachImagesButton({
  onFiles,
  accept,
  disabled = false,
}: {
  onFiles: (files: File[]) => void
  /** Media types, comma separated (`image/jpeg,image/png,image/webp`). */
  accept: string
  disabled?: boolean
}) {
  const { t } = useTranslation(ADMIN_UI_NS)
  const input = useRef<HTMLInputElement>(null)
  return (
    <>
      <Button
        type="button"
        variant="outline"
        disabled={disabled}
        onClick={() => {
          input.current?.click()
        }}
      >
        <ImagePlus />
        {t("attachments.add")}
      </Button>
      <input
        ref={input}
        type="file"
        multiple
        accept={accept}
        hidden
        tabIndex={-1}
        aria-hidden="true"
        onChange={(event) => {
          const files = [...(event.target.files ?? [])]
          // The same file may be picked again after it was removed
          event.target.value = ""
          if (files.length > 0) {
            onFiles(files)
          }
        }}
      />
    </>
  )
}

/**
 * The images picked for a message, before it is sent: each from the file
 * itself, uploading under a spinner, failed with its reason, every one
 * with a remove button. Wraps on a narrow screen.
 */
export function ImageDraftList({
  drafts,
  onRemove,
}: {
  drafts: readonly ImageDraft[]
  onRemove: (key: string) => void
}) {
  const { t } = useTranslation(ADMIN_UI_NS)
  if (drafts.length === 0) {
    return null
  }
  return (
    <ul aria-label={t("attachments.drafts")} className="flex flex-wrap gap-2">
      {drafts.map((draft) => (
        <li
          key={draft.key}
          data-status={draft.status}
          className={cn(
            "relative size-20 overflow-hidden rounded-md border bg-muted",
            draft.status === "failed" && "border-destructive"
          )}
        >
          {draft.preview ? (
            <img src={draft.preview} alt={draft.name} className="size-full object-cover" />
          ) : (
            <span className="sr-only">{draft.name}</span>
          )}
          {draft.status === "uploading" ? (
            <span className="absolute inset-0 flex items-center justify-center bg-background/60">
              <Loader2 className="size-5 animate-spin" aria-hidden="true" />
              <span className="sr-only">{t("attachments.uploading")}</span>
            </span>
          ) : null}
          {draft.status === "failed" ? (
            <span
              className="absolute inset-x-0 bottom-0 flex items-center gap-1 bg-destructive px-1 py-0.5 text-[11px] text-destructive-foreground"
              title={draft.error ?? undefined}
            >
              <AlertCircle className="size-3 shrink-0" aria-hidden="true" />
              <span className="truncate">{draft.error ?? t("attachments.failed")}</span>
            </span>
          ) : null}
          <button
            type="button"
            aria-label={t("attachments.remove", { name: draft.name })}
            onClick={() => {
              onRemove(draft.key)
            }}
            className="absolute top-1 right-1 flex size-6 items-center justify-center rounded-full bg-background/90 text-foreground shadow-card outline-none hover:bg-background focus-visible:outline-2 focus-visible:outline-ring"
          >
            <X className="size-3.5" aria-hidden="true" />
          </button>
        </li>
      ))}
    </ul>
  )
}
