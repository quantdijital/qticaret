import { useQueryClient } from "@tanstack/react-query"
import { useId } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { Switch } from "@qticaret/admin-ui/ui/switch"
import type { GoogleStatus } from "@/features/settings/api/google"
import { useSaveSection } from "@/features/settings/api/sections"
import { errorText } from "@/lib/errors"

const G = "settings.marketing.google.english"

/**
 * The English data source in Merchant Center (docs/24 C9, D1-7): its
 * switch turns on only while the shop sells abroad ("Yurt dışı satış");
 * one already on can always be turned off. Hidden before the backend says.
 */
export function MerchantEnglishSource({
  source,
}: {
  source: NonNullable<GoogleStatus["english_source"]>
}) {
  const { t } = useTranslation()
  const hintId = useId()
  const client = useQueryClient()
  const save = useSaveSection<{ merchant_en_enabled: boolean }>("marketing")
  const blocked = !source.enabled && !source.foreign_sales
  return (
    <div className="flex items-start justify-between gap-4 rounded-md border px-4 py-3">
      <div className="flex min-w-0 flex-col gap-0.5">
        <p className="text-sm font-medium">{t(`${G}.title`)}</p>
        <p id={hintId} className="text-[13px] text-muted-foreground">
          {t(blocked ? `${G}.needsForeignSales` : `${G}.hint`)}
        </p>
      </div>
      <Switch
        aria-label={t(`${G}.title`)}
        aria-describedby={hintId}
        checked={source.enabled}
        disabled={blocked || save.isPending}
        onCheckedChange={(next) => {
          save.mutate(
            { merchant_en_enabled: next },
            {
              onSuccess: () => {
                void client.invalidateQueries({ queryKey: ["google"] })
                toast.success(t(next ? `${G}.turnedOn` : `${G}.turnedOff`))
              },
              onError: (failure: unknown) => toast.error(errorText(t, failure)),
            }
          )
        }}
      />
    </div>
  )
}
