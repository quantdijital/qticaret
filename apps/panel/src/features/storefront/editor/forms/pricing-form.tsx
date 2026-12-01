import { useTranslation } from "react-i18next"
import { ListFooter } from "@/features/settings/components/storefront-rows"
import { PRICING_LIMITS as P, pricingSettingsOf } from "@qticaret/types"
import type { PricingPlan, PricingPlansSection } from "@/features/storefront/api/layout"
import { TextField } from "./fields"
import type { SectionFormProps } from "./form-props"
import { MarketingHeadFields, RowCard } from "./marketing-fields"
import { PlanFields } from "./pricing-plan-fields"
import { PREVIEW_IDS } from "./preview-fields"
import { useProblemText } from "./problem-text"

const S = "storefront.editor.pricingPlans"

const emptyPlan = (): PricingPlan => ({
  name: "",
  price: "",
  period: null,
  price_yearly: null,
  period_yearly: null,
  badge: null,
  description: null,
  features: [],
  link: null,
  highlighted: false,
})

/**
 * The plans' content (satış sitesi planı a): the head, one to four plans
 * in order (`PlanFields`), the switch's small note while it is on and the
 * line under the plans. The switch, the glass card and the lines' style
 * are in "Diziliş" (`MarketingGroups`).
 */
export function PricingForm({
  section,
  problems,
  onChange,
}: SectionFormProps<PricingPlansSection>) {
  const { t } = useTranslation()
  const problem = useProblemText()
  const { min, max } = P.plans
  const yearly = pricingSettingsOf(section).period_toggle === "on"
  const setPlans = (plans: PricingPlan[], field?: string) => {
    onChange({ ...section, plans }, field)
  }
  return (
    <div className="flex flex-col gap-5">
      <MarketingHeadFields
        section={section}
        words={S}
        limits={P}
        problems={problems}
        onChange={onChange}
      />
      <ol aria-label={t(`${S}.plans`)} className="flex flex-col gap-3">
        {section.plans.map((plan, index) => (
          <RowCard
            key={index}
            items={section.plans}
            index={index}
            name={t(`${S}.plan`, { number: index + 1 })}
            min={min}
            onItems={setPlans}
          >
            <PlanFields
              sectionId={section.id}
              plan={plan}
              index={index}
              yearly={yearly}
              problems={problems}
              onPlan={(next, field) => {
                setPlans(
                  section.plans.map((each, at) => (at === index ? { ...each, ...next } : each)),
                  `plans.${String(index)}.${field}`
                )
              }}
            />
          </RowCard>
        ))}
      </ol>
      <ListFooter
        label={t(`${S}.add`)}
        hint={t(`${S}.hint`, { min, max })}
        full={section.plans.length >= max}
        onAdd={() => {
          setPlans([...section.plans, emptyPlan()])
        }}
      />
      {yearly && (
        <TextField
          id={PREVIEW_IDS.text(section.id, "toggle_note")}
          label={t(`${S}.toggleNote`)}
          hint={t(`${S}.toggleNoteHint`)}
          value={section.toggle_note ?? null}
          max={P.toggle_note}
          tokens
          error={problem(problems["toggle_note"], P.toggle_note)}
          onChange={(toggle_note) => {
            onChange({ ...section, toggle_note }, "toggle_note")
          }}
        />
      )}
      <TextField
        id={PREVIEW_IDS.text(section.id, "footnote")}
        label={t(`${S}.footnote`)}
        hint={t(`${S}.footnoteHint`)}
        value={section.footnote ?? null}
        max={P.footnote}
        tokens
        multiline
        error={problem(problems["footnote"], P.footnote)}
        onChange={(footnote) => {
          onChange({ ...section, footnote }, "footnote")
        }}
      />
    </div>
  )
}
