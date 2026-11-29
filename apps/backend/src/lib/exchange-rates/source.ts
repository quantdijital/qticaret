import { fetchTransport } from "../clients/transport"
import type { Transport } from "../clients/transport"
import type { RateType } from "../../modules/platform-settings/sections/international"
import { registerProcessCache } from "../cache/process-caches"
import { RATE_SCALE, decimalUnits } from "./price"

/** One currency's rates of a day, lira per one unit, as decimal strings. */
export type CurrencyRates = Readonly<Record<RateType, string>>

/** A day's published rates (docs/24 §3 D1-2). */
export interface RateSheet {
  /** Who published them: `tcmb`, or `fake` in tests. */
  source: string
  /** The day they are for, as the publisher dates them (YYYY-MM-DD). */
  rate_date: string
  /** By lower-case ISO 4217 code. */
  rates: Readonly<Record<string, CurrencyRates>>
}

/** Where the daily rates come from: the TCMB in a shop, a fake in tests. */
export interface ExchangeRateSource {
  readonly id: string
  latest(): Promise<RateSheet>
}

/** The rates file the TCMB publishes each business day after 15:30 (Istanbul). */
export const TCMB_TODAY_URL = "https://www.tcmb.gov.tr/kurlar/today.xml"

const RATE_TAGS: Readonly<Record<RateType, string>> = {
  forex_buying: "ForexBuying",
  forex_selling: "ForexSelling",
}

/** A rates file larger than this is not the TCMB's (it is about 10 KB). */
const MAX_BYTES = 512 * 1024

const tagText = (block: string, tag: string): string | null =>
  new RegExp(`<${tag}>\\s*([^<]*?)\\s*</${tag}>`).exec(block)?.[1] ?? null

/** A positive rate kept to the decimals the TCMB gives; anything else refused. */
function validRate(value: string | null): string | null {
  if (!value) {
    return null
  }
  try {
    return decimalUnits(value, RATE_SCALE, "rate") > 0n ? value : null
  } catch {
    return null
  }
}

/**
 * The TCMB's `today.xml` read for the currencies asked (upper-case codes
 * in the file): the bulletin's date (`Date="MM/DD/YYYY"`) and each one's
 * forex buying and selling rate per one unit. A currency quoted per more
 * than one unit (JPY per 100) or with a missing rate is left out; a file
 * without a date throws.
 */
export function parseTcmbXml(xml: string, currencies: readonly string[]): RateSheet {
  const dated = /<Tarih_Date\b[^>]*\bDate="(\d{2})\/(\d{2})\/(\d{4})"/.exec(xml)
  if (!dated) {
    throw new Error("exchange_rates.tcmb_unreadable")
  }
  const [, month, day, year] = dated
  const rates: Record<string, CurrencyRates> = {}
  for (const code of currencies) {
    const upper = code.toUpperCase()
    if (!/^[A-Z]{3}$/.test(upper)) {
      continue
    }
    const block = new RegExp(
      `<Currency\\b[^>]*\\bCurrencyCode="${upper}"[^>]*>([\\s\\S]*?)</Currency>`
    ).exec(xml)?.[1]
    if (!block || tagText(block, "Unit") !== "1") {
      continue
    }
    const buying = validRate(tagText(block, RATE_TAGS.forex_buying))
    const selling = validRate(tagText(block, RATE_TAGS.forex_selling))
    if (buying && selling) {
      rates[code.toLowerCase()] = { forex_buying: buying, forex_selling: selling }
    }
  }
  return { source: "tcmb", rate_date: `${year ?? ""}-${month ?? ""}-${day ?? ""}`, rates }
}

/** The TCMB, over HTTPS, for USD and EUR. */
export function tcmbSource(transport: Transport = fetchTransport): ExchangeRateSource {
  return {
    id: "tcmb",
    async latest() {
      const response = await transport({
        url: TCMB_TODAY_URL,
        method: "GET",
        headers: { accept: "application/xml" },
        timeoutMs: 15_000,
        maxResponseBytes: MAX_BYTES,
      })
      if (response.status !== 200) {
        throw new Error(`exchange_rates.tcmb_status_${String(response.status)}`)
      }
      return parseTcmbXml(response.text, ["usd", "eur"])
    },
  }
}

let current: ExchangeRateSource | null = null
// A fake a spec file left in place goes with it (integration-tests/bundle)
registerProcessCache(() => {
  current = null
})

/** The source the rate job reads: the TCMB unless a test put a fake in its place. */
export function exchangeRateSource(): ExchangeRateSource {
  current ??= tcmbSource()
  return current
}

/** Tests only: a fake source, or null to go back to the TCMB. */
export function useExchangeRateSource(source: ExchangeRateSource | null): void {
  current = source
}

/** A fixed sheet as a source (tests, local trials). */
export function fixedRateSource(sheet: RateSheet): ExchangeRateSource {
  return { id: sheet.source, latest: () => Promise.resolve(sheet) }
}
