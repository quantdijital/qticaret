import type { MedusaContainer } from "@medusajs/framework/types"
import { chunksOf } from "../../lib/catalog"
import { fromMedusaAmount, kurus } from "../../lib/money"
import type { Kurus } from "../../lib/money"
import { historyNeededFrom, priceDisplay } from "../../lib/pricing"
import type { PriceDisplay } from "../../lib/pricing"
import { pricesWithOffers } from "../../lib/pricing/offers"
import type { CartOffer, Offer } from "../../lib/pricing/offers"
import { PRICE_HISTORY_MODULE } from "../../modules/price-history"
import type { PriceRecordRow } from "../../modules/price-history/service"
import type PriceHistoryModuleService from "../../modules/price-history/service"
import { automaticOffers, shownOffers } from "./automatic-offers"
import type { VariantOffers } from "./automatic-offers"
import { sellingPrices } from "./selling-prices"

// Variants priced per query
const VARIANT_CHUNK = 100

type Resolver = Pick<MedusaContainer, "resolve">

const toKurus = (amount: number | string) => fromMedusaAmount(amount, { allowRounding: true })

/** A variant's price as shown (the price-before rule's display), and a cart offer to name beside it. */
export interface ShownPrice extends PriceDisplay {
  /** An automatic promotion the cart applies once its condition is met (a minimum); null: none. */
  cart_offer: CartOffer | null
}

/** A unit's price before the automatic promotions, by variant: what it sells at and its regular price. */
export interface UnitPrice {
  amount: Kurus
  original: Kurus
}

/**
 * A unit priced apart from its variant's other units (a departure's place,
 * its difference added): the variant whose recorded prices and promotions
 * it takes, and its prices.
 */
export interface LinePrice extends UnitPrice {
  variant_id: string
}

/** What every part of one pricing shares: its history, and its promotions read once (at the first part that has a price). */
interface Pricing {
  container: Resolver
  currency: string
  history: Map<string, readonly PriceRecordRow[]>
  /** From when each variant's history was read (the in-force record before it included). */
  readFrom: Map<string, Date>
  offers: () => Promise<ReadonlyMap<string, Offer>>
  now: Date
}

const DAY_MS = 24 * 60 * 60 * 1000
/**
 * How far back a display reads the history first, and at most (docs/24 §3
 * D2-2): a foreign price moves with the daily rate, so the whole history
 * of a hundred variants is too much for a public read. A discount that
 * began before the first reach is read again from the second; one older
 * than that is not struck through (its start is unknown, and a price that
 * stayed "reduced" for over a year is the regular one).
 */
const FIRST_REACH_DAYS = 90
const LAST_REACH_DAYS = 400

const daysBefore = (now: Date, days: number) => new Date(now.getTime() - days * DAY_MS)

async function readHistory(pricing: Pricing, ids: readonly string[], from: Date) {
  const rows = await pricing.container
    .resolve<PriceHistoryModuleService>(PRICE_HISTORY_MODULE)
    .historyOf(ids, pricing.currency, from)
  for (const id of ids) {
    pricing.history.set(id, rows.get(id) ?? [])
    pricing.readFrom.set(id, from)
  }
}

async function pricingFor(
  container: Resolver,
  ids: readonly string[],
  currency: string,
  now: Date
): Promise<Pricing> {
  let offers: Promise<ReadonlyMap<string, Offer>> | undefined
  const pricing: Pricing = {
    container,
    currency,
    history: new Map(),
    readFrom: new Map(),
    offers: () => (offers ??= shownOffers(container, currency)),
    now,
  }
  await readHistory(pricing, ids, daysBefore(now, FIRST_REACH_DAYS))
  return pricing
}

/** A unit's display from the history read so far, and whether that history was enough. */
function shownFrom(pricing: Pricing, unit: LinePrice, offer: VariantOffers | undefined) {
  const rows = pricing.history.get(unit.variant_id) ?? []
  const points = pricesWithOffers(
    rows.map((row) => ({
      at: new Date(row.recorded_at),
      amount: toKurus(row.amount),
      original: toKurus(row.original_amount),
    })),
    offer?.price ?? []
  )
  const live = {
    amount: offer ? kurus(Math.max(0, unit.amount - offer.discount)) : unit.amount,
    original: unit.original,
  }
  const readFrom = pricing.readFrom.get(unit.variant_id)
  const first = rows[0]
  // Read whole: nothing recorded before the record in force at the read's start
  const whole = !readFrom || !first || new Date(first.recorded_at) >= readFrom
  const needed = historyNeededFrom(points, live, pricing.now)
  return {
    display: { ...priceDisplay(points, live, pricing.now), cart_offer: offer?.cart ?? null },
    enough: whole || needed === null || needed >= readFrom,
  }
}

// A discount whose start lies beyond the last reach: shown at its price, never struck through
const unstruck = (display: ShownPrice): ShownPrice => ({
  ...display,
  before: null,
  lowest_before: null,
  on_sale: false,
  since: null,
  basis: null,
})

/** The displays of at most a chunk of units. */
async function displaysOf(
  pricing: Pricing,
  units: ReadonlyMap<string, LinePrice>
): Promise<Map<string, ShownPrice>> {
  const displays = new Map<string, ShownPrice>()
  const offers = await automaticOffers(pricing.container, units, pricing.currency, pricing.offers)
  const short: string[] = []
  for (const [id, unit] of units) {
    const { display, enough } = shownFrom(pricing, unit, offers.get(id))
    displays.set(id, display)
    if (!enough) {
      short.push(id)
    }
  }
  if (short.length === 0) {
    return displays
  }
  const lastReach = daysBefore(pricing.now, LAST_REACH_DAYS)
  const variants = [...new Set(short.map((id) => units.get(id)?.variant_id ?? ""))]
  await readHistory(
    pricing,
    variants.filter((variant) => (pricing.readFrom.get(variant) ?? lastReach) > lastReach),
    lastReach
  )
  for (const id of short) {
    const unit = units.get(id)
    if (unit) {
      const { display, enough } = shownFrom(pricing, unit, offers.get(id))
      displays.set(id, enough ? display : unstruck(display))
    }
  }
  return displays
}

/**
 * How units at the prices given are shown in a currency: the automatic
 * promotions every shopper gets on each (Medusa's promotion module
 * decides which apply and takes them off the unit's own price, as the
 * cart will), struck through only by the price-before rule over the
 * variant's recorded prices. The one place a promotion becomes a shown
 * price: `priceDisplays` reads every variant's selling price through it,
 * and a dated product its departures' places (adr/0076 Ek "kart fiyatı
 * promosyonlu", "kalkış fiyatı promosyonlu"): one variant at several
 * prices, each under its own key. The record and the promotions are read
 * once for all of them.
 */
export async function unitDisplays(
  container: Resolver,
  units: ReadonlyMap<string, LinePrice>,
  currency: string,
  now: Date = new Date()
): Promise<Map<string, ShownPrice>> {
  if (units.size === 0) {
    return new Map()
  }
  const variants = [...new Set([...units.values()].map((unit) => unit.variant_id))]
  const pricing = await pricingFor(container, variants, currency, now)
  const displays = new Map<string, ShownPrice>()
  for (const chunk of chunksOf([...units], VARIANT_CHUNK)) {
    for (const entry of await displaysOf(pricing, new Map(chunk))) {
      displays.set(...entry)
    }
  }
  return displays
}

/**
 * How each variant's price is shown in a currency (F4.3, ADR-0023): its
 * selling price now beside its recorded history, and the automatic
 * promotions every shopper gets on it (adr/0023 Ek 2026-11-05): those are
 * the price, from their start, so the card, the page and the cart agree.
 * One source for the storefront's price and the page's structured data. A
 * variant with no price in the currency has no display.
 */
export async function priceDisplays(
  container: MedusaContainer,
  variantIds: readonly string[],
  currency: string,
  now: Date = new Date()
): Promise<Map<string, ShownPrice>> {
  const ids = [...new Set(variantIds)]
  const pricing = await pricingFor(container, ids, currency, now)
  const displays = new Map<string, ShownPrice>()
  for (const chunk of chunksOf(ids, VARIANT_CHUNK)) {
    const live = new Map<string, LinePrice>()
    for (const variant of await sellingPrices(container, chunk, currency)) {
      const amount = variant.calculated_price?.calculated_amount
      if (amount === null || amount === undefined) {
        continue
      }
      live.set(variant.id, {
        variant_id: variant.id,
        amount: toKurus(amount),
        original: toKurus(variant.calculated_price?.original_amount ?? amount),
      })
    }
    for (const entry of await displaysOf(pricing, live)) {
      displays.set(...entry)
    }
  }
  return displays
}
