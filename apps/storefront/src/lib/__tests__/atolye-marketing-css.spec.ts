import { describe, expect, it } from "vitest"
import { atolyeCss, declared, ruleBody } from "@/test/atolye-css"
import { colourToHex, contrastRatio } from "@/test/colour"

/**
 * The marketing sections' drawing (pricing.css, quotes.css, compare.css):
 * the highlighted plan reads on its card whatever the surface, the quote's
 * opening mark hangs, the table's text cells are set as words.
 */

const tokens = atolyeCss("tokens.css")
const pricing = atolyeCss("pricing.css")
const quotes = atolyeCss("quotes.css")
const compare = atolyeCss("compare.css")
const token = (name: string) => colourToHex(declared(tokens, `--color-${name}`))

/** `top` at `alpha` over `under`, as a browser composites (per sRGB channel). */
function over(top: string, alpha: number, under: string): string {
  const channel = (hex: string, at: number) => Number.parseInt(hex.slice(at, at + 2), 16)
  const mixed = [1, 3, 5].map((at) =>
    Math.round(channel(top, at) * alpha + channel(under, at) * (1 - alpha))
      .toString(16)
      .padStart(2, "0")
  )
  return `#${mixed.join("")}`
}

/** WCAG 2.2 §1.4.3: body text. */
const AA_TEXT = 4.5

describe("the highlighted plan's card (pricing_plans)", () => {
  it("turns the card's own ink to the stage's, so every line inside reads on it", () => {
    const body = ruleBody(pricing, "[data-pricing] .gf-plan:is(.gf-plan--stage, .gf-plan--glass)")
    expect(body).toContain("--color-text: var(--color-stage-text)")
    expect(body).toContain("--color-text-2: var(--color-stage-text-2)")
    expect(body).toContain("--color-text-3: var(--color-stage-text-2)")
  })

  it("draws the frosted card over the lined surface's paper card (it outranks it)", () => {
    // `[data-surface="lined"] .gf-plan` is (0,2,0); the glass card must be more specific
    expect(pricing).toContain('[data-surface="lined"] .gf-plan {')
    expect(ruleBody(pricing, "[data-pricing] .gf-plan.gf-plan--glass")).toContain(
      "background-color: var(--color-stage)"
    )
    expect(pricing).not.toMatch(/^\s*\.gf-plan--glass\s*\{/m)
  })

  it("holds AA for the words on the graphite card and on the frosted one over each ground", () => {
    const stage = token("stage")
    const grounds = [token("paper"), token("paper-2"), stage]
    const cards = [stage, ...grounds.map((ground) => over(stage, 0.78, ground))]
    for (const card of cards) {
      for (const ink of ["stage-text", "stage-text-2"]) {
        expect(contrastRatio(token(ink), card), `${ink} on ${card}`).toBeGreaterThanOrEqual(AA_TEXT)
      }
    }
  })

  it("makes its action the filled one in the shop's colour lifted for graphite, in AA", () => {
    const body = ruleBody(
      pricing,
      "[data-pricing] .gf-plan:is(.gf-plan--stage, .gf-plan--glass) .gf-btn:not(.gf-btn--quiet)"
    )
    expect(body).toContain("background: var(--color-signal-on-stage)")
    expect(body).toContain("color: var(--color-stage)")
    expect(contrastRatio(token("signal-on-stage"), token("stage"))).toBeGreaterThanOrEqual(AA_TEXT)
  })
})

describe("the quotes and the comparison table", () => {
  it("hangs the opening mark left of the words instead of indenting the first line", () => {
    expect(quotes).not.toContain("text-indent")
    const mark = ruleBody(quotes, ".gf-quote-open")
    expect(mark).toContain("position: absolute")
    expect(mark).toContain("inset-inline-end: 100%")
  })

  it("puts a lead quote's person under its words, never across a wide gap", () => {
    expect(quotes).not.toContain("flex-direction: row")
  })

  it("sets the table's text cells as words, without tabular figures", () => {
    expect(ruleBody(compare, ".gf-compare-text")).not.toContain("tabular-nums")
  })
})
