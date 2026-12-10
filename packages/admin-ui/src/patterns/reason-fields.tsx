import { useId } from "react"
import { useTranslation } from "react-i18next"
import { ADMIN_UI_NS } from "../i18n"
import { Input } from "../ui/input"
import { Label } from "../ui/label"
import { Textarea } from "../ui/textarea"
import { InlineField } from "./inline-field"
import type { InlineFieldProps } from "./inline-field"

/** Why a change is made, and until when it holds (a day, `YYYY-MM-DD`; empty: no end). */
export interface ReasonDraft {
  reason: string
  until: string
}

export const REASON_MIN = 3

/** The reason is long enough and the last day, if any, not past. */
export const reasonReady = (draft: ReasonDraft, today: string, min = REASON_MIN): boolean =>
  draft.reason.trim().length >= min && (draft.until === "" || draft.until >= today)

/**
 * A reason, and with `withUntil` a last day, for a change that goes on the
 * record (an exception, a grace, a suspension). Every field has its
 * example in the box and its rule under it.
 */
export function ReasonFields({
  id,
  draft,
  onChange,
  placeholder,
  withUntil = false,
  today,
  min = REASON_MIN,
  reasonLabel,
}: {
  id: string
  draft: ReasonDraft
  onChange: (next: ReasonDraft) => void
  /** An example reason for this change ("Bayram tatili; ödeme 20'sinde"). */
  placeholder: string
  withUntil?: boolean
  /** The earliest last day offered. */
  today?: string
  min?: number
  reasonLabel?: string
}) {
  const { t } = useTranslation(ADMIN_UI_NS)
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${id}-reason`}>{reasonLabel ?? t("inline.reason")}</Label>
        <Textarea
          id={`${id}-reason`}
          rows={2}
          maxLength={500}
          placeholder={placeholder}
          aria-describedby={`${id}-reason-help`}
          value={draft.reason}
          onChange={(event) => {
            onChange({ ...draft, reason: event.target.value })
          }}
        />
        <p id={`${id}-reason-help`} className="text-[13px] text-muted-foreground">
          {t("inline.reasonHelp", { count: min })}
        </p>
      </div>
      {withUntil ? (
        <div className="flex flex-col gap-1.5 sm:max-w-56">
          <Label htmlFor={`${id}-until`}>{t("inline.until")}</Label>
          <Input
            id={`${id}-until`}
            type="date"
            min={today}
            placeholder={t("inline.untilPlaceholder")}
            aria-describedby={`${id}-until-help`}
            value={draft.until}
            onChange={(event) => {
              onChange({ ...draft, until: event.target.value })
            }}
          />
          <p id={`${id}-until-help`} className="text-[13px] text-muted-foreground">
            {t("inline.untilHelp")}
          </p>
        </div>
      ) : null}
    </div>
  )
}

/**
 * An `InlineField` whose change needs a reason (and a last day with
 * `withUntil`): the reason fields follow the value's own, and saving waits
 * until the reason is long enough.
 */
export function ReasonedInlineField({
  reason,
  onReason,
  reasonPlaceholder,
  withUntil = false,
  today,
  ready,
  children,
  ...field
}: Omit<InlineFieldProps, "canSave"> & {
  reason: ReasonDraft
  onReason: (next: ReasonDraft) => void
  reasonPlaceholder: string
  withUntil?: boolean
  today: string
  /** The value's own fields are filled right. */
  ready: boolean
}) {
  const id = useId()
  return (
    <InlineField {...field} canSave={ready && reasonReady(reason, today)}>
      {children}
      <ReasonFields
        id={id}
        draft={reason}
        onChange={onReason}
        placeholder={reasonPlaceholder}
        withUntil={withUntil}
        today={today}
      />
    </InlineField>
  )
}
