import { Check, X } from "lucide-react"
import { useCallback, useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { ADMIN_UI_NS } from "../i18n"
import { Button } from "../ui/button"
import { cn } from "../lib/utils"

/** What a change did, in words that name it, and how to take it back if it can be. */
export interface Result {
  text: string
  /** Takes the change back; resolves once the control plane did. Missing: no honest undo. */
  undo?: (() => Promise<unknown>) | undefined
}

const TOAST_MS = 10_000

/**
 * The change's toast with "Geri al" (`sonner`), for ten seconds. The same
 * undo stays on the page in a `ResultLine`, which does not time out
 * (WCAG 2.2.1): the toast is the quick way, never the only one.
 */
export function undoToast(result: Result, undoLabel: string): void {
  const { undo } = result
  toast.success(result.text, {
    duration: TOAST_MS,
    ...(undo
      ? {
          action: {
            label: undoLabel,
            onClick: () => {
              void undo()
            },
          },
        }
      : {}),
  })
}

/**
 * The last change on a part of the page, with its undo: `show` says it
 * (the toast and the line), `clear` takes the line away, `undo` runs the
 * undo once and clears the line when it went.
 */
export function useResult(): {
  result: Result | null
  undoing: boolean
  show: (result: Result) => void
  clear: () => void
  undo: () => void
} {
  const { t } = useTranslation(ADMIN_UI_NS)
  const [result, setResult] = useState<Result | null>(null)
  const [undoing, setUndoing] = useState(false)
  const show = useCallback(
    (done: Result) => {
      const undo = done.undo
      const shown: Result = {
        text: done.text,
        undo: undo
          ? async () => {
              setUndoing(true)
              try {
                await undo()
                setResult(null)
              } catch {
                // The line stays with its undo; the caller's undo says why it did not go
              } finally {
                setUndoing(false)
              }
            }
          : undefined,
      }
      setResult(shown)
      undoToast(shown, t("undo.undo"))
    },
    [t]
  )
  const clear = useCallback(() => {
    setResult(null)
  }, [])
  const undo = useCallback(() => {
    void result?.undo?.()
  }, [result])
  return { result, undoing, show, clear, undo }
}

/**
 * The line under a part that says what its last change did (role="status")
 * with "Geri al" when there is an honest undo, and a cross to dismiss it.
 * It stays until the next change or the cross: no time limit.
 */
export function ResultLine({
  result,
  undoing = false,
  onUndo,
  onClear,
  className,
}: {
  result: Result | null
  undoing?: boolean
  onUndo: () => void
  onClear: () => void
  className?: string
}) {
  const { t } = useTranslation(ADMIN_UI_NS)
  return (
    <div role="status" className={cn(result ? "" : "sr-only", className)}>
      {result ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-success/40 bg-success-soft px-3 py-2 text-sm">
          <Check className="size-4 shrink-0 text-success" aria-hidden="true" />
          <span className="min-w-0 flex-1">{result.text}</span>
          {result.undo ? (
            <Button type="button" size="sm" variant="outline" disabled={undoing} onClick={onUndo}>
              {t(undoing ? "undo.undoing" : "undo.undo")}
            </Button>
          ) : null}
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="size-7"
            aria-label={t("undo.dismiss")}
            onClick={onClear}
          >
            <X aria-hidden="true" />
          </Button>
        </div>
      ) : null}
    </div>
  )
}
