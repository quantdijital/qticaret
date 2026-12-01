import { Check, CircleDashed } from "lucide-react"
import { fieldKey, fieldMark } from "@qticaret/ui"
import type { PricingPlanView } from "@qticaret/ui"
import { cn } from "@qticaret/ui/lib/utils"
import { Container } from "../parts/Container"
import { headingId, type Of } from "../sections/plan"
import { MarketingHead, named } from "./MarketingHead"
import { PeriodToggle } from "./PeriodToggle"

/** A plan's price: both of a plan with a yearly one (the switch shows one), else its only one. */
function PlanPrice({ plan, marks }: { plan: PricingPlanView; marks: (key: string) => object }) {
  const line = (price: string, period: string | null, kind?: "m" | "y") => (
    <span className={cn("gf-plan-amount", kind && `gf-price-${kind}`)}>
      <span className="gf-plan-figure" {...marks(kind === "y" ? "price_yearly" : "price")}>
        {price}
      </span>
      {period && <span className="gf-plan-period">{period}</span>}
    </span>
  )
  return (
    <p className="gf-plan-price">
      {plan.priceYearly
        ? [line(plan.price, plan.period, "m"), line(plan.priceYearly, plan.periodYearly, "y")]
        : line(plan.price, plan.period)}
    </p>
  )
}

/** One plan: its head, price, button and lines, its rows aligned with the others' (subgrid). */
function Plan({
  plan,
  at,
  section,
}: {
  plan: PricingPlanView
  at: number
  section: Of<"pricing_plans">
}) {
  const marks = (key: string) => fieldMark(section.editor, fieldKey("plans", at, key))
  const glass = plan.highlighted && section.glass
  return (
    <li
      className={cn(
        "gf-plan",
        plan.highlighted && section.variant === "cards" && !glass && "gf-plan--stage",
        glass && "gf-plan--glass"
      )}
      data-highlighted={plan.highlighted ? "" : undefined}
      aria-label={plan.highlighted ? `${plan.name}, ${section.words.highlighted}` : undefined}
    >
      <div className="gf-plan-head">
        {plan.badge && (
          <span className="gf-plan-badge" {...marks("badge")}>
            {plan.badge}
          </span>
        )}
        <h3 className="gf-plan-name" {...marks("name")}>
          {plan.name}
        </h3>
        {plan.description && (
          <p className="gf-plan-line" {...marks("description")}>
            {plan.description}
          </p>
        )}
      </div>
      <PlanPrice plan={plan} marks={marks} />
      <div className="gf-plan-action">
        {plan.link && (
          <a
            href={plan.link.path}
            className={cn("gf-btn w-full", !plan.highlighted && "gf-btn--quiet")}
            {...marks("link")}
          >
            {plan.link.label}
          </a>
        )}
      </div>
      {plan.features.length > 0 ? (
        <ul role="list" className="gf-plan-features" data-style={section.featureStyle}>
          {plan.features.map((feature, index) => (
            <li
              key={`${String(index)}-${feature.text}`}
              data-soon={feature.soon ? "" : undefined}
              {...marks(fieldKey("features", index, "text"))}
            >
              {section.featureStyle === "check" &&
                (feature.soon ? (
                  <CircleDashed aria-hidden="true" className="gf-plan-icon" />
                ) : (
                  <Check aria-hidden="true" className="gf-plan-icon" strokeWidth={2.5} />
                ))}
              <span>{feature.text}</span>
              {feature.soon && <span className="gf-soon">{section.words.soon}</span>}
            </li>
          ))}
        </ul>
      ) : (
        <span />
      )}
    </li>
  )
}

/**
 * The plans and prices (`pricing_plans`, satış sitesi planı a): the head
 * and, when a plan has a yearly price and the shop turned it on, the
 * monthly/yearly switch at its end; then one to four plans whose parts
 * line up across the row (name, price, button, lines). `cards`: each plan
 * its own tinted card, the highlighted one on the graphite stage (or
 * frosted glass, `glass`); `columns`: one frame split by hairlines, the
 * highlighted column lifted to the field with the shop's colour on its
 * top edge. A line not there yet carries "Yakında" and is never ticked.
 * The prices are the shop's own words; nothing here is computed.
 */
export function PricingPlans({ section }: { section: Of<"pricing_plans"> }) {
  const id = headingId(section.id)
  const toggle = section.toggle
  return (
    <section
      {...named(id, section.title, section.label)}
      className="gf-section"
      data-pricing=""
      data-variant={section.variant}
      data-period={toggle?.start ?? "monthly"}
    >
      <Container className="flex flex-col gap-(--head-gap)">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between group-data-[align=center]/look:items-center group-data-[align=center]/look:lg:flex-col">
          <MarketingHead
            id={id}
            title={section.title}
            intro={section.intro}
            lines={section}
            marks={section.editor}
          />
          {toggle && <PeriodToggle toggle={toggle} />}
        </div>
        <ul role="list" className="gf-plans" data-count={section.plans.length}>
          {section.plans.map((plan, at) => (
            <Plan key={`${String(at)}-${plan.name}`} plan={plan} at={at} section={section} />
          ))}
        </ul>
        {section.footnote && (
          <p
            className="max-w-3xl text-sm text-text-3 group-data-[align=center]/look:mx-auto group-data-[align=center]/look:text-center"
            {...fieldMark(section.editor, "footnote")}
          >
            {section.footnote}
          </p>
        )}
      </Container>
    </section>
  )
}
