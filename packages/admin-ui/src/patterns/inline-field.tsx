import { Loader2 } from "lucide-react"
import { useEffect, useId, useRef, useState } from "react"
import type { KeyboardEvent, ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { ADMIN_UI_NS } from "../i18n"
import { Button } from "../ui/button"
import { cn } from "../lib/utils"

const FOCUSABLE =
  'input:not([disabled]), textarea:not([disabled]), button[role="radio"]:not([disabled]), [role="radio"]:not([disabled]), select:not([disabled])'

export interface InlineFieldProps {
  /** What the value is ("Paket", "Ek süre"); the edit button names it too. */
  label: string
  /** The value as read, while closed. */
  value: ReactNode
  /** A line under the value while closed (where it comes from, why). */
  hint?: ReactNode
  /** Off: read only, no edit button (a role that may not change it). */
  editable?: boolean
  /** The editor's fields, drawn only while open. */
  children: ReactNode
  /** Under the fields: what saving will do (a limit's before and after). */
  preview?: ReactNode
  /** The save button names the change ("Paketi değiştir"), never a bare "Tamam". */
  saveLabel: string
  canSave: boolean
  saving: boolean
  /** The control plane's refusal, said in place (role="alert"). */
  error?: string | null
  /** Opening: start the draft from the value. */
  onOpen?: () => void
  /** Closing without saving: drop the draft. */
  onCancel?: () => void
  /** Save; call `close` once it went. */
  onSave: (close: () => void) => void
  className?: string
}

/**
 * One value of a record changed where it is read (docs/18 §7 "Yerinde
 * düzenleme"): the label and value with a "Değiştir" beside them; open,
 * the value turns into its fields with what saving does beneath and a
 * save that names the change. Escape or "Vazgeç" puts it back as it was;
 * the focus goes into the first field on opening and back to "Değiştir"
 * on closing. No dialog: the rest of the page stays in view.
 */
export function InlineField({
  label,
  value,
  hint,
  editable = true,
  children,
  preview,
  saveLabel,
  canSave,
  saving,
  error,
  onOpen,
  onCancel,
  onSave,
  className,
}: InlineFieldProps) {
  const { t } = useTranslation(ADMIN_UI_NS)
  const id = useId()
  const [open, setOpen] = useState(false)
  const editor = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const back = useRef(false)
  useEffect(() => {
    if (open) {
      editor.current?.querySelector<HTMLElement>(FOCUSABLE)?.focus()
    } else if (back.current) {
      back.current = false
      trigger.current?.focus()
    }
  }, [open])
  const close = () => {
    back.current = true
    setOpen(false)
  }
  const cancel = () => {
    onCancel?.()
    close()
  }
  const keys = (event: KeyboardEvent) => {
    if (event.key === "Escape" && !saving) {
      event.stopPropagation()
      cancel()
    }
  }
  return (
    <div
      role="group"
      aria-labelledby={`${id}-label`}
      className={cn("flex flex-col gap-2 py-3 first:pt-0 last:pb-0", className)}
    >
      <div className="flex min-w-0 items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <span id={`${id}-label`} className="text-[13px] text-muted-foreground">
            {label}
          </span>
          {open ? null : (
            <>
              <span className="min-w-0 text-sm font-medium wrap-break-word">{value}</span>
              {hint ? <span className="text-[13px] text-muted-foreground">{hint}</span> : null}
            </>
          )}
        </div>
        {editable && !open ? (
          <Button
            ref={trigger}
            type="button"
            variant="ghost"
            size="sm"
            className="-mr-2 shrink-0"
            aria-label={t("inline.changeName", { name: label })}
            onClick={() => {
              onOpen?.()
              setOpen(true)
            }}
          >
            {t("inline.change")}
          </Button>
        ) : null}
      </div>
      {open ? (
        <div
          ref={editor}
          id={`${id}-editor`}
          className="flex flex-col gap-3"
          onKeyDown={keys}
          aria-busy={saving}
        >
          {children}
          {preview}
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              disabled={!canSave || saving}
              onClick={() => {
                onSave(close)
              }}
            >
              {saving ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
              {saveLabel}
            </Button>
            <Button type="button" size="sm" variant="cancel" disabled={saving} onClick={cancel}>
              {t("inline.cancel")}
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  )
}
