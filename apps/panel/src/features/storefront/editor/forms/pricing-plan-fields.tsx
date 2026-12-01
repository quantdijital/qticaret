import { useTranslation } from "react-i18next"
import { ListFooter } from "@/features/settings/components/storefront-rows"
import { PRICING_LIMITS as P } from "@qticaret/types"
import type { PricingFeature, PricingPlan } from "@/features/storefront/api/layout"
import { LAYOUT_LIMITS as L } from "@/features/storefront/api/layout"
import type { SectionProblems } from "@/features/storefront/layout/problems"
import { TextField } from "./fields"
import { LinkField } from "./link-field"
import { RowCard, RowSwitch } from "./marketing-fields"
import { PREVIEW_IDS } from "./preview-fields"
import { useProblemText } from "./problem-text"

const S = "storefront.editor.pricingPlans"

/**
 * One plan's fields: its name and price (required), the period beside
 * the price, the yearly price and period while the switch is on, a badge,
 * a short line, the button and the plan's lines, each optionally marked
 * "Yakında" (drawn with the badge, never ticked). The prices are the
 * shop's own words.
 */
export function PlanFields({
  sectionId,
  plan,
  index,
  yearly,
  problems,
  onPlan,
}: {
  sectionId: string
  plan: PricingPlan
  index: number
  yearly: boolean
  problems: SectionProblems
  onPlan: (next: Partial<PricingPlan>, field: string) => void
}) {
  const { t } = useTranslation()
  const problem = useProblemText()
  const at = `plans.${String(index)}`
  const id = (field: string) => PREVIEW_IDS.text(sectionId, `${at}.${field}`)
  const text = (
    field: "name" | "price" | "period" | "price_yearly" | "period_yearly" | "badge" | "description",
    max: number,
    extra: { hint?: string; multiline?: boolean } = {}
  ) => (
    <TextField
      id={id(field)}
      label={t(`${S}.${field}`)}
      value={plan[field]}
      max={max}
      tokens
      {...extra}
      error={problem(problems[`${at}.${field}`], max)}
      onChange={(value) => {
        onPlan({ [field]: field === "name" || field === "price" ? (value ?? "") : value }, field)
      }}
    />
  )
  const setFeatures = (features: PricingFeature[], field = "features") => {
    onPlan({ features }, field)
  }
  return (
    <>
      {text("name", P.name)}
      <div className="grid grid-cols-2 gap-3">
        {text("price", P.price, { hint: t(`${S}.priceHint`) })}
        {text("period", P.period)}
      </div>
      {yearly && (
        <div className="grid grid-cols-2 gap-3">
          {text("price_yearly", P.price)}
          {text("period_yearly", P.period)}
        </div>
      )}
      {text("badge", P.badge)}
      {text("description", P.description, { multiline: true })}
      <LinkField
        id={id("link")}
        label={t(`${S}.link`)}
        link={plan.link}
        error={problem(problems[`${at}.link`], L.label)}
        onChange={(link) => {
          onPlan({ link }, "link")
        }}
      />
      <RowSwitch
        id={id("highlighted")}
        label={t(`${S}.highlighted`)}
        checked={plan.highlighted}
        onChange={(highlighted) => {
          onPlan({ highlighted }, "highlighted")
        }}
      />
      <ol aria-label={t(`${S}.features`)} className="flex flex-col gap-3">
        {plan.features.map((feature, f) => {
          const name = t(`${S}.feature`, { number: f + 1 })
          const place = `features.${String(f)}`
          const setFeature = (next: Partial<PricingFeature>, field: string) => {
            setFeatures(
              plan.features.map((each, other) => (other === f ? { ...each, ...next } : each)),
              `${place}.${field}`
            )
          }
          return (
            <RowCard
              key={f}
              items={plan.features}
              index={f}
              name={name}
              min={0}
              onItems={setFeatures}
            >
              <TextField
                id={id(`${place}.text`)}
                label={name}
                value={feature.text}
                max={P.feature}
                tokens
                error={problem(problems[`${at}.${place}.text`], P.feature)}
                onChange={(value) => {
                  setFeature({ text: value ?? "" }, "text")
                }}
              />
              <RowSwitch
                id={id(`${place}.soon`)}
                label={t(`${S}.soon`)}
                checked={feature.soon}
                onChange={(soon) => {
                  setFeature({ soon }, "soon")
                }}
              />
            </RowCard>
          )
        })}
      </ol>
      <ListFooter
        label={t(`${S}.addFeature`)}
        hint={t(`${S}.featuresHint`, { max: P.features.max })}
        full={plan.features.length >= P.features.max}
        onAdd={() => {
          setFeatures([...plan.features, { text: "", soon: false }])
        }}
      />
    </>
  )
}
