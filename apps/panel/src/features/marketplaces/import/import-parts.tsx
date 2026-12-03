import { FileWarning, ImageOff } from "lucide-react"
import { useTranslation } from "react-i18next"
import { StatusBadge } from "@qticaret/admin-ui/patterns/status-badge"
import type { StatusTone } from "@qticaret/admin-ui/patterns/status-badge"
import { Label } from "@qticaret/admin-ui/ui/label"
import { Switch } from "@qticaret/admin-ui/ui/switch"
import { cn } from "@qticaret/admin-ui/lib/utils"
import type {
  ImportDecision,
  ImportItem,
  ImportRun,
} from "@/features/marketplaces/import/import-api"
import { itemErrorKey, reasonKey } from "@/features/marketplaces/import/import-model"

const M = "marketplaces.import"

/** A setting that is on or off, its one line of help under the name. */
export function SwitchRow({
  id,
  label,
  hint,
  checked,
  onChange,
  disabled = false,
}: {
  id: string
  label: string
  hint: string
  checked: boolean
  onChange: (next: boolean) => void
  disabled?: boolean
}) {
  return (
    <div className="flex items-start justify-between gap-4">
      <div className="flex min-w-0 flex-col gap-0.5">
        <Label htmlFor={id}>{label}</Label>
        <p id={`${id}-hint`} className="text-[13px] leading-5 text-muted-foreground">
          {hint}
        </p>
      </div>
      <Switch
        id={id}
        aria-describedby={`${id}-hint`}
        checked={checked}
        disabled={disabled}
        onCheckedChange={onChange}
      />
    </div>
  )
}

/** The marketplace's first picture of a product: a preview only, its address the marketplace's. */
export function RemoteThumb({ src, className }: { src: string | null; className?: string }) {
  return src ? (
    <img
      src={src}
      alt=""
      loading="lazy"
      referrerPolicy="no-referrer"
      className={cn("size-10 shrink-0 rounded-md border object-cover", className)}
    />
  ) : (
    <span
      className={cn(
        "flex size-10 shrink-0 items-center justify-center rounded-md border bg-muted text-muted-foreground",
        className
      )}
    >
      <ImageOff className="size-4" aria-hidden="true" />
    </span>
  )
}

const DECISION_TONES: Readonly<Record<ImportDecision, StatusTone>> = {
  create: "info",
  link: "success",
  skip: "neutral",
  conflict: "warning",
}

/** The scan's word for an item: Yeni ürün, Bağlanacak, Atlanacak, Çakışma. */
export function DecisionBadge({ decision }: { decision: ImportDecision }) {
  const { t } = useTranslation()
  return (
    <StatusBadge tone={DECISION_TONES[decision]}>{t(`${M}.decisions.${decision}`)}</StatusBadge>
  )
}

/**
 * What happens to an item, in a sentence: before the import the seller's
 * choice (or "karar bekliyor" with the reason), after it the result.
 */
export function ItemOutcome({ item }: { item: ImportItem }) {
  const { t } = useTranslation()
  if (item.status === "done") {
    return (
      <span className="text-success-text">
        {t(`${M}.outcome.done.${item.action === "link" ? "link" : "create"}`)}
      </span>
    )
  }
  if (item.status === "failed") {
    return (
      <span className="text-destructive-text" data-testid="import-item-error">
        {t(itemErrorKey(item.error_code))}
      </span>
    )
  }
  if (item.status === "skipped" || item.action === "skip") {
    return (
      <span className="text-muted-foreground">
        {item.decision === "skip" ? t(reasonKey(item.reason_code)) : t(`${M}.outcome.skip`)}
      </span>
    )
  }
  if (item.action === null) {
    return (
      <span className="flex flex-col">
        <span className="font-medium text-warning-text">{t(`${M}.outcome.waiting`)}</span>
        <span className="text-muted-foreground">{t(reasonKey(item.reason_code))}</span>
      </span>
    )
  }
  return (
    <span>
      {t(
        `${M}.outcome.${item.action}${item.action === "link" && item.decision === "conflict" ? "Chosen" : ""}`
      )}
    </span>
  )
}

/**
 * What the scan could not read (contract change 2): rows of the
 * marketplace's answer it skipped, and a catalogue cut at the variant
 * limit. Nothing when it read everything.
 */
export function ScanNotes({ run }: { run: ImportRun }) {
  const { t } = useTranslation()
  const skipped = run.skipped_rows ?? 0
  if (skipped === 0 && !run.truncated) {
    return null
  }
  return (
    <p
      className="flex items-start gap-2 text-sm text-muted-foreground"
      data-testid="import-scan-notes"
    >
      <FileWarning className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <span>
        {[
          run.truncated ? t(`${M}.scanNotes.truncated`) : null,
          skipped > 0 ? t(`${M}.scanNotes.skipped`, { count: skipped }) : null,
        ]
          .filter(Boolean)
          .join(" ")}
      </span>
    </p>
  )
}
