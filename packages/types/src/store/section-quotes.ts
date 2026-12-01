/**
 * Quotes (`quotes`, satış sitesi planı d): an optional title and intro
 * over one to twelve words the shop chose to show (a customer, a partner,
 * the press), each the quote, the person's name, role and company, an
 * optional photo and an optional company mark from the media library.
 * Not the shop's reviews (`reviews`, read live from orders): these are
 * written in the design. Sector-free. Flagged
 * (`storefront.marketing_sections`, `section-requires.ts`).
 *
 * Variants (`SECTION_VARIANTS.quotes`): `grid`, the quotes in columns,
 * the first set larger while `lead` is on; `carousel`, one row that
 * slides (the scroller kit, `section-scroller`). The contract's list: a
 * new setting goes here first, then into the backend's mirror
 * (`lib/storefront/sections/quotes.ts`, a test keeps them equal), then
 * into the themes. The panel's Turkish names are
 * `storefront.editor.quotes.<setting>.*`.
 *
 * Imports nothing at run time (the storefront takes it from the
 * `@qticaret/types/section-quotes` subpath).
 */
import type { StoreLayoutImage } from "./layout.js"
import type { ScrollerSettings } from "./section-scroller.js"
import type { QuotesVariant } from "./section-variants.js"

/** How many quotes, and each text's longest. */
export const QUOTES_LIMITS = {
  items: { min: 1, max: 12 },
  eyebrow: 60,
  intro: 240,
  text: 420,
  name: 48,
  role: 48,
  company: 48,
  alt: 300,
} as const

export const QUOTES_SETTINGS = {
  /** Quotes in a row from 1024 px (the grid). */
  columns: ["3", "2"],
  /** The first quote set large across the row (`on`, the grid) or every quote the same (`off`). */
  lead: ["on", "off"],
  /** Each quote on a framed card (`card`) or on the ground under a rule (`plain`). */
  frame: ["card", "plain"],
} as const satisfies Record<string, readonly [string, ...string[]]>

export type QuotesSetting = keyof typeof QUOTES_SETTINGS
export type QuotesStep<S extends QuotesSetting> = (typeof QUOTES_SETTINGS)[S][number]

/** A new section's settings, and what one without them reads as. */
export const QUOTES_DEFAULTS: { readonly [S in QuotesSetting]: QuotesStep<S> } = {
  columns: "3",
  lead: "on",
  frame: "card",
}

export const QUOTES_SETTING_NAMES = Object.keys(QUOTES_SETTINGS) as QuotesSetting[]

export type QuotesSettings = { [S in QuotesSetting]: QuotesStep<S> }

/** Every setting as a reader takes it: one missing or off this build's list reads as its default. */
export function quotesSettingsOf(section: Partial<Record<QuotesSetting, unknown>>): QuotesSettings {
  const settings: Partial<Record<QuotesSetting, string>> = {}
  for (const name of QUOTES_SETTING_NAMES) {
    const steps: readonly unknown[] = QUOTES_SETTINGS[name]
    settings[name] = steps.includes(section[name])
      ? (section[name] as string)
      : QUOTES_DEFAULTS[name]
  }
  return settings as QuotesSettings
}

/** One quote: its words, who said it, an optional photo and company mark. */
export interface StoreQuoteItem {
  text: string
  name: string
  role: string | null
  company: string | null
  /** The person's photo; null: their initials. */
  photo: StoreLayoutImage | null
  /** The company's mark beside the name; null: none. */
  logo: StoreLayoutImage | null
}

/** The quotes in `GET /store/storefront-layout`. */
export type StoreQuotesSection = {
  id: string
  type: "quotes"
  /** Absent: `grid`. */
  variant?: QuotesVariant
  /** None: no heading (named for screen readers by the storefront). */
  title: string | null
  intro: string | null
  eyebrow?: string | null
  items: StoreQuoteItem[]
  /** The carousel's scroller; absent on a grid. */
  scroller?: Partial<ScrollerSettings>
} & Partial<QuotesSettings>
