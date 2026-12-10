import { Loader2 } from "lucide-react"
import { useTranslation } from "react-i18next"
import { Button } from "@qticaret/admin-ui/ui/button"

/**
 * The foot of a row's editor (docs/18 §7 "Yerinde açılan satır"): the
 * control plane's refusal said in place, a save that names the change,
 * "Vazgeç", and the removal on the far side when there is something to
 * remove.
 */
export function EditorActions({
  saveLabel,
  canSave,
  saving,
  removeLabel,
  removing = false,
  error,
  onSave,
  onRemove,
  onCancel,
}: {
  saveLabel: string
  canSave: boolean
  saving: boolean
  removeLabel?: string
  removing?: boolean
  error: string | null
  onSave: () => void
  onRemove?: () => void
  onCancel: () => void
}) {
  const { t } = useTranslation()
  const busy = saving || removing
  return (
    <div className="flex flex-col gap-3">
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" disabled={!canSave || busy} onClick={onSave}>
          {saving ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
          {saveLabel}
        </Button>
        <Button type="button" size="sm" variant="cancel" disabled={busy} onClick={onCancel}>
          {t("common.cancel")}
        </Button>
        {removeLabel && onRemove ? (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="ml-auto text-destructive"
            disabled={busy}
            onClick={onRemove}
          >
            {removing ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
            {removeLabel}
          </Button>
        ) : null}
      </div>
    </div>
  )
}
