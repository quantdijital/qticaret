import { useState } from "react"
import { useTranslation } from "react-i18next"
import { ReasonFields, reasonReady } from "@qticaret/admin-ui/patterns/reason-fields"
import type { ReasonDraft } from "@qticaret/admin-ui/patterns/reason-fields"
import type { Result } from "@qticaret/admin-ui/patterns/result-line"
import { Checkbox } from "@qticaret/admin-ui/ui/checkbox"
import { Label } from "@qticaret/admin-ui/ui/label"
import { flagName, flagText } from "@/features/packages/format"
import type { EffectiveFlag, FeatureOverride } from "@/features/tenants/api"
import { useRemoveFeatureOverride, useSetFeatureOverride } from "@/features/tenants/mutations"
import { dayOf, endOfDay, today } from "@/features/tenants/override-days"
import { errorText } from "@/lib/errors"
import { EditorActions } from "./editor-actions"

/**
 * A shop's own value for one platform flag (adr/0061 Ek C9), in its row
 * of "Platform özellikleri" (no dialog): on or off, why, until when. As
 * the limits' exceptions; the undo puts the exception back as it was.
 */
export function FeatureOverrideEditor({
  tenantId,
  flag,
  override,
  onClose,
  onDone,
}: {
  tenantId: string
  flag: EffectiveFlag
  override: FeatureOverride | null
  onClose: () => void
  onDone: (result: Result) => void
}) {
  const { t } = useTranslation()
  const set = useSetFeatureOverride(tenantId)
  const remove = useRemoveFeatureOverride(tenantId)
  const [enabled, setEnabled] = useState(override?.enabled ?? !flag.value)
  const [draft, setDraft] = useState<ReasonDraft>({
    reason: override?.reason ?? "",
    until: override?.expires_at ? dayOf(override.expires_at) : "",
  })
  const [failure, setFailure] = useState<string | null>(null)
  const name = flagName(t, flag.key)
  const fail = (error: unknown) => {
    setFailure(errorText(t, error))
  }
  const undo = () =>
    override
      ? set.mutateAsync({
          key: override.key,
          enabled: override.enabled,
          reason: override.reason,
          expires_at: override.expires_at,
        })
      : remove.mutateAsync(flag.key)
  const id = `feature-override-${flag.key}`
  return (
    <div className="flex max-w-2xl flex-col gap-4 pt-3">
      <p className="text-[13px] text-muted-foreground">
        {t("flags.overrideText", { value: flagText(t, flag.package ?? flag.default) })}
      </p>
      <div className="flex items-center gap-2">
        <Checkbox
          id={`${id}-enabled`}
          checked={enabled}
          onCheckedChange={(checked) => {
            setEnabled(checked === true)
          }}
        />
        <Label htmlFor={`${id}-enabled`} className="font-normal">
          {t("flags.enabledFor", { name })}
        </Label>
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
        canSave={reasonReady(draft, today())}
        saving={set.isPending}
        removing={remove.isPending}
        error={failure}
        {...(override ? { removeLabel: t("override.remove") } : {})}
        onCancel={onClose}
        onRemove={() => {
          setFailure(null)
          remove.mutate(flag.key, {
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
              key: flag.key,
              enabled,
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
