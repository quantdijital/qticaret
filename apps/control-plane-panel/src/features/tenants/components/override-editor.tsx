import { useState } from "react"
import { useTranslation } from "react-i18next"
import { isGrantLimit } from "@qticaret/types/control-plane"
import { parseCountInput } from "@qticaret/admin-ui/lib/money-input"
import { NumberField } from "@qticaret/admin-ui/patterns/number-field"
import { ReasonFields, reasonReady } from "@qticaret/admin-ui/patterns/reason-fields"
import type { ReasonDraft } from "@qticaret/admin-ui/patterns/reason-fields"
import type { Result } from "@qticaret/admin-ui/patterns/result-line"
import { Checkbox } from "@qticaret/admin-ui/ui/checkbox"
import { Label } from "@qticaret/admin-ui/ui/label"
import { limitText } from "@/features/packages/format"
import type { EffectiveLimit, Override } from "@/features/tenants/api"
import { useRemoveOverride, useSetOverride } from "@/features/tenants/mutations"
import type { OverrideInput } from "@/features/tenants/mutations"
import { dayOf, endOfDay, today } from "@/features/tenants/override-days"
import { errorText } from "@/lib/errors"
import { EditorActions } from "./editor-actions"

/** The exception as it was, to put back. */
const inputOf = (override: Override): OverrideInput => ({
  key: override.key,
  value: override.value,
  reason: override.reason,
  expires_at: override.expires_at,
})

/**
 * A shop's own value for one limit (adr/0061 §2), in its row of "Plan ve
 * limitler" (docs/18 §7, no dialog): a count (or megabytes) or no limit,
 * why, until when. Saved or removed, the card's result line says so with
 * an undo that puts the exception back as it was.
 */
export function OverrideEditor({
  tenantId,
  limit,
  override,
  onClose,
  onDone,
}: {
  tenantId: string
  limit: EffectiveLimit
  override: Override | null
  onClose: () => void
  onDone: (result: Result) => void
}) {
  const { t } = useTranslation()
  const set = useSetOverride(tenantId)
  const remove = useRemoveOverride(tenantId)
  const [unlimited, setUnlimited] = useState(override?.value === null)
  const [value, setValue] = useState(
    typeof override?.value === "number" ? String(override.value) : ""
  )
  const [draft, setDraft] = useState<ReasonDraft>({
    reason: override?.reason ?? "",
    until: override?.expires_at ? dayOf(override.expires_at) : "",
  })
  const [failure, setFailure] = useState<string | null>(null)
  const amount = parseCountInput(value)
  const ready = reasonReady(draft, today()) && (unlimited || amount !== null)
  const name = t(`limits.keys.${limit.key}`)
  const fail = (error: unknown) => {
    setFailure(errorText(t, error))
  }
  // Back to how it was: the old exception, or none
  const undo = () => (override ? set.mutateAsync(inputOf(override)) : remove.mutateAsync(limit.key))
  const id = `override-${limit.key}`
  return (
    <div className="flex max-w-2xl flex-col gap-4 pt-3">
      <p className="text-[13px] text-muted-foreground">
        {t("override.text", { value: limitText(t, limit.key, limit.package) })}
      </p>
      <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
        <div className="flex w-48 flex-col gap-1.5">
          <Label htmlFor={`${id}-value`}>{t("override.value")}</Label>
          <NumberField
            id={`${id}-value`}
            min={0}
            disabled={unlimited}
            {...(limit.key === "storage_mb" ? { suffix: "MB" } : {})}
            value={value}
            onChange={(event) => {
              setValue(event.target.value)
            }}
          />
        </div>
        {/* A grant is a number of credits, never unlimited (adr/0085 K5) */}
        {isGrantLimit(limit.key) ? null : (
          <div className="flex h-9 items-center gap-2">
            <Checkbox
              id={`${id}-unlimited`}
              checked={unlimited}
              onCheckedChange={(checked) => {
                setUnlimited(checked === true)
              }}
            />
            <Label htmlFor={`${id}-unlimited`} className="font-normal">
              {t("limits.unlimited")}
            </Label>
          </div>
        )}
      </div>
      <ReasonFields
        id={id}
        draft={draft}
        onChange={setDraft}
        placeholder={t("common.placeholder.overrideReason")}
        withUntil
        today={today()}
      />
      <EditorActions
        saveLabel={t("override.save")}
        canSave={ready}
        saving={set.isPending}
        removing={remove.isPending}
        error={failure}
        {...(override ? { removeLabel: t("override.remove") } : {})}
        onCancel={onClose}
        onRemove={() => {
          setFailure(null)
          remove.mutate(limit.key, {
            onSuccess: () => {
              onDone({ text: t("override.removedName", { name }), undo })
              onClose()
            },
            onError: fail,
          })
        }}
        onSave={() => {
          setFailure(null)
          set.mutate(
            {
              key: limit.key,
              value: unlimited ? null : amount,
              reason: draft.reason.trim(),
              expires_at: draft.until ? endOfDay(draft.until) : null,
            },
            {
              onSuccess: () => {
                onDone({ text: t("override.savedName", { name }), undo })
                onClose()
              },
              onError: fail,
            }
          )
        }}
      />
    </div>
  )
}
