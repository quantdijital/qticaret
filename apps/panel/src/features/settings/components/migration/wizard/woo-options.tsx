import { useTranslation } from "react-i18next"
import { Field } from "@qticaret/admin-ui/patterns/form-section"
import { Input } from "@qticaret/admin-ui/ui/input"
import { RadioGroup, RadioGroupItem } from "@qticaret/admin-ui/ui/radio-group"
import type { WooBring } from "@/features/settings/api/migration-woocommerce"
import type { WizardDraft } from "@/features/settings/components/migration/wizard/state"
import { cn } from "@qticaret/admin-ui/lib/utils"

const W = "settings.migration.woocommerce"
const BRINGS: readonly WooBring[] = ["both", "customer"]

interface WooOptionsProps {
  draft: WizardDraft
  /** The problem the last "İncele" met, as an i18n key. */
  problem: string | null
  onChange: (next: Partial<WizardDraft>) => void
}

/**
 * What a WooCommerce run brings: the customers with their orders, or the
 * customers alone; with orders, an optional first day (the older ones are
 * not read). Two cards of equal height side by side, the day below.
 */
export function WooOptions({ draft, problem, onChange }: WooOptionsProps) {
  const { t } = useTranslation()
  const orders = draft.bring === "both"
  return (
    <div className="flex flex-col gap-3">
      <RadioGroup
        value={draft.bring}
        onValueChange={(next) => {
          const found = BRINGS.find((each) => each === next)
          if (found) {
            onChange({ bring: found })
          }
        }}
        aria-label={t(`${W}.bring.label`)}
        className="grid items-stretch gap-3 sm:grid-cols-2"
      >
        {BRINGS.map((bring) => (
          <label
            key={bring}
            className={cn(
              "flex h-full cursor-pointer items-start gap-2.5 rounded-md border px-3 py-2.5 text-sm",
              draft.bring === bring ? "border-primary bg-primary/5" : "hover:bg-muted/50"
            )}
          >
            <RadioGroupItem value={bring} className="mt-0.5" />
            <span className="flex flex-col gap-0.5">
              <span className="font-medium">{t(`${W}.bring.${bring}.title`)}</span>
              <span className="text-[13px] text-muted-foreground">
                {t(`${W}.bring.${bring}.text`)}
              </span>
            </span>
          </label>
        ))}
      </RadioGroup>
      {orders ? (
        <Field
          label={t(`${W}.since.label`)}
          htmlFor="woo-since"
          hint={t(`${W}.since.hint`)}
          error={problem?.endsWith("errors.since") ? t(problem) : undefined}
        >
          <Input
            id="woo-since"
            type="date"
            placeholder="2024-01-01"
            className="sm:max-w-56"
            max={new Date().toLocaleDateString("sv-SE")}
            value={draft.since}
            onChange={(event) => {
              onChange({ since: event.target.value })
            }}
          />
        </Field>
      ) : null}
    </div>
  )
}
