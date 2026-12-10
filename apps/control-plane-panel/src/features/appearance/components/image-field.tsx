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

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-col gap-0.5">
        <span id={`${kind}-label`} className="text-sm font-medium">
          {t(`appearance.${kind}`)}
        </span>
        <span className="text-xs text-muted-foreground">{t(`appearance.${kind}Hint`)}</span>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <div
          className={cn(
            "flex h-14 shrink-0 items-center justify-center rounded-md border px-3",
            kind === "favicon" ? "w-14" : "w-40",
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
            <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <ImageIcon className="size-4" aria-hidden="true" />
              {kind === "favicon" ? null : t("appearance.none")}
            </span>
          )}
        </div>
        <div className="flex gap-2">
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
            disabled={disabled || busy}
            onClick={() => input.current?.click()}
          >
            {busy
              ? t("appearance.uploading")
              : value
                ? t("appearance.replace")
                : t("appearance.upload")}
          </Button>
          {value ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={disabled || busy}
              onClick={() => {
                onChange(null)
              }}
            >
              {t("appearance.remove")}
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  )
}
