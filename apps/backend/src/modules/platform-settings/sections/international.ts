import { z } from "@medusajs/framework/zod"
import { defineSection } from "./define"

/** The foreign currencies the international market may sell in (docs/24 §5 row 8). */
export const INTERNATIONAL_CURRENCIES = ["usd", "eur"] as const
export type InternationalCurrency = (typeof INTERNATIONAL_CURRENCIES)[number]

/** Which of the TCMB's daily rates prices are converted with (docs/24 §5 row 12). */
export const RATE_TYPES = ["forex_selling", "forex_buying"] as const
export type RateType = (typeof RATE_TYPES)[number]

/** How a converted price is rounded: up to x.99, up to a whole number, or to the cent. */
export const PRICE_ROUNDINGS = ["ninety_nine", "whole", "none"] as const
export type PriceRounding = (typeof PRICE_ROUNDINGS)[number]

/** Turkey's ISO code: never in the international market (docs/24 §8.2 rule 1). */
export const TURKEY = "tr"

export interface InternationalSettings {
  /**
   * "Yurt dışı satış" (docs/24 §3 D1): the `/en` market sells in a foreign
   * currency. Off by default; turning it on is refused until the platform
   * has acknowledged the legal preconditions (`sales.international_ready`).
   */
  international_sales: boolean
  /** "Uluslararası para birimi": the international region's one currency. */
  currency: InternationalCurrency
  /**
   * "Uluslararası bölge ülkeleri": lower-case ISO 3166-1 codes; null for
   * every country but Turkey. Turkey is never one of them.
   */
  countries: string[] | null
  /** The card provider the international region takes payments with (docs/24 §8.3). */
  card_provider: "paytr" | "iyzico"
  rate_type: RateType
  /** Added on top of the converted price, in percent (0–100, two decimals). */
  margin_percent: number
  rounding: PriceRounding
  /**
   * "ETGB sınırı uyarısı" (docs/24 D2-5): a foreign-currency cart past
   * micro-export's per-shipment limits (30.000 €, 600 kg) says so on the
   * cart and checkout. A warning only; off by default.
   */
  etgb_limit_warning: boolean
}

const country = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z]{2}$/, "international.country_invalid")

/** Two decimals at most: a margin is typed as a shop owner reads it (2,5). */
const margin = z
  .number()
  .min(0)
  .max(100)
  .refine((value) => Number(value.toFixed(2)) === value, "international.margin_invalid")

/**
 * The international market (docs/24 §3 D1-1, D1-2): whether the shop sells
 * abroad, in which currency, to which countries, through which card
 * provider, and how its prices follow the TCMB rate.
 */
export const internationalSection = defineSection<InternationalSettings>(
  "international",
  {
    international_sales: z.boolean(),
    currency: z.enum(INTERNATIONAL_CURRENCIES),
    countries: z
      .array(country)
      .min(1, "international.countries_empty")
      .max(250)
      .refine((codes) => !codes.includes(TURKEY), "international.turkey_not_allowed")
      .refine((codes) => new Set(codes).size === codes.length, "international.country_repeated")
      .nullable(),
    card_provider: z.enum(["paytr", "iyzico"]),
    rate_type: z.enum(RATE_TYPES),
    margin_percent: margin,
    rounding: z.enum(PRICE_ROUNDINGS),
    etgb_limit_warning: z.boolean(),
  },
  {
    international_sales: false,
    currency: "usd",
    countries: null,
    card_provider: "paytr",
    rate_type: "forex_selling",
    margin_percent: 0,
    rounding: "ninety_nine",
    etgb_limit_warning: false,
  }
)
