import { Loader2 } from "lucide-react"
import { useEffect, useId, useRef, useState } from "react"
import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { ADMIN_UI_NS } from "../i18n"
import { Button } from "../ui/button"
import { cn } from "../lib/utils"
import { REASON_MIN, ReasonFields } from "./reason-fields"

export interface InlineConfirmProps {
  /** What is about to happen, to what ("My L'arte askıya alınıyor"); never "Emin misiniz?". */
  title: string
  /** What follows from it, in a sentence or two. */
  text?: ReactNode
  tone?: "destructive" | "default"
  /** A reason is asked (and goes on the record): its example in the box. */
  reasonPlaceholder?: string
  /** The button names the act ("Askıya al"). */
  confirmLabel: string
  pending?: boolean
  error?: string | null
  onConfirm: (reason: string) => void
  onCancel: () => void
  className?: string
}

/**
 * A step that is hard to undo, asked where it was started (docs/18 §7
 * "Satır içi onay"): a strip under the button with what will happen, the
 * reason when one is needed, and a button that names the act. Escape or
 * "Vazgeç" leaves it. It takes the focus when it opens (into the reason,
 * else onto its button) so a keyboard user lands on it.
 */
export function InlineConfirm({
  title,
  text,
  tone = "destructive",
  reasonPlaceholder,
  confirmLabel,
  pending = false,
  error,
  onConfirm,
  onCancel,
  className,
}: InlineConfirmProps) {
  const { t } = useTranslation(ADMIN_UI_NS)
  const id = useId()
  const [reason, setReason] = useState("")
  const strip = useRef<HTMLElement>(null)
  useEffect(() => {
    // After the menu or button that opened it has let the focus go
    const wait = setTimeout(() => {
      strip.current?.querySelector<HTMLElement>("textarea, button[data-confirm]")?.focus()
    }, 0)
    return () => {
      clearTimeout(wait)
    }
  }, [])
  const asks = reasonPlaceholder !== undefined
  const ready = !asks || reason.trim().length >= REASON_MIN
  return (
    <section
      ref={strip}
      aria-labelledby={`${id}-title`}
      aria-busy={pending}
      onKeyDown={(event) => {
        if (event.key === "Escape" && !pending) {
          event.stopPropagation()
          onCancel()
        }
      }}
      className={cn(
        "flex flex-col gap-3 rounded-lg border p-4",
        tone === "destructive"
          ? "border-destructive/40 bg-destructive-soft"
          : "border-border bg-muted/40",
        className
      )}
    >
      <div className="flex flex-col gap-1">
        <h2 id={`${id}-title`} className="text-sm font-semibold">
          {title}
        </h2>
        {text ? <div className="text-sm text-muted-foreground">{text}</div> : null}
      </div>
      {asks ? (
        <div className="max-w-xl">
          <ReasonFields
            id={id}
            draft={{ reason, until: "" }}
            onChange={(next) => {
              setReason(next.reason)
            }}
            placeholder={reasonPlaceholder}
          />
        </div>
      ) : null}
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          data-confirm=""
          variant={tone === "destructive" ? "destructive" : "default"}
          disabled={!ready || pending}
          onClick={() => {
            onConfirm(reason.trim())
          }}
        >
          {pending ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
          {confirmLabel}
        </Button>
        <Button type="button" variant="cancel" disabled={pending} onClick={onCancel}>
          {t("inline.cancel")}
        </Button>
      </div>
    </section>
  )
}
