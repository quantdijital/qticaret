import { cpAppearanceImageUrl } from "@qticaret/types/control-plane"
import type { CpAppearanceImageKind } from "@qticaret/types/control-plane"
import { ImageIcon } from "lucide-react"
import { useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { Button } from "@qticaret/admin-ui/ui/button"
import { cn } from "@qticaret/admin-ui/lib/utils"
import { uploadAppearanceImage } from "@/features/appearance/api"
import { errorText } from "@/lib/errors"

// What the file picker offers; the control plane decides again by the bytes (SVG, ICO refused)
const ACCEPT = "image/png,image/jpeg,image/webp"

/**
 * A logo or the site icon: what is chosen now on the ground it is drawn
 * on, and its upload, replacement and removal. An upload is kept by the
 * control plane at once and named here; the look's save makes it the
 * platform's.
 */
export function ImageField({
  kind,
  value,
  onChange,
  disabled,
}: {
  kind: CpAppearanceImageKind
  value: string | null
  onChange: (id: string | null) => void
  disabled: boolean
}) {
  const { t } = useTranslation()
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)

  const pick = async (file: File | undefined) => {
    if (!file) {
      return
    }
    setBusy(true)
    try {
      const image = await uploadAppearanceImage(kind, file)
      onChange(image.id)
    } catch (failure) {
      toast.error(errorText(t, failure))
    } finally {
      setBusy(false)
      if (input.current) {
        input.current.value = ""
      }
    }
  }

  // One row shape for all three (owner, 2026-12-10: "düzensizlik"): the same tile, the
  // text in the middle, the actions in a fixed slot on the right; on a phone the actions
  // go under the text, still in its column. "Kaldır" keeps its place when there is nothing
  // to remove, so no row changes width
  return (
    <div className="grid flex-1 grid-cols-[auto_minmax(0,1fr)] content-center items-center gap-x-4 gap-y-3 py-4 @xl:grid-cols-[auto_minmax(0,1fr)_auto]">
      <div
        className={cn(
          "flex h-14 w-28 shrink-0 items-center justify-center overflow-hidden rounded-md border px-2",
          kind === "logo_dark" ? "bg-sidebar" : "bg-muted/40"
        )}
      >
        {value ? (
          <img
            src={cpAppearanceImageUrl(value)}
            alt={t(`appearance.${kind}`)}
            className={cn("object-contain", kind === "favicon" ? "size-8" : "h-9 max-w-full")}
          />
        ) : (
          <ImageIcon
            className={cn(
              "size-5",
              kind === "logo_dark" ? "text-sidebar-muted-foreground" : "text-muted-foreground"
            )}
            aria-hidden="true"
          />
        )}
      </div>
      <div className="flex min-w-0 flex-col gap-0.5">
        <span id={`${kind}-label`} className="truncate text-sm font-medium">
          {t(`appearance.${kind}`)}
        </span>
        <span
          className="truncate text-xs text-muted-foreground"
          title={t(`appearance.${kind}Hint`)}
        >
          {t(`appearance.${kind}Hint`)}
        </span>
      </div>
      <div className="col-start-2 flex gap-2 @xl:col-start-3 @xl:justify-end">
        <input
          ref={input}
          type="file"
          accept={ACCEPT}
          className="sr-only"
          tabIndex={-1}
          aria-labelledby={`${kind}-label`}
          onChange={(event) => {
            void pick(event.target.files?.[0])
          }}
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="min-w-24"
          disabled={disabled || busy}
          onClick={() => input.current?.click()}
        >
          {busy
            ? t("appearance.uploading")
            : value
              ? t("appearance.replace")
              : t("appearance.upload")}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className={cn("min-w-20", value ? null : "invisible")}
          aria-hidden={value ? undefined : true}
          tabIndex={value ? undefined : -1}
          disabled={disabled || busy || !value}
          onClick={() => {
            onChange(null)
          }}
        >
          {t("appearance.remove")}
        </Button>
      </div>
    </div>
  )
}
