import { COMPARE_LIMITS, LOGO_GRID_LIMITS, PRICING_LIMITS, QUOTES_LIMITS } from "@qticaret/types"
import type { MarketingSection } from "@/features/storefront/api/layout"
import { LAYOUT_LIMITS as L } from "@/features/storefront/api/layout"
import type { Problem } from "./problems"
import { linkProblem, textProblem } from "./problems"

/**
 * What the server would refuse in the marketing sections (satış sitesi
 * planı a–d), found before the save, by field: each plan's name and
 * price, each column's name, each row's label, each mark's picture and
 * name, each quote's words and who said it written; every text within
 * its length. The forms keep the counts within the contract's.
 */

type Found = [string, Problem | null]

/** A field that must be written: none is `required`, else its text's own problem. */
const written = (value: string, max: number): Problem | null =>
  value.trim() === "" ? "required" : textProblem(value, max, true)

const head = (section: MarketingSection, limits: { eyebrow: number; intro: number }): Found[] => [
  ["title", textProblem(section.title, L.title, true)],
  ["intro", textProblem(section.intro, limits.intro, true)],
  ["eyebrow", textProblem(section.eyebrow ?? null, limits.eyebrow, true)],
]

export function marketingProblems(section: MarketingSection): Found[] {
  switch (section.type) {
    case "pricing_plans": {
      const P = PRICING_LIMITS
      return [
        ...head(section, P),
        ["toggle_note", textProblem(section.toggle_note ?? null, P.toggle_note, true)],
        ["footnote", textProblem(section.footnote ?? null, P.footnote, true)],
        ...section.plans.flatMap((plan, index): Found[] => {
          const at = `plans.${String(index)}`
          return [
            [`${at}.name`, written(plan.name, P.name)],
            [`${at}.price`, written(plan.price, P.price)],
            [`${at}.period`, textProblem(plan.period, P.period, true)],
            [`${at}.price_yearly`, textProblem(plan.price_yearly, P.price, true)],
            [`${at}.period_yearly`, textProblem(plan.period_yearly, P.period, true)],
            [`${at}.badge`, textProblem(plan.badge, P.badge, true)],
            [`${at}.description`, textProblem(plan.description, P.description, true)],
            [`${at}.link`, linkProblem(plan.link)],
            ...plan.features.map((feature, f): Found => [
              `${at}.features.${String(f)}.text`,
              written(feature.text, P.feature),
            ]),
          ]
        }),
      ]
    }
    case "compare_table": {
      const C = COMPARE_LIMITS
      return [
        ...head(section, C),
        ...section.columns.map((column, index): Found => [
          `columns.${String(index)}.name`,
          written(column.name, C.column),
        ]),
        ...section.groups.flatMap((group, g): Found[] => {
          const at = `groups.${String(g)}`
          return [
            [`${at}.title`, textProblem(group.title, C.group, true)],
            ...group.rows.flatMap((row, r): Found[] => {
              const place = `${at}.rows.${String(r)}`
              return [
                [`${place}.label`, written(row.label, C.label)],
                [`${place}.hint`, textProblem(row.hint, C.hint, true)],
                ...row.cells.map((cell, c): Found => [
                  `${place}.cells.${String(c)}`,
                  cell.kind === "text" ? written(cell.text ?? "", C.cell) : null,
                ]),
              ]
            }),
          ]
        }),
      ]
    }
    case "logo_grid":
      return [
        ...head(section, LOGO_GRID_LIMITS),
        ...section.items.flatMap((item, index): Found[] => {
          const at = `items.${String(index)}`
          return [
            [`${at}.image`, item.image === null ? "imageRequired" : null],
            [`${at}.name`, written(item.name, LOGO_GRID_LIMITS.name)],
            [`${at}.link`, linkProblem(item.link)],
          ]
        }),
      ]
    case "quotes": {
      const Q = QUOTES_LIMITS
      return [
        ...head(section, Q),
        ...section.items.flatMap((item, index): Found[] => {
          const at = `items.${String(index)}`
          return [
            [`${at}.text`, written(item.text, Q.text)],
            [`${at}.name`, written(item.name, Q.name)],
            [`${at}.role`, textProblem(item.role, Q.role, true)],
            [`${at}.company`, textProblem(item.company, Q.company, true)],
          ]
        }),
      ]
    }
  }
}
