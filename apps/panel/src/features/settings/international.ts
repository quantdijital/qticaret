import { z } from "zod"

/** The platform flag that lets a shop sell abroad (docs/24 D1 "Ön koşul"): the platform's to set. */
export const INTERNATIONAL_READY_FLAG = "sales.international_ready"

export const INTERNATIONAL_CURRENCIES = ["usd", "eur"] as const
export const CARD_PROVIDERS = ["paytr", "iyzico"] as const
export const RATE_TYPES = ["forex_selling", "forex_buying"] as const
export const PRICE_ROUNDINGS = ["ninety_nine", "whole", "none"] as const

/** The `international` section as the backend keeps it (docs/24 D1-1, D1-2). */
export interface InternationalSettings {
  international_sales: boolean
  currency: (typeof INTERNATIONAL_CURRENCIES)[number]
  /** Lower-case ISO codes; null: every country but Turkey. */
  countries: string[] | null
  card_provider: (typeof CARD_PROVIDERS)[number]
  rate_type: (typeof RATE_TYPES)[number]
  margin_percent: number
  rounding: (typeof PRICE_ROUNDINGS)[number]
  /** "ETGB sınırı uyarısı" (docs/24 D2-5): a foreign cart past 30.000 € or 600 kg says so. */
  etgb_limit_warning: boolean
}

const I = "settings.payments.international"

/** "de, us, GB" as the codes the backend takes; Turkey and a code twice are refused, as there. */
const countryList = z.string().superRefine((text, context) => {
  const codes = codesOf(text)
  if (codes.length === 0 || codes.some((code) => !/^[a-z]{2}$/.test(code))) {
    context.addIssue({ code: "custom", message: `${I}.countriesInvalid` })
  } else if (codes.includes("tr")) {
    context.addIssue({ code: "custom", message: `${I}.turkeyNotAllowed` })
  } else if (new Set(codes).size !== codes.length) {
    context.addIssue({ code: "custom", message: `${I}.countryRepeated` })
  }
})

export const internationalSchema = z
  .object({
    international_sales: z.boolean(),
    currency: z.enum(INTERNATIONAL_CURRENCIES),
    allCountries: z.boolean(),
    countries: z.string(),
    card_provider: z.enum(CARD_PROVIDERS),
    rate_type: z.enum(RATE_TYPES),
    margin_percent: z.string().refine((text) => {
      const value = Number(text.trim().replace(",", "."))
      return /^\d{1,3}(?:[.,]\d{1,2})?$/.test(text.trim()) && Number.isFinite(value) && value <= 100
    }, `${I}.marginInvalid`),
    rounding: z.enum(PRICE_ROUNDINGS),
    etgb_limit_warning: z.boolean(),
  })
  .superRefine((values, context) => {
    if (values.allCountries) {
      return
    }
    const checked = countryList.safeParse(values.countries)
    if (!checked.success) {
      context.addIssue({
        code: "custom",
        path: ["countries"],
        message: checked.error.issues[0]?.message ?? `${I}.countriesInvalid`,
      })
    }
  })

export type InternationalValues = z.infer<typeof internationalSchema>

export function codesOf(text: string): string[] {
  return text
    .split(/[\s,;]+/)
    .map((code) => code.trim().toLowerCase())
    .filter(Boolean)
}

/** The form's values from the saved section: the margin as typed in Turkish ("2,5"). */
export const internationalValuesOf = (saved: InternationalSettings): InternationalValues => ({
  international_sales: saved.international_sales,
  currency: saved.currency,
  allCountries: saved.countries === null,
  countries: (saved.countries ?? []).map((code) => code.toUpperCase()).join(", "),
  card_provider: saved.card_provider,
  rate_type: saved.rate_type,
  margin_percent: String(saved.margin_percent).replace(".", ","),
  rounding: saved.rounding,
  etgb_limit_warning: saved.etgb_limit_warning,
})

/**
 * The section's update. Turning foreign sales on is sent only when the
 * platform allows it (`ready`): the backend refuses it otherwise
 * (`international.legal_not_ready`), and the card does not offer it.
 */
export function internationalPayloadOf(
  values: InternationalValues,
  ready: boolean
): InternationalSettings {
  return {
    international_sales: ready ? values.international_sales : false,
    currency: values.currency,
    countries: values.allCountries ? null : codesOf(values.countries),
    card_provider: values.card_provider,
    rate_type: values.rate_type,
    margin_percent: Number(values.margin_percent.trim().replace(",", ".")),
    rounding: values.rounding,
    etgb_limit_warning: values.etgb_limit_warning,
  }
}
